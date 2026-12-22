import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { plugin } from "./contract.mjs";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";
import { conicTransform } from "../shared/gradient.ts";

async function compileExtension() {
  const result = await build({
    stdin: {
      contents:
        'export { captureSelection } from "./extension/capture"; export { settleForCapture } from "./extension/wait"; export { buildFigmaClipboardPayload } from "./shared/figma-kiwi";',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "Q",
    write: false,
  });
  return result.outputFiles[0].text;
}

async function serve(html) {
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: "http://127.0.0.1:" + server.address().port };
}

const flatten = (node, out = []) => {
  out.push(node);
  for (const child of node.children || []) flatten(child, out);
  return out;
};

test("synthetic regression: both transfers keep centered document content and anchored header rows", async t => {
  const server = await serve(`<!doctype html><style>
    html{background:#eee}
    body{width:480px;max-width:100%;box-sizing:border-box;margin:0 auto;padding:20px;font:16px/24px Arial}
    header{padding:10px;display:flow-root}
    header div{float:left;width:130px;height:60px}
    nav{float:right;margin-top:12px;width:180px;height:30px}
    p{margin:16px 0}
  </style><header><div>Brand</div><nav>Navigation</nav></header><p>Centered paragraph</p>`);
  t.after(() => server.server.close());
  const browser = await chromium.launch({channel:"chromium"});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(server.url);
  await page.addScriptTag({content: await compileExtension()});
  for (const width of [1920,768,853,390]) {
    await page.setViewportSize({width,height:917});
    const {capture,html,expected} = await page.evaluate(async () => {
      const capture = await Q.captureSelection([document.body],new AbortController().signal,()=>{},false,{depth:"quick",settle:false});
      return {capture,html:Q.buildFigmaClipboardPayload(capture).html,expected:document.querySelector("p").getBoundingClientRect().left};
    });
    assert.equal(capture.root.box.w,width);
    assert.equal(capture.root.paint.a,1);
    assert.equal(capture.root.paint.r,238/255);
    const nodes=decodeFigmaData(parseClipboardHtml(html).fig).message.nodeChanges;
    const key=g=>g.sessionID+"/"+g.localID;
    const index=new Map(nodes.map(n=>[key(n.guid),n]));
    let x=0;
    for(let n=nodes.find(n=>n.textData?.characters==="Centered paragraph");n;n=n.parentIndex&&index.get(key(n.parentIndex.guid)))
      x+=n.transform?.m02??0;
    assert.equal(x,expected);
    assert.ok(nodes.some(n=>n.stackMode==="HORIZONTAL"&&n.stackWrap==="WRAP"));
    const p=plugin();
    await p.send({type:"import",mode:"smart",raw:"TO-FIGMA/1 "+JSON.stringify(capture),confirmed:true});
    const [root]=p.figma.currentPage.children;
    assert.equal(root.layoutMode,"VERTICAL");
    let actual=0;
    for(let n=p.nodes.find(n=>n.characters==="Centered paragraph");n!==root;n=n.parent)actual+=n.x;
    assert.equal(actual,expected);
    const row=p.nodes.find(n=>n.layoutWrap==="WRAP");
    assert.equal(row.primaryAxisAlignItems,"SPACE_BETWEEN");
    assert.equal(row.layoutSizingHorizontal,"FILL");
    assert.equal(row.layoutSizingVertical,"HUG");
  }
});

async function importBundle(capture) {
  const recorder = plugin({ availableFonts: ["Inter", "Arial"] });
  await recorder.send({
    type: "import",
    channel: "qa",
    requestId: "qa-" + Math.random().toString(36).slice(2),
    raw: "TO-FIGMA/1 " + JSON.stringify(capture),
    mode: "smart",
    confirmed: true,
  });
  return recorder.messages.at(-1);
}

test("visible-scope and option-excluded capture notes stay advisory in plugin import", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px Arial, sans-serif; }
    .scroll { width: 240px; height: 80px; overflow: auto; }
    .tall { height: 400px; }
  </style>
  <div class="scroll"><div class="tall">Scroll content</div></div>
  <p>Visible option text</p>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { visible: true, depth: "quick", maxScrollDurationMs: 5000 },
    );
  });
  const warnings = capture.warnings.join("\n");
  assert.match(warnings, /Visible viewport only/);
  assert.match(warnings, /Offscreen scrollable content excluded by option/);
  assert.equal(capture.meta.status, "complete");
  const done = await importBundle(capture);
  assert.equal(done.done, true, done.status);
  assert.equal(done.importStatus, "import completed");
  assert.equal(done.jobState, "completed");
  assert.equal(done.report.layoutStatus, "validated");
  assert.equal(done.report.visualWarnings.length, 0);
  assert.match(done.report.warnings.join("\n"), /Visible viewport only/);
});

test("a partial capture status downgrades the plugin import instead of reporting a clean result", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px Arial, sans-serif; }
  </style><p>Partial status probe</p>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, maxScrollDurationMs: 5000 },
    );
  });
  assert.equal(capture.meta.status, "complete");
  // Labeled synthetic state: mark the real capture as timed out before import.
  capture.meta.status = "partial";
  capture.meta.captureCompleteness = { complete: false };
  capture.warnings.push("Page was still loading; some content may be missing");
  const done = await importBundle(capture);
  assert.equal(done.done, true, done.status);
  assert.equal(done.jobState, "partial");
  assert.equal(done.importStatus, "import completed with warnings");
  assert.equal(done.report.jobState, "partial");
  assert.equal(done.report.captureStatus, "partial");
  assert.match(done.report.warnings.join("\n"), /Page was still loading/);
});

test("percentage border-radius resolves against the element box", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; }
    #circle { width: 200px; height: 200px; border-radius: 50%; background: #36c; }
    #tenth { display: block; width: 400px; height: 400px; border-radius: 10%; background: #36c; }
    #pill { display: block; width: 300px; height: 40px; border-radius: 50%; background: #36c; }
  </style>
  <div id="circle"></div><section id="tenth"></section><article id="pill"></article>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 800 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, maxScrollDurationMs: 5000 },
    );
  });
  const frames = flatten(capture.root).filter((layer) => layer.kind === "frame");
  const byBox = (w, h) => frames.find((layer) => layer.box.w === w && layer.box.h === h);
  assert.deepEqual(byBox(200, 200)?.radii, [100, 100, 100, 100]);
  assert.deepEqual(byBox(400, 400)?.radii, [40, 40, 40, 40]);
  assert.deepEqual(byBox(300, 40)?.radii, [20, 20, 20, 20]);
  const warnings = capture.warnings.join("\n");
  assert.doesNotMatch(warnings, /div · Non-pixel or elliptical corner approximated/);
  assert.doesNotMatch(warnings, /section · Non-pixel or elliptical corner approximated/);
  assert.match(warnings, /article · Non-pixel or elliptical corner approximated/);
});

test("painted pseudo-elements with empty content warn while clearfix pseudos stay quiet", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px Arial, sans-serif; }
    .overlay { position: relative; width: 120px; height: 40px; }
    .overlay::before { content: ""; position: absolute; inset: 0; background: rgba(255, 0, 0, 0.5); }
    section.clearfix::after { content: " "; display: table; clear: both; }
    .underline { position: relative; display: inline-block; }
    .underline::after { content: ""; position: absolute; left: 0; bottom: 0; width: 40px; height: 2px; background: #000; }
  </style>
  <div class="overlay">Overlay text</div>
  <section class="clearfix"><span>Clearfix content</span></section>
  <span class="underline">Underlined</span>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, maxScrollDurationMs: 5000 },
    );
  });
  const warnings = capture.warnings.join("\n");
  assert.match(warnings, /div · ::before omitted/);
  assert.match(warnings, /span · ::after omitted/);
  assert.doesNotMatch(warnings, /section · ::after omitted/);
});

test("input placeholder text is captured as editable text while field values stay omitted", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; padding: 16px; font: 16px Arial, sans-serif; }
    #search { width: 260px; padding: 6px 10px; border: 2px solid #333; font: 18px Arial, sans-serif; color: #111; }
    #search::placeholder { color: rgb(120, 130, 140); font-style: italic; }
    textarea { display: block; margin-top: 12px; padding: 4px 8px; font: 16px Arial, sans-serif; }
  </style>
  <input id="search" type="text" placeholder="Search here">
  <textarea placeholder="Write notes"></textarea>
  <label>Filled <input id="filled" type="text" placeholder="Hidden placeholder" value="private value"></label>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, maxScrollDurationMs: 5000 },
    );
  });
  const layers = flatten(capture.root);
  const texts = layers.filter((layer) => layer.kind === "text");
  const searchText = texts.find((layer) => layer.text.value === "Search here");
  assert.ok(searchText, "empty input placeholder must become a text layer");
  assert.ok(texts.some((layer) => layer.text.value === "Write notes"), "empty textarea placeholder must become a text layer");
  assert.equal(searchText.text.italic, true, "placeholder style comes from ::placeholder");
  assert.ok(
    Math.abs(searchText.text.color.r - 120 / 255) < 0.01 &&
      Math.abs(searchText.text.color.b - 140 / 255) < 0.01,
    `placeholder color must come from ::placeholder: ${JSON.stringify(searchText.text.color)}`,
  );
  assert.ok(
    layers.some(
      (layer) => layer.kind === "frame" && layer.name === "input" && layer.children.includes(searchText),
    ),
    "placeholder sits inside the captured input frame",
  );
  const serialized = JSON.stringify(capture);
  assert.ok(!serialized.includes("private value"), "input value must stay omitted");
  assert.ok(!serialized.includes("Hidden placeholder"), "a filled field must not show its placeholder");
  assert.match(capture.warnings.join("\n"), /Private or editable field omitted/);
});

test("generated pseudo-element arrows are captured as text instead of omitted", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; padding: 16px; font: 16px Arial, sans-serif; }
    .back::before { content: "\\2190"; }
    .next::after { content: " \\2192"; color: rgb(255, 0, 0); font-size: 20px; margin-left: 4px; }
    .chev { display: inline-block; position: relative; width: 40px; height: 30px; background: #eee; }
    .chev::before { content: "\\203A"; position: absolute; left: 4px; top: 2px; font-size: 18px; color: rgb(0, 136, 0); }
  </style>
  <a class="back" href="#">Back</a><br>
  <a class="next" href="#">Next</a><br>
  <span class="chev"></span>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, maxScrollDurationMs: 5000 },
    );
  });
  const layers = flatten(capture.root);
  const texts = layers.filter((layer) => layer.kind === "text");
  const values = texts.map((layer) => layer.text.value);
  assert.ok(
    values.some((value) => value.includes("←")),
    `::before arrow must be captured: ${JSON.stringify(values)}`,
  );
  assert.ok(
    values.some((value) => value.includes("→")),
    `::after arrow must be captured: ${JSON.stringify(values)}`,
  );
  assert.ok(
    values.some((value) => value.includes("›")),
    `absolute ::before chevron must be captured: ${JSON.stringify(values)}`,
  );
  assert.ok(values.some((value) => value.includes("Back")));
  assert.ok(values.some((value) => value.includes("Next")));
  const arrowRun = texts
    .flatMap((layer) => layer.text.runs || [])
    .find((run) => run.color.r > 0.99 && run.color.g < 0.01 && run.color.b < 0.01);
  assert.ok(arrowRun, "::after arrow keeps its red run style");
  const warnings = capture.warnings.join("\n");
  assert.doesNotMatch(warnings, /::before omitted|::after omitted/);
});

test("backdrop-filter warnings name the backdrop filter and stay advisory in plugin import", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; padding: 16px; font: 16px Arial, sans-serif; }
    .frosted { width: 180px; height: 44px; background: rgba(255, 255, 255, 0.6); backdrop-filter: blur(8px); }
    .filtered { width: 120px; height: 24px; background: #ddd; filter: grayscale(1); }
  </style>
  <section class="frosted">Frosted panel</section>
  <article class="filtered">Filtered panel</article>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, maxScrollDurationMs: 5000 },
    );
  });
  const warnings = capture.warnings.join("\n");
  assert.match(warnings, /section · Backdrop filter approximated/);
  assert.doesNotMatch(warnings, /section · Transform or filter approximated/);
  assert.match(warnings, /article · Transform or filter approximated/);
  assert.doesNotMatch(warnings, /article · Backdrop filter approximated/);
  const done = await importBundle(capture);
  assert.equal(done.done, true, done.status);
  assert.equal(done.report.layoutStatus, "validated");
  assert.equal(done.report.visualWarnings.length, 0);
  assert.match(done.report.warnings.join("\n"), /Backdrop filter approximated/);
});

test("skeleton class tokens are detected the same way by settle waiting and capture tagging", { timeout: 120000 }, async (t) => {
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const cases = [
    ["loading exact", `<div class="loading" style="width:100px;height:20px;background:#ddd"></div>`, true],
    ["shimmering", `<div class="shimmering" style="width:100px;height:20px;background:#ddd"></div>`, true],
    ["skeletonLoader", `<div class="skeletonLoader" style="width:100px;height:20px;background:#ddd"></div>`, true],
    ["is-loading", `<div class="is-loading" style="width:100px;height:20px;background:#ddd"></div>`, true],
    ["skeleton class with visible text", `<div class="skeleton-box" style="width:160px;height:20px;background:#ddd;font:16px Arial,sans-serif">Loading content</div>`, false],
    ["tailwind placeholder variant", `<input class="placeholder:text-ink-500" placeholder="Search" style="font:16px Arial,sans-serif"><p style="font:16px Arial,sans-serif">Search field</p>`, false],
  ];
  for (const [label, body, expectSkeleton] of cases) {
    await page.setContent(`<!doctype html><style>body{margin:0;font:16px Arial,sans-serif}</style><body>${body}</body>`);
    await page.addScriptTag({ content: script });
    const out = await page.evaluate(async () => {
      const capture = await Q.captureSelection(
        [document.body],
        new AbortController().signal,
        () => {},
        false,
        { depth: "quick", fullPage: true, maxScrollDurationMs: 5000 },
      );
      return {
        status: capture.meta.status,
        settledTimedOut: capture.meta.textIntegrity?.settledTimedOut,
        skeletons: capture.meta.textIntegrity?.skeletonsDetected,
        warnings: capture.warnings,
      };
    });
    if (expectSkeleton) {
      assert.ok(out.skeletons >= 1, `${label}: capture must tag a skeleton`);
      assert.equal(out.settledTimedOut, true, `${label}: settle wait must treat the same element as busy`);
      assert.equal(out.status, "partial", `${label}: status must be partial`);
      assert.ok(
        out.warnings.some((w) => /Skeleton\/loading placeholder detected/.test(w)),
        `${label}: skeleton warning missing from ${JSON.stringify(out.warnings)}`,
      );
    } else {
      assert.equal(out.skeletons, 0, `${label}: capture must not tag a skeleton`);
      assert.equal(out.settledTimedOut, false, `${label}: settle wait must not treat the element as busy`);
      assert.equal(out.status, "complete", `${label}: status must stay complete`);
    }
  }
});

test("conic gradients keep from-angle and position in plugin and clipboard paints", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; }
    main { width: 80px; height: 40px; background: conic-gradient(from 200deg at 25% 75%, rgb(255, 0, 0) 0deg, rgb(0, 0, 255) 360deg); }
  </style><main></main>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const { capture, quick } = await page.evaluate(async () => {
    const capture = await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, settle: false },
    );
    return { capture, quick: Q.buildFigmaClipboardPayload(capture).html };
  });
  const main = flatten(capture.root).find((layer) => layer.name === "main");
  assert.equal(main?.gradient?.type, "conic");
  assert.equal(main.gradient.angle, 200);
  assert.ok(Math.abs(main.gradient.conic?.cx - 0.25) < 1e-6, JSON.stringify(main.gradient.conic));
  assert.ok(Math.abs(main.gradient.conic?.cy - 0.75) < 1e-6, JSON.stringify(main.gradient.conic));

  const expected = conicTransform(main.gradient, 80, 40);
  const recorder = plugin({ availableFonts: ["Inter", "Arial"] });
  await recorder.send({
    type: "import",
    channel: "qa",
    requestId: "conic-native",
    raw: "TO-FIGMA/1 " + JSON.stringify(capture),
    mode: "smart",
    confirmed: true,
  });
  assert.equal(recorder.messages.at(-1).done, true, recorder.messages.at(-1).status);
  const native = recorder.nodes.find(
    (node) => !node.removed && node.fills?.some((paint) => paint.type === "GRADIENT_ANGULAR"),
  );
  assert.ok(native, "plugin must paint an angular gradient");
  const fill = native.fills.find((paint) => paint.type === "GRADIENT_ANGULAR");
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 3; col++)
      assert.ok(
        Math.abs(fill.gradientTransform[row][col] - expected[row][col]) < 1e-6,
        `native transform ${JSON.stringify(fill.gradientTransform)} != ${JSON.stringify(expected)}`,
      );

  // The CSS from-angle ray must land on Figma's 0-radian (+x) gradient ray.
  const [cx, cy] = [main.gradient.conic.cx, main.gradient.conic.cy];
  const theta = (200 * Math.PI) / 180;
  // A physical ray on the 80x40 box converted back to unit-square coordinates.
  const point = [cx + (4 * Math.sin(theta)) / 80, cy - (4 * Math.cos(theta)) / 40];
  const [m00, m01, m02] = fill.gradientTransform[0];
  const [m10, m11, m12] = fill.gradientTransform[1];
  const gx = m00 * point[0] + m01 * point[1] + m02;
  const gy = m10 * point[0] + m11 * point[1] + m12;
  assert.ok(Math.abs(gy - 0.5) < 1e-6, `from-angle ray y ${gy}`);
  assert.ok(gx > 0.5, `from-angle ray x ${gx}`);

  const quickNodes = decodeFigmaData(parseClipboardHtml(quick).fig).message.nodeChanges;
  const quickPaint = quickNodes
    .find((node) => node.fillPaints?.some((paint) => paint.type === "GRADIENT_ANGULAR"))
    ?.fillPaints.find((paint) => paint.type === "GRADIENT_ANGULAR");
  assert.ok(quickPaint, "quick clipboard must include the angular gradient");
  const quickTransform = quickPaint.transform;
  assert.ok(Math.abs(quickTransform.m00 - expected[0][0]) < 1e-6);
  assert.ok(Math.abs(quickTransform.m01 - expected[0][1]) < 1e-6);
  assert.ok(Math.abs(quickTransform.m02 - expected[0][2]) < 1e-6);
  assert.ok(Math.abs(quickTransform.m10 - expected[1][0]) < 1e-6);
  assert.ok(Math.abs(quickTransform.m11 - expected[1][1]) < 1e-6);
  assert.ok(Math.abs(quickTransform.m12 - expected[1][2]) < 1e-6);
});

test("fixed toast in a zero-height notifications wrapper keeps compact viewport geometry", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px Arial, sans-serif; }
    main { height: 1600px; background: #eee; }
    section { height: 0; }
    ol { position: fixed; right: 24px; bottom: 24px; width: 400px; height: 202px; margin: 0; padding: 0; list-style: none; background: #fff; }
    li { padding: 16px; }
  </style><main>Long page content</main><section aria-label="Notifications alt+T"><ol><li>We use cookies</li></ol></section>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () =>
    Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", fullPage: true, settle: false },
    ),
  );
  const wrapper = flatten(capture.root).find((layer) => layer.name === "Notifications alt+T");
  assert.ok(wrapper, "notifications wrapper must be captured");
  assert.ok(
    Math.abs(wrapper.box.y - 474) < 0.6,
    `wrapper should anchor at the fixed toast, got ${JSON.stringify(wrapper.box)}`,
  );
  assert.ok(
    wrapper.box.h <= 203 && wrapper.box.h > 200,
    `wrapper must stay toast-sized instead of spanning the page: ${JSON.stringify(wrapper.box)}`,
  );
  assert.equal(wrapper.positioning, "static", "wrapper positioning must survive capture");
  const toast = flatten(wrapper).find((layer) => layer.name === "ol");
  assert.ok(toast, "toast list must stay inside the wrapper");
  assert.equal(toast.positioning, "fixed");
  assert.ok(Math.abs(toast.box.x - 476) < 0.6, JSON.stringify(toast.box));
  assert.ok(Math.abs(toast.box.y) < 0.6, JSON.stringify(toast.box));
  assert.ok(flatten(wrapper).some((layer) => layer.text?.value === "We use cookies"));
});

test("a hidden zero-size sibling does not steal the top-bar snapshot or duplicate it", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px Arial, sans-serif; }
    .bar { height: 25px; background: rgb(236, 236, 238); }
    .spacer { height: 64px; }
    section { height: 600px; }
  </style><body>
    <div hidden></div>
    <div class="bar" aria-hidden="true"></div>
    <header style="position: sticky; top: 0; height: 69px; background: #fff">Head</header>
    <main>${Array.from({ length: 8 }, (_, i) => `<section>Section ${i}</section><div class="spacer"></div>`).join("")}</main>
    <footer style="height: 300px">Foot</footer>
  </body>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () =>
    Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "deep", fullPage: true, maxScrollDurationMs: 15000, maxScrollSteps: 64 },
    ),
  );
  const bars = capture.root.children.filter(
    (layer) => layer.kind === "frame" && layer.box.y === 0 && Math.abs(layer.box.h - 25) < 0.6,
  );
  assert.equal(bars.length, 1, `top bar must appear once: ${JSON.stringify(bars.map((b) => b.box))}`);
  assert.equal(bars[0].box.w, 900);
});

test("data-settle sections wait for their reveal transition before snapshotting", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px Arial, sans-serif; }
    [data-settle="armed"] .settle-item { opacity: 0; }
    [data-settle="in"] .settle-item { opacity: 1; transition: opacity .2s linear; }
  </style>
  <div style="height:1000px">Intro</div>
  <section data-settle="armed" style="height:500px">
    <div class="settle-item" data-settle-item style="padding:16px;font:20px Arial">FAQ question label</div>
  </section>
  <div style="height:700px">End</div>
  <script>
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        setTimeout(() => {
          entry.target.setAttribute("data-settle", "in");
          io.unobserve(entry.target);
        }, 320);
      }
    }, { threshold: 0.25 });
    document.querySelectorAll('[data-settle="armed"]').forEach((el) => io.observe(el));
  </script>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () =>
    Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "deep", fullPage: true, maxScrollDurationMs: 15000, maxScrollSteps: 64 },
    ),
  );
  const texts = flatten(capture.root)
    .filter((layer) => layer.kind === "text")
    .map((layer) => layer.text.value);
  assert.ok(
    texts.some((value) => value.includes("FAQ question label")),
    `armed section text must survive the reveal: ${JSON.stringify(texts)}`,
  );
  assert.doesNotMatch(capture.warnings.join("\n"), /Lazy scroll budget|Scroll duration limit/);
  assert.equal(capture.meta.status, "complete");
});

test("mobile full-page captures preserve html, body, gradient, and default canvas backgrounds even when content overflows", { timeout: 90000 }, async (t) => {
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());

  const runMobile = async (html) => {
    const server = await serve(html);
    t.after(() => server.server.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await page.goto(server.url + "/", { waitUntil: "load" });
      await page.addScriptTag({ content: script });
      return await page.evaluate(async () =>
        Q.captureSelection(
          [document.body],
          new AbortController().signal,
          () => {},
          false,
          { depth: "deep", fullPage: true, maxScrollDurationMs: 5000 },
        ),
      );
    } finally {
      await page.close();
    }
  };

  // 1. Mobile body with margin + horizontal overflow beyond 390px keeps opaque Canvas fill.
  const marginOverflow = await runMobile(
    '<!doctype html><html><body style="margin:8px;min-width:420px"><p>Overflowing mobile</p></body></html>',
  );
  assert.equal(marginOverflow.root.paint.a, 1, "inset overflowing mobile root must have an opaque background fill");
  const p = plugin({ availableFonts: ["Inter", "Arial"] });
  await p.send({
    type: "import",
    channel: "qa",
    requestId: "qa-mobile-bg",
    raw: "TO-FIGMA/1 " + JSON.stringify(marginOverflow),
    mode: "smart",
    confirmed: true,
  });
  const done1 = p.messages.at(-1);
  assert.equal(done1.done, true, done1.status);
  assert.ok(p.figma.currentPage.children[0].fills.length > 0, "Figma root frame receives background fill");

  // 2. HTML background color with transparent overflowing body is preserved.
  const htmlBgOverflow = await runMobile(
    '<!doctype html><html style="background:#f0f0f2"><body style="margin:0"><div style="width:440px">Wide</div></body></html>',
  );
  assert.ok(
    Math.abs(htmlBgOverflow.root.paint.r - 240 / 255) < 0.02 && htmlBgOverflow.root.paint.a === 1,
    `html background color must survive mobile overflow: ${JSON.stringify(htmlBgOverflow.root.paint)}`,
  );

  // 3. HTML CSS linear-gradient propagates when body has no background.
  const htmlGrad = await runMobile(
    '<!doctype html><html style="background:linear-gradient(135deg,#ffffff,#dddddd)"><body style="margin:0"><div>Gradient</div></body></html>',
  );
  assert.ok(
    htmlGrad.root.gradient || (htmlGrad.root.gradientUnderlays && htmlGrad.root.gradientUnderlays.length > 0),
    "html CSS gradient must propagate onto root frame",
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { plugin } from "./contract.mjs";

async function compileExtension() {
  const result = await build({
    stdin: {
      contents:
        'export { captureSelection } from "./extension/capture"; export { settleForCapture } from "./extension/wait";',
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

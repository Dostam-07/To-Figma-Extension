import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";
import { inferStack } from "../shared/layout.ts";
import { sizing } from "../shared/sizing.ts";

async function compileExtension() {
  const result = await build({
    stdin: {
      contents:
        'export { captureSelection } from "./extension/capture"; export { buildFigmaClipboardPayload } from "./shared/figma-kiwi";',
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

function keyOf(guid) {
  return `${guid.sessionID}/${guid.localID}`;
}

function childrenOf(nodes, parent) {
  const pk = keyOf(parent.guid);
  return nodes
    .filter((n) => n.parentIndex && keyOf(n.parentIndex.guid) === pk)
    .sort((a, b) =>
      String(a.parentIndex.position).localeCompare(String(b.parentIndex.position)),
    );
}

test("Quick Copy emits row-reverse, column-reverse, and wrap-reverse in visual stack order", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 14px/20px Arial, sans-serif; }
    .rr { display: flex; flex-direction: row-reverse; gap: 8px; width: 220px; }
    .cr { display: flex; flex-direction: column-reverse; gap: 8px; width: 120px; }
    .wr { display: flex; flex-direction: row; flex-wrap: wrap-reverse; gap: 8px; width: 130px; }
    .box { width: 60px; height: 30px; flex-shrink: 0; }
    .rr { position: relative; }
    .badge { position: absolute; right: 0; top: 0; width: 10px; height: 10px; background: red; }
  </style>
  <div class="rr" id="rr"><div class="box">A</div><div class="box">B</div><span class="badge"></span></div>
  <div class="cr" id="cr"><div class="box">1</div><div class="box">2</div></div>
  <div class="wr" id="wr"><div class="box">R1a</div><div class="box">R1b</div><div class="box">R2</div></div>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 600, height: 500 } });
  await page.goto(server.url, { waitUntil: "load" });
  await page.addScriptTag({ content: script });

  const { html } = await page.evaluate(async () => {
    const capture = await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", settle: false },
    );
    return { html: Q.buildFigmaClipboardPayload(capture).html };
  });

  const nodes = decodeFigmaData(parseClipboardHtml(html).fig).message.nodeChanges;
  const textOf = (n) => {
    if (n.textData?.characters) return n.textData.characters;
    return childrenOf(nodes, n).map(textOf).join("");
  };

  const stackFrames = nodes.filter((n) => n.stackMode);
  const rrNode = stackFrames.find((n) => textOf(n) === "BA" && n.stackMode === "HORIZONTAL");
  assert.ok(rrNode, "row-reverse emits B then A in visual order");
  assert.ok(
    childrenOf(nodes, rrNode).some((c) => c.stackPositioning === "ABSOLUTE"),
    "floating badge child is preserved when reordering with stack.order",
  );

  const crNode = stackFrames.find((n) => textOf(n) === "21" && n.stackMode === "VERTICAL");
  assert.ok(crNode, "column-reverse emits 2 then 1 in visual order");

  const wrNode = stackFrames.find((n) => n.stackWrap === "WRAP" && textOf(n) === "R2R1aR1b");
  assert.ok(wrNode, "wrap-reverse emits top row R2 before bottom row R1a,R1b");
});

test("semi-transparent body with no html background is composited only once", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; background: rgba(0, 0, 0, 0.5); font: 16px Arial, sans-serif; }
  </style><p>Half gray</p>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  await page.goto(server.url, { waitUntil: "load" });
  await page.addScriptTag({ content: script });

  const capture = await page.evaluate(async () =>
    Q.captureSelection([document.body], new AbortController().signal, () => {}, false, {
      depth: "quick",
      settle: false,
    }),
  );

  assert.equal(capture.root.paint.a, 1);
  assert.ok(
    Math.abs(capture.root.paint.r - 0.5) < 0.02 &&
      Math.abs(capture.root.paint.g - 0.5) < 0.02 &&
      Math.abs(capture.root.paint.b - 0.5) < 0.02,
    `expected ~0.5 gray (single composite), got ${JSON.stringify(capture.root.paint)}`,
  );
});

test("negative margin-left/margin-top on body wraps in clipped Page frame with matching coordinates", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    html { background: #f4f4f4; }
    body { margin: -20px 0 0 -40px; padding: 0; width: 680px; background: #fff; font: 16px/24px Arial, sans-serif; }
    p { margin: 0; padding: 40px 0 0 80px; }
  </style><p id="target">Aligned text</p>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  await page.goto(server.url, { waitUntil: "load" });
  await page.addScriptTag({ content: script });

  const { capture, html, rect } = await page.evaluate(async () => {
    const capture = await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", settle: false },
    );
    const r = document.getElementById("target").getBoundingClientRect();
    return {
      capture,
      html: Q.buildFigmaClipboardPayload(capture).html,
      rect: { left: r.left, top: r.top },
    };
  });

  assert.equal(capture.root.name, "Page");
  assert.equal(capture.root.clip, true);
  assert.equal(capture.root.flow, "free");
  assert.equal(capture.root.box.w, 640);
  const bodyLayer = capture.root.children[0];
  assert.equal(bodyLayer.box.x, -40);
  assert.equal(bodyLayer.box.y, -20);

  const nodes = decodeFigmaData(parseClipboardHtml(html).fig).message.nodeChanges;
  const index = new Map(nodes.map((n) => [keyOf(n.guid), n]));
  let x = 0;
  let y = 0;
  for (
    let n = nodes.find((n) => n.textData?.characters === "Aligned text");
    n;
    n = n.parentIndex && index.get(keyOf(n.parentIndex.guid))
  ) {
    x += n.transform?.m02 ?? 0;
    y += n.transform?.m12 ?? 0;
  }
  assert.ok(Math.abs(x - (rect.left + 80)) < 1, `expected x=${rect.left + 80}, got ${x}`);
  assert.ok(Math.abs(y - (rect.top + 40)) < 1, `expected y=${rect.top + 40}, got ${y}`);
});

test("semi-transparent body over html gradient layers Page gradient beneath body tint", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    html { background: linear-gradient(180deg, #112233, #ddeeff); }
    body { margin: 0; background: rgba(255, 0, 0, 0.3); min-height: 200px; font: 16px Arial, sans-serif; }
  </style><p>Tinted over gradient</p>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  await page.goto(server.url, { waitUntil: "load" });
  await page.addScriptTag({ content: script });

  const { capture, html } = await page.evaluate(async () => {
    const capture = await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", settle: false },
    );
    return { capture, html: Q.buildFigmaClipboardPayload(capture).html };
  });

  assert.equal(capture.root.name, "Page");
  assert.ok(capture.root.gradient, "Page carries html gradient");
  const bodyLayer = capture.root.children[0];
  assert.ok(bodyLayer.paint.a > 0 && bodyLayer.paint.a < 1, "body keeps semi-transparent tint");
  assert.ok(Math.abs(bodyLayer.paint.a - 0.3) < 0.02);

  const nodes = decodeFigmaData(parseClipboardHtml(html).fig).message.nodeChanges;
  const pageNode = nodes.find((n) => n.name === "Page");
  assert.ok(pageNode.fillPaints.some((p) => p.type === "GRADIENT_LINEAR"));
  const bodyNode = childrenOf(nodes, pageNode)[0];
  assert.ok(bodyNode.fillPaints.some((p) => p.type === "SOLID" && Math.abs(p.opacity - 0.3) < 0.02));
});

test("centered example.com-style body card keeps measured height inside viewport-tall Page", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    html { background: #f0f0f2; }
    body { width: 600px; margin: 80px auto; padding: 32px; background: #fdfdff; border-radius: 8px; font: 16px/24px Arial, sans-serif; }
    h1 { margin: 0 0 12px; font-size: 24px; line-height: 30px; }
    p { margin: 0; }
  </style><h1>Example Domain</h1><p>Short centered card body.</p>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1200, height: 980 } });
  await page.goto(server.url, { waitUntil: "load" });
  await page.addScriptTag({ content: script });

  const { capture, bodyHeight } = await page.evaluate(async () => {
    const capture = await Q.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", settle: false },
    );
    return { capture, bodyHeight: document.body.getBoundingClientRect().height };
  });

  assert.equal(capture.root.name, "Page");
  assert.equal(capture.root.box.h, 980);
  const card = capture.root.children[0];
  assert.ok(card.box.h < 300, `expected compact card height (~${bodyHeight}), got ${card.box.h}`);
  assert.ok(Math.abs(card.box.h - bodyHeight) < 2, `expected ${bodyHeight}, got ${card.box.h}`);
});

test("flex-wrap with min-height and height: auto keeps wrapping Auto Layout and FIXED vertical sizing", () => {
  const mkItem = (x, y, w = 80, h = 40) => ({
    kind: "frame",
    name: "Item",
    box: { x, y, w, h },
    padding: [0, 0, 0, 0],
    opacity: 1,
    paint: { r: 1, g: 1, b: 1, a: 1 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "free",
    children: [],
  });
  const wrapNode = {
    kind: "frame",
    name: "WrapMinHeight",
    box: { x: 0, y: 0, w: 200, h: 200 },
    padding: [10, 10, 10, 10],
    opacity: 1,
    paint: { r: 1, g: 1, b: 1, a: 1 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "row",
    flexDirection: "row",
    flexWrap: "wrap",
    justify: "start",
    align: "start",
    rowGap: 8,
    columnGap: 8,
    heightPolicy: "auto",
    children: [mkItem(10, 10), mkItem(98, 10), mkItem(10, 58)],
  };

  const stack = inferStack(wrapNode);
  assert.ok(stack, "expected wrap stack with min-height extra space");
  assert.equal(stack.wrapGap, 8);
  assert.equal(sizing(wrapNode, stack).y, "FIXED");
});

test("wrapped flex nav ul fills bounded horizontal header when safe and stays FIXED in HUG/WRAP parents", () => {
  const mkItem = (x, y, w = 80, h = 24) => ({
    kind: "frame",
    name: "Link",
    box: { x, y, w, h },
    padding: [0, 0, 0, 0],
    opacity: 1,
    paint: { r: 0, g: 0, b: 0, a: 0 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "free",
    children: [],
  });
  const brand = mkItem(0, 0, 120, 32);
  const navUl = {
    kind: "frame",
    name: "NavList",
    box: { x: 136, y: 0, w: 637, h: 32 },
    padding: [0, 0, 0, 0],
    opacity: 1,
    paint: { r: 0, g: 0, b: 0, a: 0 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "row",
    flexDirection: "row",
    flexWrap: "wrap",
    justify: "start",
    align: "start",
    rowGap: 8,
    columnGap: 16,
    widthPolicy: "auto",
    heightPolicy: "auto",
    children: [mkItem(0, 0, 100, 24), mkItem(116, 0, 100, 24)],
  };
  const header = {
    kind: "frame",
    name: "Header",
    box: { x: 0, y: 0, w: 773, h: 48 },
    padding: [8, 0, 8, 0],
    opacity: 1,
    paint: { r: 1, g: 1, b: 1, a: 1 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "row",
    flexDirection: "row",
    justify: "start",
    align: "start",
    children: [brand, navUl],
  };
  const navStack = { axis: "row", main: "start", cross: "start", gap: 16, wrapGap: 8, error: 0 };
  const fixedHeaderStack = { axis: "row", main: "start", cross: "start", gap: 16, error: 0 };

  assert.equal(
    sizing(navUl, navStack, { node: header, stack: fixedHeaderStack, size: { x: "FIXED", y: "HUG" } }).x,
    "FILL",
    "nav ul fills bounded row header when it is trailing/tight-fit",
  );
  assert.equal(
    sizing(navUl, navStack, { node: header, stack: fixedHeaderStack, size: { x: "HUG", y: "HUG" } }).x,
    "FIXED",
    "nav ul never causes Fill-in-Hug cycle",
  );
  assert.equal(
    sizing(navUl, navStack, { node: header, stack: { ...fixedHeaderStack, wrapGap: 8 }, size: { x: "FIXED", y: "HUG" } }).x,
    "FIXED",
    "nav ul stays FIXED inside a wrapping parent row",
  );
});

test("SVG stop-color=currentColor resolves against the stop computed color", { timeout: 90000 }, async (t) => {
  const dataUri =
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><defs><linearGradient id="g"><stop offset="0%" style="color: rgb(255, 0, 0)" stop-color="currentColor"/><stop offset="100%" style="color: rgb(0, 0, 255)" stop-color="currentColor"/></linearGradient></defs><rect width="40" height="40" fill="url(#g)"/></svg>`,
    );
  const server = await serve(`<!doctype html><style>
    body { margin: 0; }
    svg { color: rgb(0, 0, 0); }
    #s1 { color: rgb(220, 30, 40); }
    #s2 { color: rgb(20, 120, 240); }
  </style>
  <svg id="inline" width="40" height="40" viewBox="0 0 40 40">
    <defs><linearGradient id="lg">
      <stop id="s1" offset="0%" stop-color="currentColor"></stop>
      <stop id="s2" offset="100%" stop-color="currentColor"></stop>
    </linearGradient></defs>
    <rect width="40" height="40" fill="url(#lg)"></rect>
  </svg>
  <img id="img" src="${dataUri}" width="40" height="40" alt="grad">`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.goto(server.url, { waitUntil: "load" });
  await page.addScriptTag({ content: script });

  const capture = await page.evaluate(async () =>
    Q.captureSelection([document.body], new AbortController().signal, () => {}, false, {
      depth: "quick",
      settle: false,
    }),
  );

  const svgs = [];
  const walk = (n) => {
    if (n.kind === "svg" && n.svg) svgs.push(n.svg);
    for (const c of n.children || []) walk(c);
  };
  walk(capture.root);
  assert.ok(svgs.length >= 2, `expected 2 serialized SVGs, got ${svgs.length}`);
  assert.match(svgs[0], /stop-color="rgb\(220, 30, 40\)"/);
  assert.match(svgs[0], /stop-color="rgb\(20, 120, 240\)"/);
  assert.match(svgs[1], /stop-color="rgb\(255, 0, 0\)"/);
  assert.match(svgs[1], /stop-color="rgb\(0, 0, 255\)"/);
});

test("CSS gradients with background-size: 100% 100% and 100% are preserved while tiled gradients are dropped", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; display: flex; gap: 10px; }
    div { width: 100px; height: 60px; }
    #full2 { background-image: linear-gradient(90deg, #f00, #00f); background-size: 100% 100%; }
    #full1 { background-image: linear-gradient(90deg, #0f0, #00f); background-size: 100%; }
    #tiled { background-image: linear-gradient(90deg, #000, #fff); background-size: 20px 20px; }
  </style>
  <div id="full2"></div><div id="full1"></div><div id="tiled"></div>`);
  t.after(() => server.server.close());
  const script = await compileExtension();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 500, height: 200 } });
  await page.goto(server.url, { waitUntil: "load" });
  await page.addScriptTag({ content: script });

  const capture = await page.evaluate(async () =>
    Q.captureSelection([document.body], new AbortController().signal, () => {}, false, {
      depth: "quick",
      settle: false,
    }),
  );

  const divs = capture.root.children.filter((c) => c.kind === "frame");
  assert.equal(divs.length, 3);
  assert.ok(divs[0].gradient, "background-size: 100% 100% keeps gradient");
  assert.ok(divs[1].gradient, "background-size: 100% keeps gradient");
  assert.equal(divs[2].gradient, undefined, "tiled 20px 20px gradient stays dropped");
});

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";

const PAGE = `<!doctype html>
<html>
<head>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; width: 1000px; font-family: Inter, sans-serif; }
  .banner { display: flex; align-items: center; gap: 12px; height: 60px; padding: 0 20px; background: #111; color: #fff; }
  .banner a { display: block; padding: 4px 8px; color: #fff; text-decoration: none; font-size: 14px; line-height: 20px; }
  .banner span { font-size: 14px; line-height: 20px; }
  .hero { display: block; margin-top: -20px; height: 160px; padding: 20px; background: #eef; }
  .hero h1 { margin: 0; font-size: 30px; line-height: 36px; }
  .content { display: block; padding: 30px 20px; background: #fff; }
  .row { display: flex; justify-content: center; gap: 20px; }
  .card { display: block; width: 260px; min-height: 220px; padding: 16px 16px 70px; background: #f5f5f5; position: relative; }
  .card h2 { margin: 0 0 12px; font-size: 20px; line-height: 24px; }
  .card p { margin: 0; font-size: 14px; line-height: 20px; }
  .link { position: absolute; left: 16px; bottom: 16px; margin: 0; width: 220px; padding-right: 40px; font-size: 16px; line-height: 22px; color: #333; }
  .stage { display: flex; align-items: flex-start; position: relative; width: 260px; height: 90px; overflow: hidden; }
  .stage .bar { width: 90px; height: 90px; margin-left: 24px; background: #ddd; }
  .stage .label { margin: 0; font-size: 18px; line-height: 22px; transform: translateY(-12px); }
  .pin-spacer { padding-bottom: 300px; }
  .pinned { display: block; height: 90px; padding: 20px; background: #efe; }
  .after { display: block; padding: 20px; background: #fff; }
  .nudge { display: block; padding: 20px; background: #ffd; transform: translateY(-5px); }
</style>
</head>
<body>
  <nav class="banner">
    <a href="#">Home</a>
    <span>News</span>
  </nav>
  <section class="hero">
    <h1>Hero title that wraps like a real page</h1>
  </section>
  <section class="content">
    <div class="row">
      <article class="card">
        <h2>First card</h2>
        <p>Body text inside the card flows in an Auto Layout stack.</p>
        <p class="link">Explore now <i style="padding-left:10px">→</i></p>
      </article>
      <article class="card">
        <h2>Second card</h2>
        <p>Second card body.</p>
        <p class="link">Partner with Us <i style="padding-left:10px">→</i></p>
      </article>
      <div class="stage">
        <div class="bar" role="img" aria-label="Stage backdrop"></div>
        <p class="label">Layered label</p>
      </div>
    </div>
  </section>
  <div class="pin-spacer">
    <section class="pinned"><p style="margin:0;font-size:16px;line-height:22px">Pinned band</p></section>
  </div>
  <section class="after"><p style="margin:0;font-size:16px;line-height:22px">After pin</p></section>
  <section class="nudge"><p style="margin:0;font-size:16px;line-height:22px">Nudged section</p></section>
</body>
</html>`;

test("Quick Copy puts every text layer in native Auto Layout and reconstructs block flow, cards, inline links and negative-margin overlap", async (t) => {
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(PAGE);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const bundle = await build({
    stdin: {
      contents: `
        export { captureSelection } from "./extension/capture";
        export { buildFigmaClipboardPayload } from "./shared/figma-kiwi";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "ToFigmaAutoLayoutTest",
    write: false,
  });

  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "networkidle" });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const html = await page.evaluate(async () => {
    const ctrl = new AbortController();
    const capture = await window.ToFigmaAutoLayoutTest.captureSelection(
      [document.body],
      ctrl.signal,
      () => {},
      true,
      { full: true, scroll: false },
    );
    return window.ToFigmaAutoLayoutTest.buildFigmaClipboardPayload(capture, { fontMode: "arial" }).html;
  });

  const decoded = decodeFigmaData(parseClipboardHtml(html).fig);
  const nodes = decoded.message.nodeChanges;
  const byGuid = new Map(nodes.map((n) => [`${n.guid.sessionID}:${n.guid.localID}`, n]));
  const parent = (n) => (n.parentIndex ? byGuid.get(`${n.parentIndex.guid.sessionID}:${n.parentIndex.guid.localID}`) : null);
  const lineage = (n) => {
    const out = [];
    let current = n;
    while ((current = parent(current))) out.push(current);
    return out;
  };
  const findText = (needle) => {
    const node = nodes.find((n) => n.type === "TEXT" && n.textData?.characters?.includes(needle));
    assert.ok(node, `expected captured text containing ${needle}`);
    return node;
  };

  const texts = nodes.filter((n) => n.type === "TEXT");
  assert.ok(texts.length >= 8, `expected all fixture text, got ${texts.length}`);
  for (const text of texts) {
    const direct = parent(text);
    assert.ok(direct?.stackMode, `text "${text.name}" must live in an Auto Layout frame, parent was ${direct?.name}`);
  }

  const root = nodes.find((n) => n.type === "FRAME" && n.name === "body");
  assert.ok(root, "expected root body frame");
  assert.equal(root.stackMode, "VERTICAL", "root block flow must be native Auto Layout");
  assert.equal(root.stackPrimarySizing, "RESIZE_TO_FIT", "root height must Hug so sections reflow when text grows");

  // Negative margin hero overlaps the nav; it stays measured/absolute while the rest of the body flows.
  const hero = lineage(findText("Hero title that wraps")).find((n) => n.type === "FRAME" && n.stackPositioning === "ABSOLUTE");
  assert.ok(hero, "negative-margin overlapping hero must stay an absolute measured child");
  assert.equal(parent(hero)?.name, "body");
  assert.equal(parent(hero)?.stackMode, "VERTICAL");

  // Single-child block wrapper around the nav link becomes Auto Layout.
  const home = findText("Home");
  assert.equal(parent(home)?.stackMode, "VERTICAL");
  assert.equal(parent(parent(home))?.stackMode, "HORIZONTAL", "banner row must be horizontal Auto Layout");

  // Block section containing a flex row is Auto Layout too, not only the inner flex row.
  const firstCard = findText("First card");
  const row = lineage(firstCard).find((n) => n.stackMode === "HORIZONTAL");
  assert.ok(row, "card row must be horizontal Auto Layout");
  const contentSection = parent(row);
  assert.equal(contentSection?.stackMode, "VERTICAL", "outer content block must be vertical Auto Layout");
  assert.equal(contentSection?.stackChildAlignSelf, "STRETCH");

  // Card and its absolute inline link: inline icon padding is captured as one editable text layer.
  const card = parent(firstCard);
  assert.equal(card?.stackMode, "VERTICAL");
  const explore = findText("Explore now");
  assert.match(explore.textData.characters, /^Explore now\s*→$/);
  assert.equal(nodes.filter((n) => n.type === "TEXT" && /Explore now|Leadership/.test(n.textData?.characters ?? "")).length, 1);
  const linkFrame = parent(explore);
  assert.equal(linkFrame?.stackMode, "VERTICAL", "link text must sit inside an Auto Layout frame");
  assert.equal(linkFrame?.stackPositioning, "ABSOLUTE", "source absolute link position is preserved on the frame");
  assert.equal(linkFrame?.stackPrimarySizing, "RESIZE_TO_FIT", "absolute link frame hugs its text height");
  assert.equal(parent(linkFrame)?.stackMode, "VERTICAL");

  // Layered/transformed stage cannot itself stack; its direct text gets an Auto Layout wrapper.
  const layered = findText("Layered label");
  const layeredFrame = parent(layered);
  assert.equal(layeredFrame?.stackMode, "VERTICAL");
  assert.match(layeredFrame?.name ?? "", /Auto layout$/);
  const stage = parent(layeredFrame);
  assert.notEqual(stage?.stackMode, "VERTICAL", "overlapping transformed stage stays measured");
  // The first child of a non-stack frame keeps its measured offset (for example card padding).
  const backdrop = nodes.find((n) => n.name === "Stage backdrop");
  assert.ok(backdrop, "layered stage backdrop exists");
  assert.ok(
    Math.abs((backdrop.transform?.m02 ?? 0) - 24) < 0.5,
    `non-stack first child must keep its measured x offset, got ${backdrop.transform?.m02}`,
  );

  // Synthetic ScrollTrigger pin-spacer padding must not leave an empty band.
  const pinned = findText("Pinned band");
  const afterPin = findText("After pin");
  const pinnedSection = lineage(pinned).find((n) => n.name === "section" || n.type === "FRAME");
  for (const node of lineage(pinned).filter((n) => n.type === "FRAME" && n !== root && n.name !== "body")) {
    assert.ok(node.size.y <= 140, `pin spacer collapsed, got ${node.name} height ${node.size.y}`);
  }
  for (const node of lineage(afterPin).filter((n) => n.type === "FRAME" && n !== root && n.name !== "body")) {
    assert.ok(node.size.y <= 140, `section after pin spacer follows its content, got ${node.name} height ${node.size.y}`);
  }
  assert.ok(root.size.y <= 1050, `root height must not include the 300px pin spacer, got ${root.size.y}`);
  assert.ok(pinnedSection, "pinned section remains in the layer tree");

  // A tiny transform overlap keeps the whole block flow Auto Layout and snaps to contact.
  const nudged = findText("Nudged section");
  const nudgedParent = parent(nudged);
  assert.equal(nudgedParent?.stackMode, "VERTICAL", "nudged text stays inside Auto Layout");
  assert.equal(root.stackMode, "VERTICAL", "tiny transform overlap must not flatten the root Auto Layout");
  assert.equal(root.stackPrimarySizing, "RESIZE_TO_FIT");
});

test("Quick Copy converts padded CSS grids, baseline flex rows, and inline-block rows into native Auto Layout", async (t) => {
  const GRID_AND_FLEX_PAGE = `<!doctype html>
<html>
<head>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; width: 600px; font-family: Inter, sans-serif; }
  .grid-padded {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
    padding: 16px;
    width: 440px;
    background: #fafafa;
  }
  .grid-card { display: block; padding: 12px; background: #fff; }
  .grid-card p { margin: 0; font-size: 14px; line-height: 20px; }
  .baseline-flex {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 12px;
    width: 440px;
    background: #f0f4ff;
  }
  .baseline-flex .big { font-size: 24px; line-height: 30px; }
  .baseline-flex .small { font-size: 14px; line-height: 20px; }
  .inline-block-box {
    display: block;
    padding: 16px;
    width: 440px;
    background: #fff;
  }
  .chip {
    display: inline-block;
    width: 90px;
    padding: 6px 10px;
    margin-right: 12px;
    background: #eef;
    font-size: 13px;
    line-height: 18px;
  }
  .inline-note { margin: 12px 0 0; font-size: 14px; line-height: 20px; }
</style>
</head>
<body>
  <section class="grid-padded" aria-label="GridSection">
    <div class="grid-card"><p>Grid one</p></div>
    <div class="grid-card"><p>Grid two</p></div>
    <div class="grid-card"><p>Grid three</p></div>
    <div class="grid-card"><p>Grid four</p></div>
  </section>
  <section class="baseline-flex" aria-label="BaselineRow">
    <span class="big">Headline</span>
    <span class="small">Caption</span>
  </section>
  <section class="inline-block-box" aria-label="InlineRowBox">
    <span class="chip">Tag A</span><span class="chip">Tag B</span>
    <p class="inline-note">Following paragraph</p>
  </section>
</body>
</html>`;

  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(GRID_AND_FLEX_PAGE);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const bundle = await build({
    stdin: {
      contents: `
        export { captureSelection } from "./extension/capture";
        export { buildFigmaClipboardPayload } from "./shared/figma-kiwi";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "ToFigmaAutoLayoutExtraTest",
    write: false,
  });

  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "networkidle" });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const html = await page.evaluate(async () => {
    const ctrl = new AbortController();
    const capture = await window.ToFigmaAutoLayoutExtraTest.captureSelection(
      [document.body],
      ctrl.signal,
      () => {},
      true,
      { full: true, scroll: false },
    );
    return window.ToFigmaAutoLayoutExtraTest.buildFigmaClipboardPayload(capture, { fontMode: "arial" }).html;
  });

  const decoded = decodeFigmaData(parseClipboardHtml(html).fig);
  const nodes = decoded.message.nodeChanges;
  const byGuid = new Map(nodes.map((n) => [`${n.guid.sessionID}:${n.guid.localID}`, n]));
  const parent = (n) => (n.parentIndex ? byGuid.get(`${n.parentIndex.guid.sessionID}:${n.parentIndex.guid.localID}`) : null);
  const lineage = (n) => {
    const out = [];
    let current = n;
    while ((current = parent(current))) out.push(current);
    return out;
  };
  const findText = (needle) => {
    const node = nodes.find((n) => n.type === "TEXT" && n.textData?.characters?.includes(needle));
    assert.ok(node, `expected text containing ${needle}`);
    return node;
  };

  const gridSection = nodes.find((n) => n.name === "GridSection");
  assert.ok(gridSection, "GridSection frame exists");
  assert.equal(gridSection.stackMode, "HORIZONTAL", "padded 2x2 CSS Grid must become wrapped Auto Layout");
  assert.equal(gridSection.stackWrap, "WRAP");

  const baselineRow = nodes.find((n) => n.name === "BaselineRow");
  assert.ok(baselineRow, "BaselineRow frame exists");
  assert.equal(baselineRow.stackMode, "HORIZONTAL", "baseline-aligned flex row must keep HORIZONTAL Auto Layout");

  const tagA = findText("Tag A");
  const tagARow = lineage(tagA).find((n) => n.stackMode === "HORIZONTAL");
  assert.ok(tagARow, "inline-block tags must group into a HORIZONTAL Auto Layout row");
  const inlineBox = nodes.find((n) => n.name === "InlineRowBox");
  assert.equal(inlineBox?.stackMode, "VERTICAL", "container holding inline-block row and paragraph must be VERTICAL Auto Layout");
});

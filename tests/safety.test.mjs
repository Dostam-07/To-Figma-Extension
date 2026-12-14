import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PNG } from "pngjs";
import { chromium } from "playwright";
import { build } from "esbuild";
import { estimateComplexity, estimatePngVram } from "../shared/complexity.ts";
import { sanitizeSvgText } from "../shared/svg.ts";
import { unpack } from "../shared/schema.ts";
import { plugin } from "./contract.mjs";

function makePngB64(width, height) {
  const png = new PNG({ width: 1, height: 1 });
  const buf = PNG.sync.write(png);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf.toString("base64");
}

function makePngB64(width, height) {
  const png = new PNG({ width: 1, height: 1 });
  const buf = PNG.sync.write(png);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf.toString("base64");
}

test("complexity estimator validates PNG headers, huge dimensions, tree depth, SVG complexity, and boundary SVG safety", async () => {
  const tideB64 = makePngB64(744, 420);
  const info = estimatePngVram(tideB64);
  assert.equal(info.valid, true);
  assert.equal(info.width, 744);
  assert.equal(info.height, 420);
  assert.equal(info.vramBytes, 744 * 420 * 4);

  // Huge PNG dimensions (> 16384) must NOT return 0 VRAM.
  const hugePng = makePngB64(20000, 20000);
  const hugeInfo = estimatePngVram(hugePng);
  assert.equal(hugeInfo.valid, true);
  assert.equal(hugeInfo.vramBytes, 20000 * 20000 * 4);

  // Invalid PNG header must fail validation rather than misreading garbage.
  const fakePng = Buffer.from("iVBORw0KGgoNOTAPNGIHDR1234567890", "utf8").toString("base64");
  assert.equal(estimatePngVram("iVBORw0KGgo" + fakePng.slice(12)).valid, false);

  const leaf = (x) => ({
    kind: "frame",
    name: "box",
    box: { x, y: 0, w: 10, h: 10 },
    opacity: 1,
    paint: { r: 1, g: 1, b: 1, a: 1 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "free",
    padding: [0, 0, 0, 0],
    children: [],
  });
  const small = {
    version: 1,
    assets: [tideB64],
    warnings: [],
    root: { ...leaf(0), box: { x: 0, y: 0, w: 100, h: 100 }, children: [leaf(0)] },
  };
  assert.equal(estimateComplexity(small).risk, "low");

  // Deep nesting (> 96 levels) -> risk: high.
  let deep = leaf(0);
  for (let i = 0; i < 105; i++) {
    deep = { ...leaf(0), children: [deep] };
  }
  const deepEst = estimateComplexity({ version: 1, assets: [], warnings: [], root: deep });
  assert.equal(deepEst.risk, "high");
  assert.ok(deepEst.reasons.some((r) => r.includes("Extreme tree nesting")));

  // Import-boundary SVG sanitization rejects foreignObject & javascript URIs.
  assert.equal(
    sanitizeSvgText('<svg><foreignObject><div/></foreignObject></svg>').ok,
    false,
  );
  assert.throws(
    () =>
      unpack(
        "TO-FIGMA/1 " +
          JSON.stringify({
            version: 1,
            assets: [],
            warnings: [],
            root: {
              ...leaf(0),
              children: [
                {
                  ...leaf(0),
                  kind: "svg",
                  svg: '<svg><a href="javascript:alert(1)"></a></svg>',
                },
              ],
            },
          }),
      ),
    /Unsafe or invalid SVG/,
  );

  // High layer count triggers confirmation gate without creating nodes.
  const huge = {
    version: 1,
    assets: [],
    warnings: [],
    root: {
      ...leaf(0),
      box: { x: 0, y: 0, w: 20000, h: 100 },
      children: Array.from({ length: 2600 }, (_, i) => leaf(i)),
    },
  };
  const est = estimateComplexity(huge);
  assert.equal(est.risk, "high");
  const p = plugin();
  await p.send({ type: "import", raw: "TO-FIGMA/1 " + JSON.stringify(huge) });
  assert.equal(p.messages.at(-1).confirmNeeded, true);
  assert.equal(p.nodes.length, 0);
});

test("geometry clamping, accurate partial failure reporting, and transactional rollback", async () => {
  const mkText = (value, family) => ({
    kind: "text",
    name: value,
    box: { x: 0, y: 0, w: 80, h: 20 },
    opacity: 1,
    paint: { r: 0, g: 0, b: 0, a: 0 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "free",
    padding: [0, 0, 0, 0],
    text: {
      value,
      family,
      weight: 400,
      italic: false,
      size: 14,
      line: 20,
      tracking: 0,
      color: { r: 0, g: 0, b: 0, a: 1 },
      align: "left",
    },
    children: [],
  });
  const clampPayload = {
    version: 1,
    assets: [],
    warnings: [],
    root: {
      kind: "frame",
      name: "Extreme",
      box: { x: 0, y: 0, w: 50000, h: 200 },
      opacity: 1,
      paint: { r: 1, g: 1, b: 1, a: 1 },
      radii: [0, 0, 0, 0],
      stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
      shadows: [
        { color: { r: 0, g: 0, b: 0, a: 0.2 }, x: 0, y: 4, blur: 600, spread: 0, inset: false },
      ],
      clip: false,
      floating: false,
      grow: false,
      flow: "free",
      padding: [0, 0, 0, 0],
      children: [mkText("Ok", "Inter")],
    },
  };
  const p1 = plugin();
  await p1.send({
    type: "import",
    raw: "TO-FIGMA/1 " + JSON.stringify(clampPayload),
    confirmed: true,
  });
  const res1 = p1.messages.at(-1);
  assert.ok(res1.done, res1.status);
  assert.equal(res1.jobState, "completed");
  assert.equal(p1.nodes[0].width, 32768);
  assert.equal(p1.nodes[0].effects[0].radius, 250);

  // Partial failure recovery: report MUST distinguish succeeded vs failed viewports and live node counts.
  let failSecond = false;
  const p2 = plugin();
  const origLoad = p2.figma.loadFontAsync;
  p2.figma.loadFontAsync = async (f) => {
    if (failSecond) throw Error("Simulated second-viewport font failure");
    return origLoad(f);
  };
  const multi = {
    version: 1,
    assets: [],
    warnings: [],
    root: clampPayload.root,
    variants: [
      {
        label: "Desktop",
        viewport: { width: 1280, height: 800 },
        root: { ...clampPayload.root, box: { x: 0, y: 0, w: 1280, h: 200 }, shadows: [] },
      },
      {
        label: "Mobile",
        viewport: { width: 390, height: 844 },
        root: {
          ...clampPayload.root,
          box: { x: 0, y: 0, w: 390, h: 200 },
          shadows: [],
          children: [mkText("Second", "MobileOnlyFont")],
        },
      },
    ],
  };
  p2.figma.ui.postMessage = (m) => {
    p2.messages.push(m);
    if (m.busy && String(m.status).includes("Mobile")) failSecond = true;
  };
  await p2.send({
    type: "import",
    raw: "TO-FIGMA/1 " + JSON.stringify(multi),
    confirmed: true,
  });
  const res2 = p2.messages.at(-1);
  assert.ok(res2.done, res2.status);
  assert.equal(res2.jobState, "partial");
  assert.deepEqual([...res2.report.succeededViewports], ["1280×800"]);
  assert.deepEqual([...res2.report.failedViewports], ["390×844"]);
  assert.equal(res2.report.layers, 2); // Only surviving Desktop frame + text, NOT removed Mobile nodes.
  assert.equal(p2.figma.currentPage.selection.length, 1);

  // Image import error leaves ZERO orphaned nodes.
  const pImgErr = plugin();
  await pImgErr.send({
    type: "import-image",
    name: "bad.png",
    bytes: new Uint8Array([1, 2, 3, 4]),
    width: 100,
    height: 100,
  });
  assert.equal(pImgErr.nodes.length, 0);
  assert.match(pImgErr.messages.at(-1).status, /Unsupported or corrupted/);

  // Transactional rollback on fatal cancellation during design system extraction removes all nodes + styles.
  const pCancel = plugin();
  pCancel.figma.getLocalPaintStylesAsync = undefined;
  let calls = 0;
  pCancel.figma.createPaintStyle = () => {
    calls++;
    if (calls === 1) throw Error("Simulated style abort");
    return { id: "ps1", name: "", paints: [], removed: false, remove() { this.removed = true; } };
  };
  // Cancel mid-render removes everything safely.
  pCancel.figma.loadFontAsync = async () => {
    await pCancel.send({ type: "cancel" });
  };
  await pCancel.send({
    type: "import",
    raw: "TO-FIGMA/1 " + JSON.stringify(clampPayload),
    confirmed: true,
    designSystem: true,
  });
  assert.equal(pCancel.messages.at(-1).jobState, "cancelled");
  assert.ok(pCancel.nodes.every((n) => n.removed));
});

test("component equivalence avoids false merges on visually distinct cards", async () => {
  const card = (name, bg, pad, titleSize) => ({
    kind: "frame",
    name,
    box: { x: 0, y: 0, w: 220, h: 120 },
    opacity: 1,
    paint: bg,
    radii: [8, 8, 8, 8],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "column",
    justify: "start",
    align: "start",
    padding: [pad, pad, pad, pad],
    children: [
      {
        kind: "text",
        name: "Title",
        box: { x: pad, y: pad, w: 160, h: 24 },
        opacity: 1,
        paint: { r: 0, g: 0, b: 0, a: 0 },
        radii: [0, 0, 0, 0],
        stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
        shadows: [],
        clip: false,
        floating: false,
        grow: false,
        flow: "free",
        padding: [0, 0, 0, 0],
        text: {
          value: name,
          family: "Inter",
          weight: 600,
          italic: false,
          size: titleSize,
          line: 24,
          tracking: 0,
          color: { r: 0, g: 0, b: 0, a: 1 },
          align: "left",
        },
        children: [],
      },
    ],
  });
  const payload = {
    version: 1,
    assets: [],
    warnings: [],
    root: {
      kind: "frame",
      name: "Cards",
      box: { x: 0, y: 0, w: 460, h: 120 },
      opacity: 1,
      paint: { r: 1, g: 1, b: 1, a: 1 },
      radii: [0, 0, 0, 0],
      stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
      shadows: [],
      clip: false,
      floating: false,
      grow: false,
      flow: "row",
      justify: "start",
      align: "start",
      padding: [0, 0, 0, 0],
      children: [
        card("Feature card", { r: 0.95, g: 0.95, b: 1, a: 1 }, 16, 20),
        card("Feature card", { r: 0.2, g: 0.2, b: 0.3, a: 1 }, 8, 14),
      ],
    },
  };
  const p = plugin();
  await p.send({
    type: "import",
    raw: "TO-FIGMA/1 " + JSON.stringify(payload),
    components: true,
  });
  const msg = p.messages.at(-1);
  assert.ok(msg.done, msg.status);
  assert.equal(msg.report.componentsCreated, 0);
  assert.equal(msg.report.instancesCreated, 0);
});

test("capture clamps complexity, excludes offscreen scrollables when disabled, and traverses Shadow DOM + gradients", async (t) => {
  const injected = (
    await build({
      stdin: {
        contents: 'export {capture} from "./extension/capture";',
        resolveDir: process.cwd(),
      },
      write: false,
      format: "iife",
      bundle: true,
      globalName: "cap",
    })
  ).outputFiles[0].text;
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><style>
    .wrap { width: 300px; }
    .scroll { width: 200px; height: 60px; overflow: auto; }
    .row-item { height: 50px; }
    .grad { width: 120px; height: 40px; background: linear-gradient(90deg, rgb(79,70,229) 0%, rgb(16,185,129) 100%); border-bottom: 3px dashed rgb(15,23,42); }
  </style>
  <div id="root" style="width: 320px; padding: 10px; background: #fff">
    <div class="wrap">
      <div class="inner">
        <article aria-label="Target card" style="padding: 8px; background: #eef"><b>Inside card</b></article>
      </div>
    </div>
    <div class="grad" aria-label="Gradient pill"></div>
    <div id="shadow-host" aria-label="Shadow widget" style="padding: 4px"></div>
    <canvas id="big" width="5000" height="200" style="width:200px;height:8px"></canvas>
    <svg id="huge-svg" width="40" height="40" viewBox="0 0 40 40"></svg>
    <div id="scroller" class="scroll" aria-label="Long list">
      <div class="row-item">Visible item</div>
      <div class="row-item" style="margin-top:200px">Offscreen item</div>
    </div>
  </div>
  <script>
    const sh = document.getElementById("shadow-host").attachShadow({ mode: "open" });
    sh.innerHTML = "<span>Shadow text</span>";
    const c = document.getElementById("big").getContext("2d");
    c.fillStyle = "#5846d9"; c.fillRect(0, 0, 5000, 200);
    const svg = document.getElementById("huge-svg");
    for (let i = 0; i < 270; i++) {
      const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      r.setAttribute("x", "0"); r.setAttribute("y", "0");
      r.setAttribute("width", "5"); r.setAttribute("height", "5");
      svg.appendChild(r);
    }
  </script>`);
  await page.addScriptTag({ content: injected });

  const outInclude = await page.evaluate(async () => {
    return await cap.capture(
      document.querySelector("#root"),
      new AbortController().signal,
      () => {},
      false,
      { maxScrollExtent: 900, includeScrollable: true },
    );
  });
  assert.equal(outInclude.root.children[0].name, "Target card");
  const gradNode = outInclude.root.children.find((c) => c.name === "Gradient pill");
  assert.ok(gradNode.gradient);
  assert.deepEqual(gradNode.borderWidths, [0, 0, 3, 0]);
  assert.equal(gradNode.borderStyle, "dashed");
  const shadowNode = outInclude.root.children.find((c) => c.name === "Shadow widget");
  assert.ok(shadowNode);
  assert.match(JSON.stringify(shadowNode), /"value":"Shadow text"/);

  const imgInfo = estimatePngVram(outInclude.assets[0]);
  assert.ok(imgInfo.width <= 4096 && imgInfo.height <= 4096);
  assert.ok(outInclude.warnings.some((w) => w.includes("Oversized image downscaled")));
  assert.ok(outInclude.warnings.some((w) => w.includes("Complex SVG")));

  const outNoScroll = await page.evaluate(async () => {
    return await cap.capture(
      document.querySelector("#root"),
      new AbortController().signal,
      () => {},
      false,
      { includeScrollable: false },
    );
  });
  const serialized = JSON.stringify(outNoScroll.root);
  assert.ok(serialized.includes("Visible item"));
  assert.ok(!serialized.includes("Offscreen item"));
  assert.equal(outNoScroll.meta.status, "truncated");
});

import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";
import { plugin } from "./contract.mjs";

let browser;
test.before(async () => {
  browser = await chromium.launch({ channel: "chromium", headless: true });
});
test.after(async () => browser?.close());

async function compile() {
  const result = await build({
    stdin: {
      contents: `
        export { capture } from "./extension/capture";
        export { buildFigmaClipboardPayload } from "./shared/figma-kiwi";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "T",
    write: false,
  });
  return result.outputFiles[0].text;
}

const flatten = (node, out = []) => {
  out.push(node);
  for (const child of node.children || []) flatten(child, out);
  return out;
};

const absoluteBoxes = (node, x = 0, y = 0, out = []) => {
  const left = x + node.box.x;
  const top = y + node.box.y;
  out.push({
    name: node.name,
    kind: node.kind,
    left,
    top,
    right: left + node.box.w,
    bottom: top + node.box.h,
  });
  for (const child of node.children || []) absoluteBoxes(child, left, top, out);
  return out;
};

test(
  "visible-area captures crop the layer tree to the viewport instead of embedding the full document height",
  { timeout: 60000 },
  async (t) => {
    const html = `<!doctype html><style>
    html, body { margin: 0; padding: 0; }
    html { background: #eee; }
    body { font: 16px sans-serif; }
    #top { height: 420px; padding-top: 96px; background: #eef2ff; }
    #gap { height: 1800px; background: #f8fafc; }
    #deep { height: 900px; padding: 600px 0 0 24px; background: #e0f2fe; }
    p { margin: 0; }
  </style>
  <div id="top"><p>Visible hero copy</p></div>
  <div id="gap"><div style="height:400px"></div></div>
  <div id="deep"><p>Deep below fold</p></div>`;
    const script = await compile();
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    });
    t.after(() => page.close());
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    await page.addScriptTag({ content: script });

    const result = await page.evaluate(async () => {
      const signal = new AbortController().signal;
      const visible = await T.capture(document.body, signal, () => {}, false, {
        depth: "quick",
        visible: true,
        settle: false,
      });
      const full = await T.capture(document.body, signal, () => {}, false, {
        depth: "quick",
        settle: false,
      });
      // Synthetic legacy bundle: older visible captures kept the full body.
      const legacy = structuredClone(visible);
      legacy.root.children = [full.root];
      const quick = T.buildFigmaClipboardPayload(legacy).html;
      return { visible, full, legacy, quick };
    });

    assert.equal(result.visible.root.name, "Visible viewport");
    assert.equal(result.visible.root.box.w, 800);
    assert.equal(result.visible.root.box.h, 600);
    assert.equal(result.visible.root.clip, true);
  assert.deepEqual(result.visible.root.paint, { r: 238 / 255, g: 238 / 255, b: 238 / 255, a: 1 });
    assert.equal(result.visible.root.children.length, 1);
    assert.ok(
      result.visible.root.children[0].box.h <= 600.01,
      "visible capture root child must not embed the full document height",
    );
    const boxes = absoluteBoxes(result.visible.root);
    for (const box of boxes) {
      assert.ok(box.left >= -0.01, box.name + " starts left of viewport");
      assert.ok(box.top >= -0.01, box.name + " starts above viewport");
      assert.ok(box.right <= 800.01, box.name + " extends past viewport width");
      assert.ok(
        box.bottom <= 600.01,
        box.name + " extends past viewport height",
      );
    }
    const visibleTexts = flatten(result.visible.root)
      .filter((layer) => layer.kind === "text")
      .map((layer) => layer.text.value);
    assert.ok(visibleTexts.includes("Visible hero copy"));
    assert.ok(!visibleTexts.includes("Deep below fold"));

    assert.ok(
      result.full.root.box.h > 3000,
      "full page still keeps the document height",
    );
    const fullTexts = flatten(result.full.root)
      .filter((layer) => layer.kind === "text")
      .map((layer) => layer.text.value);
    assert.ok(fullTexts.includes("Deep below fold"));

    const quickNodes = decodeFigmaData(parseClipboardHtml(result.quick).fig)
      .message.nodeChanges;
    assert.equal(
      quickNodes.find((node) => node.type === "FRAME" && node.name === "Visible viewport")?.size?.y,
      600,
    );
    assert.equal(quickNodes.find((node) => node.name === "body")?.size?.y, 600);
    assert.ok(
      !quickNodes.some(
        (node) => node.textData?.characters === "Deep below fold",
      ),
    );

    const recorder = plugin();
    await recorder.send({
      type: "import",
      channel: "qa",
      requestId: "legacy-visible",
      raw: "TO-FIGMA/1 " + JSON.stringify(result.legacy),
      mode: "smart",
      confirmed: true,
    });
    assert.equal(recorder.messages.at(-1).done, true);
    const frames = recorder.nodes.filter(
      (node) => node.type === "FRAME" && !node.removed,
    );
    assert.equal(
      frames.find((node) => /visible viewport/i.test(node.name))?.height,
      600,
    );
    assert.equal(frames.find((node) => node.name === "body")?.height, 600);
    assert.ok(
      !recorder.nodes.some(
        (node) => !node.removed && node.characters === "Deep below fold",
      ),
    );
  },
);

test(
  "synthetic CSS gradients keep valid stops and editable layered paints through both transfers",
  { timeout: 60000 },
  async (t) => {
    const html = `<!doctype html><style>
    body { margin: 0; }
    main { width: 400px; height: 200px; background:
      radial-gradient(60% 95% at 20% 55%, lab(98.26 0 0) 35%, transparent 100%),
      linear-gradient(90deg, #056040, #000); }
    aside { width: 100px; height: 40px; background:
      radial-gradient(oklab(0.7 0.1 0) 1px, transparent 1px) 0 0 / 8px 8px; }
  </style><main></main><aside></aside>`;
    const script = await compile();
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    });
    t.after(() => page.close());
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    await page.addScriptTag({ content: script });
    const { capture, quick } = await page.evaluate(async () => {
      const capture = await T.capture(
        document.body,
        new AbortController().signal,
        () => {},
        false,
        {
          depth: "quick",
          settle: false,
          visible: true,
        },
      );
      return { capture, quick: T.buildFigmaClipboardPayload(capture).html };
    });
    const main = flatten(capture.root).find((layer) => layer.name === "main");
    assert.deepEqual(main.gradient.radial, {
      cx: 0.2,
      cy: 0.55,
      rx: 0.6,
      ry: 0.95,
    });
    assert.deepEqual(
      main.gradient.stops.map((stop) => stop.position),
      [0.35, 1],
    );
    assert.ok(main.gradient.stops[0].color.r > 0.9);
    assert.equal(main.gradient.stops[1].color.a, 0);
    assert.deepEqual(main.gradientUnderlays[0].stops[1].color, {
      r: 0,
      g: 0,
      b: 0,
      a: 1,
    });
    assert.match(
      capture.warnings.join("\n"),
      /Multiple backgrounds or gradient omitted/,
    );

    const recorder = plugin();
    await recorder.send({
      type: "import",
      channel: "qa",
      requestId: "gradient-paints",
      raw: "TO-FIGMA/1 " + JSON.stringify(capture),
      mode: "smart",
      confirmed: true,
    });
    assert.equal(recorder.messages.at(-1).done, true);
    const native = recorder.nodes.find(
      (node) =>
        !node.removed &&
        node.fills?.some((paint) => paint.type === "GRADIENT_RADIAL"),
    );
    assert.ok(native);
    assert.equal(native.fills[0].type, "GRADIENT_LINEAR");
    assert.equal(native.fills[1].type, "GRADIENT_RADIAL");

    const quickNodes = decodeFigmaData(parseClipboardHtml(quick).fig).message
      .nodeChanges;
    const quickPaints = quickNodes.find((node) =>
      node.fillPaints?.some((paint) => paint.type === "GRADIENT_RADIAL"),
    ).fillPaints;
    assert.deepEqual(
      quickPaints.map((paint) => paint.type),
      ["GRADIENT_LINEAR", "GRADIENT_RADIAL"],
    );
    const [[sx, , tx], [, sy, ty]] = native.fills[1].gradientTransform;
    const transform = quickPaints[1].transform;
    assert.ok(Math.abs(transform.m02 - tx) < 0.000001);
    assert.ok(Math.abs(transform.m12 - ty) < 0.000001);
    assert.ok(Math.abs(sx * 0.2 + tx - 0.5) < 0.000001);
    assert.ok(Math.abs(sy * 0.55 + ty - 0.5) < 0.000001);
  },
);

import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { plugin } from "./contract.mjs";

const compile = async (source) => {
  const result = await build({
    stdin: { contents: source, resolveDir: process.cwd() },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  return import(
    "data:text/javascript;base64," +
      Buffer.from(result.outputFiles[0].text).toString("base64")
  );
};

const clear = { r: 0, g: 0, b: 0, a: 0 };

function capture(warnings = [], extra = {}) {
  return {
    version: 1,
    warnings,
    assets: [],
    meta: {
      captureId: "c1",
      sourceUrl: "https://example.test/",
      viewport: { width: 220, height: 44 },
      scope: "selection",
      status: "complete",
      captureCompleteness: { complete: true },
    },
    root: {
      kind: "frame",
      name: "Hero",
      box: { x: 0, y: 0, w: 220, h: 44 },
      padding: [10, 10, 10, 10],
      flow: "column",
      opacity: 1,
      paint: { r: 255, g: 255, b: 255, a: 1 },
      radii: [0, 0, 0, 0],
      stroke: { width: 0, color: clear },
      shadows: [],
      clip: false,
      floating: false,
      grow: false,
      children: [
        {
          kind: "text",
          name: "Heading",
          box: { x: 10, y: 10, w: 200, h: 24 },
          padding: [0, 0, 0, 0],
          flow: "free",
          opacity: 1,
          paint: clear,
          radii: [0, 0, 0, 0],
          stroke: { width: 0, color: clear },
          shadows: [],
          clip: false,
          floating: false,
          grow: false,
          text: {
            value: "Hello",
            family: "Inter",
            size: 20,
            weight: 700,
            color: { r: 0, g: 0, b: 0, a: 1 },
            line: 24,
            align: "left",
            metrics: { sizing: "fixed" },
            runs: [],
          },
          children: [],
        },
      ],
      ...extra,
    },
  };
}

test("capture approximation notes and font substitutions do not downgrade a clean import to visual warnings", async () => {
  const recorder = plugin();
  globalThis.figma = recorder.figma;
  const { render } = await compile('export { render } from "./plugin/render";');
  const result = await render(
    capture([
      "Captured 2 text layers out of 5 DOM text nodes in the captured state.",
      "div · ::before omitted",
      "img · Transform or filter approximated",
      "p · Mixed inline layout kept as measured fragments",
      "div · Scroll-pin spacer collapsed to its pinned section",
      "iframe · Embedded map captured visually in a native image fill",
      "iframe · Graphical surface partially captured; clipped or overlapping regions omitted",
      "Graphical surface captured by staging the independent live frame on screen",
      "Independent live frame 1440 × 900. Unsaved page state may differ.",
      "Scroll position did not settle. Captured available content.",
      "1 hidden (visibility: hidden)",
      "Hero · Auto Layout sizing on a child whose parent has no layout",
    ]),
    true,
    () => {},
  );
  assert.equal(result.report.layoutStatus, "validated");
  assert.deepEqual(result.report.visualWarnings, []);
  assert.ok(
    result.report.warnings.some((w) => /::before omitted/.test(w)),
    "advisory notes stay listed in the report",
  );
});

test("sub-2 px font-metric drift stays listed without downgrading the status, larger drift warns", async () => {
  const { render } = await compile('export { render } from "./plugin/render";');
  globalThis.figma = plugin().figma;
  const small = await render(
    capture(["code · 1.2 px after sizing. Inspect before reuse"]),
    true,
    () => {},
  );
  assert.equal(small.report.layoutStatus, "validated");
  assert.deepEqual(small.report.visualWarnings, []);
  assert.ok(
    small.report.warnings.some((w) => /1\.2 px after sizing/.test(w)),
    "the drift note stays listed in the report",
  );
  globalThis.figma = plugin().figma;
  const large = await render(
    capture(["code · 3.4 px after sizing. Inspect before reuse"]),
    true,
    () => {},
  );
  assert.equal(large.report.layoutStatus, "visual-warnings");
  assert.deepEqual(large.report.visualWarnings, [
    "code · 3.4 px after sizing. Inspect before reuse",
  ]);
});

test("clean visible text reflow stays advisory while movement, overflow and unbounded reflow still warn", async () => {
  const { render } = await compile('export { render } from "./plugin/render";');

  async function importVisible({ heightChange = 15, xChange = 0, scope = "visible", rootHeight = 120, followingText = false, labelOverhang = 0, nativeContraction = false } = {}) {
    const recorder = plugin();
    const createText = recorder.figma.createText;
    // Model the native size change only when the renderer asks Figma to auto size.
    recorder.figma.createText = () => {
      const node = createText();
      let mode;
      let y = 0;
      if (nativeContraction) Object.defineProperty(node, "y", {
        get: () => node.characters === "Following paragraph" && node.parent?.layoutMode === "VERTICAL"
          ? 60 + heightChange
          : y,
        set(value) { y = value; },
      });
      Object.defineProperty(node, "textAutoResize", {
        get: () => mode,
        set(value) {
          if (value === "HEIGHT" && mode !== "HEIGHT" && node.characters.startsWith("First line")) {
            node.height += heightChange;
            node.x += xChange;
          }
          mode = value;
        },
      });
      return node;
    };
    globalThis.figma = recorder.figma;
    const data = capture(["Visible viewport only"], {
      box: { x: 0, y: 0, w: 220, h: rootHeight },
      flow: nativeContraction ? "column" : "free",
      clip: true,
      heightPolicy: "fixed",
    });
    data.meta = { ...data.meta, viewport: { width: 220, height: rootHeight }, scope };
    const text = data.root.children[0];
    text.box = { x: 10, y: 10, w: 180, h: 30 };
    text.text = {
      ...text.text,
      value: "First line\nSecond line\n",
      size: 13,
      line: 15,
      metrics: { sizing: "wrap", whiteSpace: "pre-wrap" },
    };
    if (labelOverhang) {
      const bounds = text.box;
      text.box = { ...bounds, x: 0, y: 0 };
      data.root.children[0] = {
        ...data.root,
        name: "Inline label",
        flow: "column",
        clip: false,
        heightPolicy: "auto",
        padding: [0, 0, 0, 0],
        box: { ...bounds, h: bounds.h - labelOverhang },
        children: [text],
      };
    }
    if (followingText) data.root.children.push({
      ...text,
      name: "Following paragraph",
      box: { ...text.box, y: 60, h: 15 },
      text: { ...text.text, value: "Following paragraph" },
    });
    return render(data, true, () => {});
  }

  const clean = await importVisible();
  assert.equal(clean.report.layoutStatus, "validated");
  assert.deepEqual(clean.report.visualWarnings, []);
  assert.equal(clean.report.maxError, 15);
  assert.ok(clean.report.warnings.some((warning) => /15\.0 px after sizing\. Native text reflow/.test(warning)));
  const flowing = await importVisible({ followingText: true });
  assert.equal(flowing.report.layoutStatus, "validated");
  assert.ok(flowing.report.warnings.some((warning) => /^Following paragraph · 15\.0 px after sizing\. Native text reflow/.test(warning)));

  const contracted = await importVisible({ heightChange: -15, followingText: true, nativeContraction: true });
  assert.equal(contracted.report.layoutStatus, "validated");
  assert.ok(contracted.report.warnings.some((warning) => /^Following paragraph · 15\.0 px after sizing\. Native text reflow/.test(warning)));

  const label = await importVisible({ heightChange: 0, labelOverhang: 4.6 });
  assert.equal(label.report.layoutStatus, "validated");
  assert.ok(label.report.warnings.some((warning) => /^Inline label · 4\.6 px after sizing\. Native text reflow/.test(warning)));

  for (const options of [{ xChange: 8 }, { heightChange: 30 }, { scope: "selection" }]) {
    const result = await importVisible(options);
    assert.equal(result.report.layoutStatus, "visual-warnings");
    assert.ok(result.report.visualWarnings.some((warning) => /Inspect before reuse/.test(warning)));
  }
  const clipped = await importVisible({ rootHeight: 44 });
  assert.equal(clipped.report.layoutStatus, "structural-defects");
  assert.ok(clipped.report.integrity.unexpectedClipping > 0);
});

test("synthetic regression: repeated imports keep the previous frame clear", async () => {
  const { render } = await compile('export { render } from "./plugin/render";');
  globalThis.figma = plugin().figma;
  const first = (await render(capture(), true, () => {})).root;
  const x = first.x;
  const second = (await render(capture(), true, () => {})).root;
  assert.equal(first.x, x);
  assert.ok(second.x >= first.x + first.width + 72);
});

test("synthetic regression: fractional line rounding uses existing padding, extra lines stay visible", async () => {
  const { balanceLineRounding } = await compile('export { balanceLineRounding } from "./plugin/native-layout";');
  for (const [height, expected] of [[18, 4.1], [36, 5]]) {
    const source = {kind:"text", text:{line:17.1,value:"Item"},box:{h:17.1}};
    const cell = {kind:"frame",children:[source],box:{h:27.1}};
    const node = {type:"FRAME",height:height+10,paddingBottom:5,layoutSizingVertical:"HUG"};
    balanceLineRounding(new Map([
      [cell,{source:cell,node,stack:{axis:"column"}}],
      [source,{source,node:{type:"TEXT",height,characters:"Item",textAutoResize:"HEIGHT"}}]
    ]));
    assert.ok(Math.abs(node.paddingBottom-expected)<0.001);
  }
});

test("synthetic regression: reflow leaves fractional Hug cells native and respects wrapped words", async () => {
  const { repairReflow, balanceLineRounding, sizing } = await compile(
    'export { repairReflow, balanceLineRounding } from "./plugin/native-layout"; export { sizing } from "./shared/sizing";',
  );
  const source = {
    kind: "text", children: [], box: { x: 0, y: 5, w: 80, h: 34.14 },
    text: { line: 17.07, value: "连续文字没有空格", metrics: { sizing: "wrap" } },
  };
  assert.equal(sizing(source, null).x, "FIXED");
  const cell = { kind: "frame", children: [source], box: { h: 44.12 }, padding: [5, 0, 5, 0] };
  const node = {
    type: "FRAME", height: 45, paddingBottom: 5, layoutMode: "VERTICAL",
    layoutSizingVertical: "HUG", resize() { assert.fail("resize would reset Hug"); },
  };
  const mappings = new Map([
    [cell, { source: cell, node, stack: { axis: "column" } }],
    [source, { source, node: { type: "TEXT", y: 5, height: 35, characters: source.text.value, textAutoResize: "HEIGHT" } }],
  ]);
  repairReflow(mappings);
  balanceLineRounding(mappings);
  assert.ok(Math.abs(node.paddingBottom - 4.12) < 0.001);
});

test("missing capture content still marks the import with visual warnings", async () => {
  const recorder = plugin();
  globalThis.figma = recorder.figma;
  const { render } = await compile('export { render } from "./plugin/render";');
  const result = await render(
    capture([
      "img · Unreadable or unloaded image. Empty rectangle retained",
      "div · ::before omitted",
    ]),
    true,
    () => {},
  );
  assert.equal(result.report.layoutStatus, "visual-warnings");
  assert.deepEqual(result.report.visualWarnings, [
    "img · Unreadable or unloaded image. Empty rectangle retained",
  ]);
});

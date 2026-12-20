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

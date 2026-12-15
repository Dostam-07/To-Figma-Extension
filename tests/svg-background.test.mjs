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

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="12" viewBox="0 0 40 12"><rect width="40" height="12" fill="#6849ed"/></svg>';

const clear = { r: 0, g: 0, b: 0, a: 0 };

function capture(background) {
  return {
    version: 1,
    warnings: [],
    assets: [],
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
      background,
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
    },
  };
}

test("an SVG background imports as a vector child under the content", async () => {
  const recorder = plugin();
  globalThis.figma = recorder.figma;
  const { render } = await compile('export { render } from "./plugin/render";');
  const result = await render(capture({ svg, fit: "cover" }), true, () => {});
  const hero = recorder.nodes.find((n) => n.type === "FRAME" && n.name === "Hero");
  assert.ok(hero, "hero frame created");
  const vector = hero.children.find((c) => /Background vector$/.test(c.name));
  assert.ok(vector, "vector backdrop exists");
  assert.match(vector.svg, /<svg/);
  assert.equal(vector.layoutPositioning, "ABSOLUTE");
  assert.equal(hero.children[0], vector, "the backdrop sits underneath the content");
  assert.equal(hero.fills.some((f) => f.type === "IMAGE"), false);
  assert.ok(result.report.vectors >= 1, "vector counted in the report");
  assert.equal(
    result.report.warnings.some((w) => /SVG background/.test(w)),
    false,
  );
});

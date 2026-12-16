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
const white = { r: 255, g: 255, b: 255, a: 1 };
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220" viewBox="0 0 320 220"><path d="M10 10h90v70h-90z" fill="#b8c4d6"/><path d="M130 20h120v80h-120z" fill="#c9d8c2"/></svg>';

function frame(children) {
  return {
    kind: "frame",
    name: "Map page",
    box: { x: 0, y: 0, w: 320, h: 220 },
    padding: [0, 0, 0, 0],
    flow: "free",
    opacity: 1,
    paint: white,
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: clear },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    map: { provider: "generic", role: "container" },
    children,
  };
}

function mapSvg() {
  return {
    kind: "svg",
    name: "svg",
    box: { x: 0, y: 0, w: 320, h: 220 },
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
    svg,
    map: { provider: "generic", role: "vector" },
    children: [],
  };
}

test("map state interactions become Figma prototype reactions between variant frames", async () => {
  const recorder = plugin();
  const baseSvg = recorder.figma.createNodeFromSvg;
  recorder.figma.createNodeFromSvg = (markup) => {
    const node = baseSvg(markup);
    const paths = (markup.match(/<path/g) ?? []).length;
    for (let i = 0; i < paths; i++) {
      const child = recorder.figma.createRectangle();
      child.name = "path " + i;
      node.appendChild(child);
    }
    return node;
  };
  globalThis.figma = recorder.figma;
  const { render } = await compile('export { render } from "./plugin/render";');
  const variant = (label) => ({
    label,
    viewport: { width: 320, height: 220 },
    root: frame([mapSvg()]),
  });
  const capture = {
    version: 1,
    warnings: [],
    assets: [],
    root: frame([mapSvg()]),
    variants: [variant("Default"), variant("Region A"), variant("Region B")],
    interactions: [
      { variant: 1, layerPath: [0], svgPath: [0], trigger: "ON_HOVER", label: "Region A" },
      { variant: 2, layerPath: [0], svgPath: [1], trigger: "ON_HOVER", label: "Region B" },
    ],
  };
  const result = await render(capture, true, () => {});
  assert.deepEqual(result.report.interactions, { requested: 2, created: 2, failed: 0 });
  assert.match(result.summary, /Prototype · 2 map state reactions created/);

  const byName = (name) =>
    recorder.nodes.find((node) => node.type === "FRAME" && node.name === name);
  const fallback = byName("Default (320×220)");
  const regionA = byName("Region A (320×220)");
  const regionB = byName("Region B (320×220)");
  assert.ok(fallback && regionA && regionB, "all variant frames imported");
  const descendants = (node) => [
    node,
    ...(node.children ?? []).flatMap(descendants),
  ];
  const destination = (node) => node.reactions?.[0]?.actions?.[0]?.destinationId;
  const callTargets = descendants(fallback)
    .filter((node) => node.reactions?.length)
    .map(destination);
  assert.deepEqual(callTargets.sort(), [regionA.id, regionB.id].sort());
  assert.equal(destination(regionA), fallback.id);
  assert.equal(destination(regionB), fallback.id);
  const triggers = descendants(fallback)
    .flatMap((node) => node.reactions ?? [])
    .map((reaction) => reaction.trigger.type);
  assert.ok(triggers.length === 2 && triggers.every((trigger) => trigger === "ON_CLICK"));
});

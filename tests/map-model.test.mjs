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

test("map state is read only from attributes and permalinks that actually carry it", async () => {
  const { parseMapState } = await compile(
    'export { parseMapState } from "./extension/map-model";',
  );
  const osm = parseMapState(
    "https://www.openstreetmap.org/export/embed.html?bbox=-0.1357%2C51.4974%2C-0.1157%2C51.5066&layer=mapnik&marker=51.5%2C-0.125",
  );
  assert.deepEqual(osm, {
    bounds: [-0.1357, 51.4974, -0.1157, 51.5066],
    layer: "mapnik",
    marker: [51.5, -0.125],
  });
  assert.deepEqual(parseMapState("https://www.openstreetmap.org/#map=15/51.5074/-0.1278"), {
    zoom: 15,
    center: [51.5074, -0.1278],
  });
  assert.deepEqual(
    parseMapState("https://www.google.com/maps/place/London/@51.5074,-0.1278,12z?hl=en"),
    { center: [51.5074, -0.1278], zoom: 12 },
  );
  assert.deepEqual(parseMapState("https://example.test/#13/51.505/-0.09"), {
    zoom: 13,
    center: [51.505, -0.09],
  });
  // No defaults are invented when the URL carries no state.
  assert.equal(parseMapState("https://leafletjs.com/examples/quick-start/example.html"), undefined);
  assert.equal(parseMapState(""), undefined);
});

const clear = { r: 0, g: 0, b: 0, a: 0 };

function node(extra) {
  return {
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
    children: [],
    ...extra,
  };
}

test("the renderer reports native map overlays separately from the raster base", async () => {
  const recorder = plugin();
  globalThis.figma = recorder.figma;
  const { render } = await compile('export { render } from "./plugin/render";');
  const capture = {
    version: 1,
    warnings: [],
    assets: [],
    root: node({
      kind: "frame",
      name: "Map",
      box: { x: 0, y: 0, w: 400, h: 300 },
      map: { provider: "leaflet", role: "container", state: { zoom: 13, center: [51.505, -0.09] } },
      children: [
        node({
          kind: "image",
          name: "Map tiles",
          box: { x: 0, y: 0, w: 400, h: 300 },
          asset: null,
          fit: "cover",
          map: { provider: "leaflet", role: "tile" },
        }),
        node({
          kind: "svg",
          name: "Overlay",
          box: { x: 0, y: 0, w: 400, h: 300 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><path d="M0 0h10v10H0z" fill="#f00"/></svg>',
          map: { provider: "leaflet", role: "vector" },
        }),
        node({
          kind: "frame",
          name: "Popup",
          box: { x: 100, y: 100, w: 120, h: 30 },
          map: { provider: "leaflet", role: "popup" },
          children: [
            node({
              kind: "text",
              name: "Popup text",
              box: { x: 0, y: 0, w: 120, h: 16 },
              text: {
                value: "Hello",
                family: "Inter",
                size: 12,
                weight: 400,
                color: { r: 0, g: 0, b: 0, a: 1 },
                line: 16,
                align: "left",
                metrics: { sizing: "fixed" },
                runs: [],
              },
            }),
          ],
        }),
      ],
    }),
  };
  const result = await render(capture, true, () => {});
  assert.equal(result.report.maps.length, 1);
  const summary = result.report.maps[0];
  assert.equal(summary.provider, "leaflet");
  assert.deepEqual(summary.state, { zoom: 13, center: [51.505, -0.09] });
  assert.equal(summary.vectors, 1);
  assert.equal(summary.popups, 1);
  assert.equal(summary.tiles, 1);
  assert.match(
    result.summary,
    /Maps · leaflet: 0 markers, 0 controls, 1 popups, 1 vectors native; 1 raster base/,
  );
  assert.ok(result.report.maps[0].state.zoom === 13);
});

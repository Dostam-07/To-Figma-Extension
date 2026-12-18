import test from "node:test";
import assert from "node:assert/strict";
import { unpack } from "../shared/schema.ts";

const clear = { r: 0, g: 0, b: 0, a: 0 };

function layer(extra = {}) {
  return {
    kind: "frame",
    name: "Card",
    box: { x: 0, y: 0, w: 100, h: 40 },
    padding: [0, 0, 0, 0],
    flow: "column",
    opacity: 1,
    paint: { r: 1, g: 1, b: 1, a: 1 },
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

function payload(root) {
  return (
    "TO-FIGMA/1 " +
    JSON.stringify({ version: 1, root, warnings: [], assets: [] })
  );
}

test("a capture keeps negative CSS margins (the homepage of iana.org has them)", () => {
  // margin-inline: -4px is legal CSS and the extension records it verbatim.
  const data = unpack(payload(layer({ margin: [0, -4, 0, -4] })));
  assert.equal(data.root.margin.join(","), "0,-4,0,-4");
});

test("a background needs an asset or SVG markup", () => {
  assert.equal(
    unpack(payload(layer({ background: { svg: "<svg/>", fit: "cover" } })))
      .root.background.svg,
    "<svg/>",
  );
  assert.throws(
    () => unpack(payload(layer({ background: { fit: "cover" } }))),
    /Invalid or incomplete v1 capture/,
  );
});

test("observed interaction transitions can target the default variant", () => {
  const root = layer({ name: "Menu" });
  const base = { version: 1, root, warnings: [], assets: [] };
  const raw =
    "TO-FIGMA/1 " +
    JSON.stringify({
      ...base,
      variants: [
        { label: "Default", viewport: { width: 390, height: 844 }, root, kind: "viewport", baseVariant: 0 },
        {
          label: "Expanded · Menu",
          viewport: { width: 390, height: 844 },
          root,
          kind: "interaction",
          baseVariant: 0,
          state: "expanded",
          observed: true,
        },
      ],
      interactions: [
        {
          variant: 1,
          fromVariant: 0,
          layerPath: [0],
          trigger: "ON_CLICK",
          action: "NAVIGATE",
          state: "expanded",
          observed: true,
        },
        {
          variant: 0,
          fromVariant: 1,
          layerPath: [0],
          trigger: "ON_CLICK",
          action: "NAVIGATE",
          state: "default",
          observed: true,
        },
      ],
    });
  const data = unpack(raw);
  assert.equal(data.interactions[1].variant, 0);
  assert.equal(data.interactions[1].fromVariant, 1);
});

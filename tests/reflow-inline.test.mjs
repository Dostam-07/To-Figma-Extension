import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";

async function module(file, globals = {}) {
  const { outputFiles } = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "api",
    platform: "browser",
  });
  return runInNewContext(outputFiles[0].text + ";api", {
    structuredClone,
    TextEncoder,
    TextDecoder,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...globals,
  });
}

const fragment = (name, x, y, w, owner) => ({
  kind: "text",
  name,
  box: { x, y, w, h: 22 },
  text: { metrics: { sizing: "wrap", owner, segments: 1 } },
  children: [],
});

// Three captured lines: "alpha" / "beta gamma" / "delta".
const buildCase = () => {
  const alpha = fragment("alpha", 0, 0, 180, "p[1]");
  const beta = fragment("beta", 0, 22, 220, "p[2]");
  const gamma = fragment("gamma", 220, 22, 80, "p[3]");
  const delta = fragment("delta", 0, 44, 90, "p[4]");
  const paragraph = {
    kind: "frame",
    name: "Paragraph",
    box: { x: 0, y: 0, w: 300, h: 66 },
    padding: [0, 0, 0, 0],
    children: [alpha, beta, gamma, delta],
  };
  const paragraphNode = {
    type: "FRAME",
    layoutMode: "NONE",
    x: 0,
    y: 0,
    width: 300,
    height: 66,
    paddingTop: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    paddingRight: 0,
    resize(w, h) {
      this.width = w;
      this.height = h;
    },
  };
  const textNode = (source, height) => ({
    type: "TEXT",
    x: source.box.x,
    y: source.box.y,
    width: source.box.w,
    height,
    textAutoResize: "HEIGHT",
    resize(w, h) {
      this.width = w;
      this.height = h;
    },
  });
  return { alpha, beta, gamma, delta, paragraph, paragraphNode, textNode };
};

test("a wrapped inline fragment pushes later lines down instead of overlapping them", async () => {
  const { repairReflow } = await module("plugin/native-layout.ts");
  const { auditLayout } = await module("plugin/layout-audit.ts");
  const { alpha, beta, gamma, delta, paragraph, paragraphNode, textNode } = buildCase();
  // Under the substituted font the first two fragments each wrap to two lines.
  const nodes = [
    [alpha, textNode(alpha, 44)],
    [beta, textNode(beta, 44)],
    [gamma, textNode(gamma, 22)],
    [delta, textNode(delta, 22)],
  ];
  const map = new Map([[paragraph, { source: paragraph, node: paragraphNode, stack: null }]]);
  for (const [source, node] of nodes) map.set(source, { source, node, stack: null });

  repairReflow(map);

  assert.equal(nodes[0][1].y, 0);
  assert.equal(nodes[1][1].y, 44, "second line moves below the wrapped first line");
  assert.equal(nodes[2][1].y, 44, "same-line sibling stays on its line");
  assert.equal(nodes[3][1].y, 88, "third line moves by both previous line growths");
  assert.equal(paragraphNode.height, 110, "the paragraph frame grows to hold the lines");
  const after = auditLayout([map], new Set(), true);
  assert.equal(after.overlaps, 0, "line reflow must not leave text overlaps");
  assert.equal(after.overflow, 0, "reflowed lines stay inside the frame");
});

test("inline fragments with captured heights are left untouched", async () => {
  const { repairReflow } = await module("plugin/native-layout.ts");
  const { alpha, beta, gamma, delta, paragraph, paragraphNode, textNode } = buildCase();
  const map = new Map([[paragraph, { source: paragraph, node: paragraphNode, stack: null }]]);
  for (const source of [alpha, beta, gamma, delta])
    map.set(source, { source, node: textNode(source, 22), stack: null });

  assert.equal(repairReflow(map).size, 0);
  assert.equal(paragraphNode.height, 66);
  assert.equal(map.get(delta).node.y, 44);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";

async function compile() {
  const result = await build({
    stdin: {
      contents: 'export { capture } from "./extension/capture";',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "T",
    write: false,
  });
  return result.outputFiles[0].text;
}

async function serve(html) {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: "http://127.0.0.1:" + server.address().port };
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
  for (const child of node.children || [])
    absoluteBoxes(child, left, top, out);
  return out;
};

test("visible-area captures crop the layer tree to the viewport instead of embedding the full document height", { timeout: 60000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    html, body { margin: 0; padding: 0; }
    body { font: 16px sans-serif; background: #fff; }
    #top { height: 420px; padding-top: 96px; background: #eef2ff; }
    #gap { height: 1800px; background: #f8fafc; }
    #deep { height: 900px; padding: 600px 0 0 24px; background: #e0f2fe; }
    p { margin: 0; }
  </style>
  <div id="top"><p>Visible hero copy</p></div>
  <div id="gap"><div style="height:400px"></div></div>
  <div id="deep"><p>Deep below fold</p></div>`);
  t.after(() => server.server.close());
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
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
    return { visible, full };
  });

  assert.equal(result.visible.root.name, "Visible viewport");
  assert.equal(result.visible.root.box.w, 800);
  assert.equal(result.visible.root.box.h, 600);
  assert.equal(result.visible.root.clip, true);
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
    assert.ok(box.bottom <= 600.01, box.name + " extends past viewport height");
  }
  const visibleTexts = flatten(result.visible.root)
    .filter((layer) => layer.kind === "text")
    .map((layer) => layer.text.value);
  assert.ok(visibleTexts.includes("Visible hero copy"));
  assert.ok(!visibleTexts.includes("Deep below fold"));

  assert.ok(result.full.root.box.h > 3000, "full page still keeps the document height");
  const fullTexts = flatten(result.full.root)
    .filter((layer) => layer.kind === "text")
    .map((layer) => layer.text.value);
  assert.ok(fullTexts.includes("Deep below fold"));
});

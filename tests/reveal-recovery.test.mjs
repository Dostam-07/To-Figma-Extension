import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { PNG } from "pngjs";

function samplePng() {
  const png = new PNG({ width: 8, height: 8 });
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const i = (y * 8 + x) * 4;
      png.data[i] = x < 4 ? 20 : 220;
      png.data[i + 1] = y < 4 ? 40 : 200;
      png.data[i + 2] = 180;
      png.data[i + 3] = 255;
    }
  return PNG.sync.write(png);
}

async function compile(entries) {
  const result = await build({
    stdin: { contents: entries, resolveDir: process.cwd() },
    bundle: true,
    format: "iife",
    globalName: "T",
    write: false,
  });
  return result.outputFiles[0].text;
}

const flatten = (n, out = []) => {
  out.push(n);
  for (const c of n.children || []) flatten(c, out);
  return out;
};

test("full-page capture waits for delayed scroll reveals instead of freezing hidden sections", async (t) => {
  const server = createServer((_, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><style>
      body { margin: 0; font: 16px sans-serif; }
      .spacer { height: 1400px; }
      .aos { opacity: 0; transition: opacity 600ms ease 900ms; }
      .aos.aos-animate { opacity: 1; }
    </style>
    <div class="spacer">Top of page</div>
    <section class="aos" data-aos data-aos-delay="900">
      <h1>Delayed reveal heading</h1>
      <p>Delayed reveal paragraph</p>
    </section>
    <div style="height:1400px"></div>
    <section class="aos" data-aos>
      <h2>Second delayed section</h2>
    </section>
    <div style="height:400px"></div>
    <script>
      const io = new IntersectionObserver((entries) => {
        for (const e of entries) if (e.isIntersecting) e.target.classList.add("aos-animate");
      }, { rootMargin: "0px 0px -15% 0px" });
      document.querySelectorAll("[data-aos]").forEach((el) => io.observe(el));
    </script>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const script = await compile(
    'export { capture } from "./extension/capture";',
  );
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  await page.goto("http://127.0.0.1:" + server.address().port + "/", {
    waitUntil: "domcontentloaded",
  });
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(async () => {
    const capture = await T.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", maxScrollDurationMs: 20000 },
    );
    return { capture, scrollY: window.scrollY };
  });
  assert.equal(result.scrollY, 0, "scroll position must be restored");
  const layers = flatten(result.capture.root);
  const texts = layers
    .filter((l) => l.kind === "text")
    .map((l) => l.text.value);
  for (const wanted of [
    "Top of page",
    "Delayed reveal heading",
    "Delayed reveal paragraph",
    "Second delayed section",
  ])
    assert.ok(
      texts.includes(wanted),
      `missing revealed text: ${wanted} (have ${JSON.stringify(texts)})`,
    );
  const faded = layers.filter(
    (l) => l.kind === "text" && l.opacity < 0.99,
  );
  assert.deepEqual(faded, [], "revealed text must not keep a mid-fade opacity");
  const body = result.capture.root;
  const flat = body.children.flatMap((c) => flatten(c));
  const duplicates = flat.filter(
    (l) => l.kind === "text" && l.text.value === "Delayed reveal heading",
  );
  assert.equal(duplicates.length, 1, "each revealed text keeps one owner");
});

test("same-origin CSS backgrounds load even when served without an image Content-Type", async (t) => {
  const png = samplePng();
  const server = createServer((req, res) => {
    if (req.url.startsWith("/bg")) {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.end(png);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><style>
      body { margin: 0; }
      section { height: 320px; background-image: url(/bg.webp); background-size: cover; }
    </style><section><p>Background section</p></section>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const script = await compile(
    'export { capture } from "./extension/capture";',
  );
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  await page.goto("http://127.0.0.1:" + server.address().port + "/", {
    waitUntil: "load",
  });
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(async () => {
    const capture = await T.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick" },
    );
    return {
      hasAsset: (function walk(n) {
        return (
          (n.background && n.background.asset != null) ||
          n.children.some(walk)
        );
      })(capture.root),
      warnings: capture.warnings,
      assetCount: capture.assets.length,
    };
  });
  assert.equal(result.hasAsset, true, "background image must become a native layer fill");
  assert.ok(result.assetCount >= 1);
  assert.equal(
    result.warnings.some((w) => /Background unavailable/.test(w)),
    false,
    JSON.stringify(result.warnings),
  );
});

test("captureSurface restores the page scroll and accepts a moving overlay mask", async (t) => {
  const png = samplePng();
  const dataUrl = "data:image/png;base64," + png.toString("base64");
  const server = createServer((_, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><style>
      body { margin: 0; }
      .spacer { height: 1500px; }
      #surface { width: 240px; height: 120px; background: #eee; }
      #overlay {
        position: fixed; left: 10px; top: 20px; width: 200px; height: 80px;
        background: #000; transition: transform 120ms linear;
      }
      #overlay.away { transform: translateX(600px); }
    </style>
    <div class="spacer"></div>
    <div id="overlay"></div>
    <div id="surface"></div>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const script = await compile(
    'export { captureSurface } from "./extension/surface";',
  );
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } });
  await page.goto("http://127.0.0.1:" + server.address().port + "/", {
    waitUntil: "load",
  });
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(async (dataUrl) => {
    const surface = document.getElementById("surface");
    let calls = 0;
    const read = async (plan) => {
      calls++;
      // Overlay moves while the compositor read is in flight: the mask set
      // computed before the read differs from the one computed after it.
      document.getElementById("overlay").classList.add("away");
      await new Promise((r) => setTimeout(r, 250));
      return dataUrl;
    };
    const image = await T.captureSurface(
      surface,
      read,
      new AbortController().signal,
      4096,
      true,
    );
    return { scrollY: window.scrollY, image: image && { w: image.box.w, h: image.box.h, partial: image.partial }, calls };
  }, dataUrl);
  assert.equal(result.scrollY, 0, "revealing the surface must not leave the page scrolled");
  assert.ok(result.image, "a moving overlay mask must not discard the capture");
  assert.equal(result.image.w, 240);
  assert.equal(result.image.h, 120);
  assert.equal(result.calls, 1);
});

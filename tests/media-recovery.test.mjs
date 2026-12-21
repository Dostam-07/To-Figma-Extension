import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { PNG } from "pngjs";
import { openPicker } from "./viewport-host.mjs";

function samplePng(size = 16, a = 255) {
  const png = new PNG({ width: size, height: size });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 30;
    png.data[i + 1] = 120;
    png.data[i + 2] = 200;
    png.data[i + 3] = a;
  }
  return PNG.sync.write(png);
}

async function serve(html, routes = {}) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (routes[path]) return routes[path](req, res);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: "http://127.0.0.1:" + server.address().port };
}

async function compile() {
  const result = await build({
    stdin: {
      contents: 'export { captureSelection } from "./extension/capture";',
      resolveDir: process.cwd(),
    },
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

test("video elements capture a poster frame as a native image fill instead of being omitted", async (t) => {
  const png = samplePng(16);
  const data = "data:image/png;base64," + png.toString("base64");
  const server = await serve(
    `<body style="margin:0"><video style="display:block;width:200px;height:120px" poster="${data}" muted></video></body>`,
  );
  t.after(() => server.server.close());
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await T.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      { full: false, scroll: false },
    );
  });
  const layers = flatten(capture.root);
  const video = layers.find((l) => l.kind === "frame" && l.name === "Video");
  assert.ok(video, "video frame must be present");
  const frame = video.children.find(
    (l) => l.kind === "image" && l.name === "Video frame",
  );
  assert.ok(frame, "video poster must become an image child");
  assert.ok(Number.isInteger(frame.asset) && frame.asset >= 0);
  const decoded = PNG.sync.read(Buffer.from(capture.assets[frame.asset], "base64"));
  assert.equal(decoded.width, 16);
  assert.equal(decoded.height, 16);
  assert.match(
    capture.warnings.join("\n"),
    /Video frame captured as a native image fill/,
  );
  assert.doesNotMatch(
    capture.warnings.join("\n"),
    /Embedded media host omitted/,
  );
});

test("inaccessible cross-origin iframes are captured through the browser surface instead of omitted", async (t) => {
  const frame = await serve(
    '<body style="margin:0;background:#123456">Embedded frame</body>',
  );
  t.after(() => frame.server.close());
  const parent = await serve(
    `<body style="margin:0"><iframe src="${frame.url}/embed" width="240" height="120" style="border:0;display:block"></iframe></body>`,
  );
  t.after(() => parent.server.close());
  const pngB64 = samplePng(8).toString("base64");
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.goto(parent.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async (png) => {
    return await T.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      {
        full: false,
        scroll: false,
        readSurface: async () => png,
      },
    );
  }, pngB64);
  const layers = flatten(capture.root);
  const embed = layers.find(
    (l) => l.kind === "frame" && l.name === "Embedded frame",
  );
  assert.ok(embed, "embedded frame layer must be present");
  const surface = embed.children.find(
    (l) => l.kind === "image" && l.name === "Embedded frame surface",
  );
  assert.ok(surface, "iframe pixels must be attached as a native image fill");
  assert.ok(Number.isInteger(surface.asset) && surface.asset >= 0);
  const warnings = capture.warnings.join("\n");
  assert.match(
    warnings,
    /Inaccessible iframe captured visually in a native image fill/,
  );
  assert.doesNotMatch(warnings, /Inaccessible iframe contents omitted/);
});

test("pending cross-origin iframes wait for navigation instead of walking an empty about:blank document", async (t) => {
  const frame = await serve("", {
    "/embed": (_, res) => {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(
          '<body style="margin:0;background:#123456">Embedded frame</body>',
        );
      }, 400);
    },
  });
  t.after(() => frame.server.close());
  const parent = await serve(
    `<body style="margin:0"><iframe src="${frame.url}/embed" width="240" height="120" style="border:0;display:block"></iframe></body>`,
  );
  t.after(() => parent.server.close());
  const pngB64 = samplePng(8).toString("base64");
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.goto(parent.url + "/", { waitUntil: "domcontentloaded" });
  const pending = await page.evaluate(() => {
    const f = document.querySelector("iframe");
    try {
      return !!f.contentDocument && f.contentDocument.URL === "about:blank";
    } catch {
      return false;
    }
  });
  assert.ok(pending, "fixture must capture before the iframe navigation commits");
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async (png) => {
    return await T.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      false,
      {
        full: false,
        scroll: false,
        readSurface: async () => png,
      },
    );
  }, pngB64);
  const layers = flatten(capture.root);
  const embed = layers.find(
    (l) => l.kind === "frame" && l.name === "Embedded frame",
  );
  assert.ok(embed, "pending cross-origin iframe must be an Embedded frame");
  assert.ok(
    !layers.some((l) => l.kind === "frame" && l.name === "iframe"),
    "pending iframe must not be captured as an empty accessible frame",
  );
  const surface = embed.children.find(
    (l) => l.kind === "image" && l.name === "Embedded frame surface",
  );
  assert.ok(surface, "iframe pixels must be attached as a native image fill");
  assert.ok(Number.isInteger(surface.asset) && surface.asset >= 0);
  const warnings = capture.warnings.join("\n");
  assert.match(
    warnings,
    /Inaccessible iframe captured visually in a native image fill/,
  );
  assert.doesNotMatch(warnings, /Inaccessible iframe contents omitted/);
});

test("public image retry accepts octet-stream CDN responses and falls back to surfaces for tainted images", async (t) => {
  const png = samplePng(24);
  const parent = await serve(
    `<body style="margin:0">
      <img id="cors" src="https://assets.example.test/cors-octet.png" width="120" height="80">
      <img id="tainted" src="https://assets.example.test/no-cors.png?token=1" width="120" height="80">
    </body>`,
  );
  t.after(() => parent.server.close());
  const pngB64 = samplePng(8).toString("base64");
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 500, height: 400 } });
  const fetches = [];
  await page.route("https://assets.example.test/**", async (route) => {
    const url = route.request().url();
    fetches.push({ url, type: route.request().resourceType() });
    await route.fulfill({
      body: png,
      contentType: "application/octet-stream",
      headers: url.endsWith("cors-octet.png")
        ? { "access-control-allow-origin": "*" }
        : {},
    });
  });
  await page.goto(parent.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async (surfacePng) => {
    const images = Array.from(document.querySelectorAll("img"));
    await Promise.all(images.map((img) => img.decode()));
    return await T.captureSelection(
      [document.body],
      new AbortController().signal,
      () => {},
      true,
      {
        full: false,
        scroll: false,
        readSurface: async () => surfacePng,
      },
    );
  }, pngB64);
  const layers = flatten(capture.root).filter((l) => l.kind === "image");
  assert.equal(layers.length, 2, "both images must be captured");
  for (const layer of layers)
    assert.ok(
      Number.isInteger(layer.asset) && layer.asset >= 0,
      "every image needs a captured asset",
    );
  assert.ok(
    fetches.some(
      (f) =>
        f.url === "https://assets.example.test/cors-octet.png" &&
        f.type === "fetch",
    ),
    "public CORS fetch must accept application/octet-stream",
  );
  assert.ok(
    !fetches.some((f) => f.type === "fetch" && f.url.includes("no-cors.png")),
    "query-string image URLs must not be fetched by the public retry",
  );
  const warnings = capture.warnings.join("\n");
  assert.match(
    warnings,
    /Image captured visually from the browser compositor/,
  );
  assert.doesNotMatch(warnings, /Unreadable or unloaded image/);
});

test("real extension copy captures a tainted image, a cross-origin iframe and a video through the surface pipeline", { timeout: 90000 }, async (t) => {
  const patterned = (w, h, base) => {
    const png = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const band = ((x >> 4) + (y >> 4)) % 2;
        png.data[i] = Math.min(255, base[0] + (band ? 40 : 0));
        png.data[i + 1] = Math.min(255, base[1] + (band ? 50 : 0));
        png.data[i + 2] = Math.min(255, base[2] + (band ? 70 : 0));
        png.data[i + 3] = 255;
      }
    return PNG.sync.write(png);
  };
  const photo = patterned(300, 200, [200, 40, 60]);
  const poster = patterned(64, 36, [30, 160, 70]);
  const media = await serve("", {
    "/image.png": (_, res) => {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(photo);
    },
    "/frame": (_, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        '<body style="margin:0;background:#0d4f8b;color:#fff;font:24px sans-serif;display:flex;align-items:center;justify-content:center;height:240px">Embedded widget frame</body>',
      );
    },
  });
  t.after(() => media.server.close());
  const page = await serve(
    `<!doctype html><body style="margin:0;font:16px sans-serif">
      <h1>Media recovery fixture</h1>
      <img src="${media.url}/image.png" width="300" height="200" alt="Cross-origin photo">
      <iframe src="${media.url}/frame" width="400" height="240" title="Embedded widget" style="border:0"></iframe>
      <video width="320" height="180" poster="data:image/png;base64,${poster.toString("base64")}" muted></video>
    </body>`,
  );
  t.after(() => page.server.close());
  const host = await openPicker("chromium", page.url + "/", {
    viewport: { width: 1100, height: 900 },
    domReady: true,
  });
  t.after(() => host.ctx.close());
  await host.ui("select", { on: ["current"], scope: "full" });
  await host.setRoute("plugin");
  const info = await host.captureViaUi({ route: "keep" });
  assert.match(info.status, /Copied/);
  const raw = await host.paste();
  assert.ok(raw.startsWith("TO-FIGMA/1 "));
  const data = JSON.parse(raw.slice(11));
  const layers = flatten(data.root);
  const byName = (name, kind) =>
    layers.find((l) => l.name === name && (!kind || l.kind === kind));
  const img = byName("img", "image");
  assert.ok(img && Number.isInteger(img.asset), "tainted cross-origin img needs an asset");
  const photoPixels = PNG.sync.read(
    Buffer.from(data.assets[img.asset], "base64"),
  );
  assert.ok(photoPixels.width >= 250 && photoPixels.height >= 150);
  const corner = Array.from(photoPixels.data.slice(0, 4));
  assert.ok(
    corner[0] > 150 && corner[1] < 140 && corner[2] < 170 && corner[3] === 255,
    "compositor pixels come from the rendered photo: " + corner,
  );
  const embed = byName("Embedded frame", "frame");
  assert.ok(embed, "cross-origin iframe must be a frame layer");
  const embedSurface = embed.children.find(
    (l) => l.kind === "image" && l.name === "Embedded frame surface",
  );
  assert.ok(
    embedSurface && Number.isInteger(embedSurface.asset),
    "cross-origin iframe must carry its surface image",
  );
  const video = byName("Video", "frame");
  assert.ok(video, "video must be a frame layer");
  const videoImage = video.children.find(
    (l) =>
      l.kind === "image" &&
      (l.name === "Video surface" || l.name === "Video frame"),
  );
  assert.ok(
    videoImage && Number.isInteger(videoImage.asset),
    "video must carry its rendered frame",
  );
  const warnings = data.warnings.join("\n");
  assert.doesNotMatch(warnings, /Embedded media host omitted/);
  assert.doesNotMatch(warnings, /Inaccessible iframe contents omitted/);
  assert.doesNotMatch(warnings, /Unreadable or unloaded image/);
});

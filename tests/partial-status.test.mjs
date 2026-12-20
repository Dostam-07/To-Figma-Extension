import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { PNG } from "pngjs";

function gradientPng() {
  const png = new PNG({ width: 32, height: 32 });
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      png.data[i] = x < 16 ? 6 : 8;
      png.data[i + 1] = x < 16 ? 74 : 96;
      png.data[i + 2] = x < 16 ? 222 : 48;
      png.data[i + 3] = 255;
    }
  return PNG.sync.write(png);
}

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

const flatten = (n, out = []) => {
  out.push(n);
  for (const c of n.children || []) flatten(c, out);
  return out;
};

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

test("decorative transform marquees do not keep scroll settling while opacity reveals are awaited", { timeout: 90000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px sans-serif; }
    .marquee { width: 220px; height: 40px; background: #e8eef8; animation: slide 8s linear 1; }
    @keyframes slide { to { transform: translateX(140px); } }
    .spacer { height: 1400px; }
    .aos { opacity: 0; transition: opacity 350ms ease 150ms; }
    .aos.aos-animate { opacity: 1; }
  </style>
  <div class="marquee">Moving banner</div>
  <div class="spacer">Top of page</div>
  <section class="aos" data-aos data-aos-delay="150"><h1>Revealed after scroll</h1></section>
  <div style="height:400px"></div>
  <script>
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) e.target.classList.add("aos-animate");
    }, { rootMargin: "0px 0px -15% 0px" });
    document.querySelectorAll("[data-aos]").forEach((el) => io.observe(el));
  </script>`);
  t.after(() => server.server.close());
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const started = Date.now();
  const result = await page.evaluate(async () => {
    const capture = await T.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", maxScrollDurationMs: 15000 },
    );
    return {
      capture,
      scrollY: window.scrollY,
    };
  });
  const elapsed = Date.now() - started;
  assert.equal(result.scrollY, 0, "scroll position must be restored");
  assert.equal(result.capture.meta.status, "complete");
  assert.equal(result.capture.meta.textIntegrity.settledTimedOut, false);
  const warnings = result.capture.warnings.join("\n");
  assert.doesNotMatch(warnings, /Scroll position did not settle/);
  const texts = flatten(result.capture.root)
    .filter((l) => l.kind === "text")
    .map((l) => l.text.value);
  assert.ok(texts.includes("Revealed after scroll"), "opacity reveal must still be awaited");
  assert.ok(elapsed < 12000, `capture should not burn the settle cap on marquee transforms (${elapsed} ms)`);
});

test("lazy or still-loading same-origin images are fetched instead of kept as empty rectangles", { timeout: 60000 }, async (t) => {
  const png = gradientPng();
  const server = await serve(
    `<!doctype html><style>body{margin:0}img{display:block;width:120px;height:80px}</style>
     <img id="late" src="/late.png" width="120" height="80"><p>After image</p>`,
    {
      "/late.png": (_, res) => {
        setTimeout(() => {
          res.writeHead(200, { "content-type": "image/png" });
          res.end(png);
        }, 350);
      },
    },
  );
  t.after(() => server.server.close());
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  await page.goto(server.url + "/", { waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await T.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", maxScrollDurationMs: 10000 },
    );
  });
  const image = flatten(capture.root).find((l) => l.kind === "image");
  assert.ok(image, "image layer must exist");
  assert.ok(Number.isInteger(image.asset) && image.asset >= 0, "lazy image bytes must be captured");
  const bytes = PNG.sync.read(Buffer.from(capture.assets[image.asset], "base64"));
  assert.equal(bytes.width, 32);
  assert.deepEqual(Array.from(bytes.data.slice(0, 3)), [6, 74, 222]);
  const warnings = capture.warnings.join("\n");
  assert.doesNotMatch(warnings, /Unreadable or unloaded image/);
  assert.notEqual(capture.meta.status, "partial");
});

test("a re-snapshotted reveal section keeps its captured map surface when the second compositor read misses", { timeout: 90000 }, async (t) => {
  const inner = await serve(
    '<body style="margin:0;height:100vh;background:linear-gradient(90deg,#064ade 50%,#086030 50%)"></body>',
  );
  t.after(() => inner.server.close());
  const outer = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px sans-serif; }
    .spacer { height: 1400px; }
    .aos { opacity: 0; transition: opacity 500ms ease 400ms; }
    .aos.aos-animate { opacity: 1; }
    iframe { border: 0; display: block; }
  </style>
  <div class="spacer">Top of page</div>
  <section class="aos" data-aos data-aos-delay="400">
    <iframe title="Map surface delayed input" src="${inner.url}/world-map" width="240" height="120"></iframe>
    <p>Map section text</p>
  </section>
  <div style="height:400px"></div>
  <script>
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) e.target.classList.add("aos-animate");
    }, { rootMargin: "0px 0px -15% 0px" });
    document.querySelectorAll("[data-aos]").forEach((el) => io.observe(el));
  </script>`);
  t.after(() => outer.server.close());
  const pngB64 = gradientPng().toString("base64");
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  await page.goto(outer.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(async (png) => {
    let calls = 0;
    const capture = await T.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      {
        depth: "quick",
        maxScrollDurationMs: 20000,
        readSurface: async () => {
          calls++;
          return calls === 1 ? png : undefined;
        },
      },
    );
    return { capture, calls };
  }, pngB64);
  const map = flatten(result.capture.root).find(
    (l) => l.kind === "frame" && /^Map$/.test(l.name || ""),
  );
  assert.ok(map, "map frame must survive the re-snapshot");
  const surface = map.children.find(
    (l) => l.kind === "image" && /map surface/i.test(l.name || ""),
  );
  assert.ok(
    surface && Number.isInteger(surface.asset) && surface.asset >= 0,
    "the first successful map surface must be reused instead of lost",
  );
  const warnings = result.capture.warnings.join("\n");
  assert.doesNotMatch(warnings, /Inaccessible iframe contents omitted/);
  assert.doesNotMatch(warnings, /Graphical surface capture failed/);
  assert.equal(result.capture.meta.status, "complete");
  assert.ok(
    flatten(result.capture.root).some(
      (l) => l.kind === "text" && l.text.value === "Map section text",
    ),
  );
});

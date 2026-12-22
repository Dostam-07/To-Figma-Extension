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

test("synthetic regression: a reveal re-snapshot retains clipped map pixels when its compositor retry misses", { timeout: 90000 }, async (t) => {
  const inner = await serve(
    '<body style="margin:0;height:100vh;background:linear-gradient(90deg,#064ade 50%,#086030 50%)"></body>',
  );
  t.after(() => inner.server.close());
  const outer = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px sans-serif; }
    .spacer { height: 1400px; }
    .map-clip { width: 200px; overflow: hidden; }
    iframe { border: 0; display: block; }
  </style>
  <div class="spacer">Top of page</div>
  <section>
    <div class="map-clip"><iframe title="Map surface delayed input" src="${inner.url}/world-map" width="240" height="120"></iframe></div>
    <p data-reveal style="opacity:.5">Map section text</p>
  </section>
  <div style="height:400px"></div>`);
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
          if (calls === 1) {
            setTimeout(() => { document.querySelector("[data-reveal]").style.opacity = "1"; }, 0);
          }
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
  const warnings = result.capture.warnings.join("\n");
  assert.ok(
    surface && Number.isInteger(surface.asset) && surface.asset >= 0,
    `Expected usable map pixels after ${result.calls} reads. ${warnings}`,
  );
  assert.ok(result.calls >= 2, "the partial sample must be tried again");
  assert.match(warnings, /Graphical surface partially captured/);
  assert.doesNotMatch(warnings, /Inaccessible iframe contents omitted/);
  assert.doesNotMatch(warnings, /Graphical surface capture failed/);
  assert.equal(result.capture.meta.status, "complete");
  assert.equal(
    flatten(result.capture.root).filter(
      (l) => l.kind === "text" && l.text.value === "Map section text",
    ).length,
    1,
  );
});

test("synthetic regression: a transient blank iframe recovers while a second missing iframe stays reported", async t => {
  const inner = await serve("<p>Embedded content</p>");
  t.after(()=>inner.server.close());
  const outer = await serve(`<body style="margin:0"><iframe src="${inner.url}/world-map"></iframe><iframe src="${inner.url}/missing"></iframe></body>`);
  t.after(()=>outer.server.close());
  const browser = await chromium.launch({channel:"chromium"});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.goto(outer.url);
  await page.addScriptTag({content:await compile()});
  const data=await page.evaluate(async png=>{
    let calls=0;
    return T.capture(document.body,new AbortController().signal,()=>{},false,{
      depth:"quick",settle:false,readSurface:async()=>++calls===2?png:undefined,
    });
  },gradientPng().toString("base64"));
  assert.equal(data.meta.truncation.inaccessibleFrames,1);
  assert.equal(data.meta.status,"truncated");
  assert.equal(flatten(data.root).filter(n=>n.kind==="image").length,1);
  assert.equal(data.warnings.filter(w=>w.includes("contents omitted")).length,1);
});

test("a zero-height body with a scrolling HTML element still captures its absolute app shell", { timeout: 60000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    html, body { margin: 0; padding: 0; height: 0; overflow-y: scroll; }
    .app { position: absolute; left: 0; top: 0; width: 100%; height: 1700px; background: #101820; color: #fff; font: 20px sans-serif; }
  </style>
  <div class="app"><h1>Zero height body shell</h1><p>Absolute app paragraph</p></div>`);
  t.after(() => server.server.close());
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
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
  assert.ok(capture.root.box.h >= 1650, `root height should cover the app shell, got ${capture.root.box.h}`);
  const texts = flatten(capture.root)
    .filter((l) => l.kind === "text")
    .map((l) => l.text.value);
  assert.ok(texts.includes("Zero height body shell"));
  assert.ok(texts.includes("Absolute app paragraph"));
});

test("Quick Copy tolerates Trusted Types documents that reject DOMParser string sinks", { timeout: 60000 }, async (t) => {
  const result = await build({
    stdin: {
      contents:
        'export { captureSelection } from "./extension/capture"; export { prepareDirectFigmaPaste } from "./extension/figma-clipboard";',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "T",
    write: false,
  });
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 500, height: 400 } });
  await page.setContent(
    `<body style="margin:0"><div style="padding:16px"><svg width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" fill="#6849ed"/></svg><p style="font:16px sans-serif">Trusted Types input</p></div></body>`,
  );
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const out = await page.evaluate(async () => {
    window.DOMParser = class {
      parseFromString() {
        throw new TypeError("This document requires 'TrustedHTML' assignment.");
      }
    };
    const signal = new AbortController().signal;
    const capture = await window.T.captureSelection(
      [document.body],
      signal,
      () => {},
      false,
      { full: false, scroll: false },
    );
    const paste = await window.T.prepareDirectFigmaPaste(capture, signal, {
      budget: 24 * 1024 * 1024,
      fontMode: "arial",
    });
    return {
      ok: paste.ok,
      message: paste.message,
      html: paste.result?.html || "",
      warning: capture.warnings.join("\n"),
    };
  });
  assert.equal(out.ok, true, out.message);
  assert.ok(out.html.includes("data-buffer="), "Quick Copy must still produce a Figma HTML payload");
});

test("JPEG photos are stored as JPEG assets and pass capture schema validation", { timeout: 60000 }, async (t) => {
  const result = await build({
    stdin: {
      contents:
        'export { captureSelection } from "./extension/capture"; export { prepareDirectFigmaPaste } from "./extension/figma-clipboard"; export { unpack } from "./shared/schema";',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "T",
    write: false,
  });
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 500, height: 400 } });
  await page.setContent(
    `<body style="margin:0"><img id="photo" width="80" height="60" style="display:block"><p style="font:16px sans-serif">JPEG photo text</p></body>`,
  );
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 80;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#c8283c";
    ctx.fillRect(0, 0, 40, 60);
    ctx.fillStyle = "#2880c8";
    ctx.fillRect(40, 0, 40, 60);
    const img = document.getElementById("photo");
    img.src = canvas.toDataURL("image/jpeg", 0.9);
    await img.decode();
  });
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const out = await page.evaluate(async () => {
    const signal = new AbortController().signal;
    const capture = await window.T.captureSelection(
      [document.body],
      signal,
      () => {},
      false,
      { full: false, scroll: false },
    );
    const image = (function flat(n, acc = []) {
      acc.push(n);
      for (const c of n.children || []) flat(c, acc);
      return acc;
    })(capture.root).find((l) => l.kind === "image");
    let unpackError = "";
    try {
      window.T.unpack("TO-FIGMA/1 " + JSON.stringify(capture));
    } catch (error) {
      unpackError = String(error);
    }
    const paste = await window.T.prepareDirectFigmaPaste(capture, signal, {
      budget: 24 * 1024 * 1024,
      fontMode: "arial",
    });
    return {
      asset: capture.assets[image.asset] || "",
      unpackError,
      ok: paste.ok,
      html: paste.result?.html || "",
    };
  });
  assert.ok(out.asset.startsWith("/9j/"), "JPEG source must stay a JPEG asset");
  assert.equal(out.unpackError, "");
  assert.equal(out.ok, true);
  assert.ok(out.html.includes("data-buffer="));
});

test("a page taller than the traversal cap clamps the frame height to the captured range", { timeout: 60000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px sans-serif; }
    section { height: 2000px; padding: 20px; }
    section:nth-child(2n) { background: #eef3fb; }
  </style>
  <main><div class="wrap">
  <section>Section one</section><section>Section two</section><section>Section three</section>
  <section>Section four</section><section>Section five</section><section>Section six</section>
  <section>Section seven</section><section>Section eight</section>
  <section>Section nine</section><section>Section ten</section>
  </div></main>`);
  t.after(() => server.server.close());
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const capture = await page.evaluate(async () => {
    return await T.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      { depth: "quick", maxScrollExtent: 4000, maxScrollDurationMs: 15000 },
    );
  });
  assert.ok(
    capture.root.box.h <= 4500,
    `frame height must stay near the traversal cap instead of the 20,400 px document, got ${capture.root.box.h}`,
  );
  assert.notEqual(capture.meta.status, "complete");
  assert.match(
    capture.warnings.join("\n"),
    /Document traversal limited to 4000 px/,
  );
  const texts = flatten(capture.root)
    .filter((l) => l.kind === "text")
    .map((l) => l.text.value);
  assert.ok(texts.includes("Section one"));
  assert.ok(!texts.includes("Section nine"), "capture must stop at the traversal cap");
});

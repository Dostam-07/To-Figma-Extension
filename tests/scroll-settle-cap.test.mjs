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

test("delayed scroll-reveal entrances finish within the per-step settle cap", { timeout: 60000 }, async (t) => {
  const server = await serve(`<!doctype html><style>
    body { margin: 0; font: 16px sans-serif; }
    .spacer { height: 1600px; }
    .reveal { opacity: 0; transition: opacity 1s ease 2.2s; }
    .reveal.aos-animate { opacity: 1; }
  </style>
  <div class="spacer">Top of page</div>
  <section class="reveal" data-aos><h1>Delayed reveal heading</h1><p>Revealed copy</p></section>
  <div style="height:900px"></div>
  <script>
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) entry.target.classList.add("aos-animate");
    });
    document.querySelectorAll("[data-aos]").forEach((el) => io.observe(el));
  </script>`);
  t.after(() => server.server.close());
  const script = await compile();
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.goto(server.url + "/", { waitUntil: "load" });
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(async () => {
    const capture = await T.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      { depth: "deep", maxScrollDurationMs: 20000 },
    );
    return capture;
  });
  const warnings = result.warnings.join("\n");
  assert.doesNotMatch(warnings, /Scroll position did not settle/);
  assert.equal(result.meta.status, "complete");
  assert.equal(result.meta.textIntegrity.settledTimedOut, false);
  const texts = [];
  const walk = (node) => {
    if (node.kind === "text") texts.push(node.text.value);
    for (const child of node.children || []) walk(child);
  };
  walk(result.root);
  assert.ok(texts.includes("Delayed reveal heading"));
  assert.ok(texts.includes("Revealed copy"));
});

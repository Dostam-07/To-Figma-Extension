import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { PNG } from "pngjs";
import { openPicker } from "./viewport-host.mjs";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";

async function serve(html) {
  const server = createServer((_, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(html);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: "http://127.0.0.1:" + server.address().port };
}

test(
  "explicit capture embeds compositor pixels and keeps unrelated layers outside the crop",
  { timeout: 90000 },
  async (t) => {
    // Synthetic graphics and an opaque frame exercise the boundary. No geographic data.
    const frame = await serve(
      '<body style="margin:0;background:linear-gradient(90deg,#064ade 50%,#086030 50%)"></body>',
    );
    t.after(() => frame.server.close());
    const source = await serve(`
    <style>
      body { margin:20px; }
      iframe,canvas { display:block; border:0; }
      section { position:relative; width:240px; }
      [data-private] { position:absolute; left:66px; top:28px; width:36px; height:28px; background:#ff15aa; pointer-events:none; }
      .scroll { width:280px; height:180px; overflow:auto; }
      .gap { height:1000px; }
    </style>
    <h1>Graphical surface regression input</h1>
    <canvas id="paint" aria-label="Direct bitmap" width="80" height="40"></canvas>
    <canvas id="gl" aria-label="Composited bitmap" width="160" height="80"></canvas>
    <canvas aria-label="Blank bitmap" width="40" height="40"></canvas>
    <div class="scroll"><div class="gap"></div><section>
      <iframe title="Map surface regression input" width="240" height="120" src="${frame.url}"></iframe>
      <div data-private>Private</div>
    </section></div>
    <script>
      const c = document.querySelector("#paint").getContext("2d");
      c.fillStyle = "#008445"; c.fillRect(0,0,40,40);
      c.fillStyle = "#d52c3d"; c.fillRect(40,0,40,40);
      const gl = document.querySelector("#gl").getContext("webgl", {preserveDrawingBuffer:false});
      if (gl) requestAnimationFrame(() => {
        gl.clearColor(0.85,0.82,0,1); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.SCISSOR_TEST); gl.scissor(80,0,80,80);
        gl.clearColor(0.6,0.1,0.8,1); gl.clear(gl.COLOR_BUFFER_BIT);
      });
    </script>
  `);
    t.after(() => source.server.close());
    const host = await openPicker("chromium", source.url);
    t.after(() => host.ctx.close());
    await host.ui("select", { on: ["current"], scope: "full" });
    const result = await host.captureViaUi();
    assert.match(result.status, /Copied/);
    const raw = await host.paste();
    assert.ok(raw.startsWith("TO-FIGMA/1 "));
    const data = JSON.parse(raw.slice(11));
    const design = data.variants?.[0] ?? data;
    const flatten = (n) => [n, ...n.children.flatMap(flatten)];
    const layers = flatten(design.root);
    const surface = (name) =>
      layers.find((n) => n.name === name && n.kind !== "text");
    const bitmap = (n) =>
      PNG.sync.read(Buffer.from(data.assets[n.asset], "base64"));
    const pixel = (p, x, y) =>
      Array.from(
        p.data.slice((p.width * y + x) * 4, (p.width * y + x) * 4 + 4),
      );
    assert.ok(
      layers.some(
        (n) => n.text?.value === "Graphical surface regression input",
      ),
    );
    assert.ok(Number.isInteger(surface("Direct bitmap").asset));
    const webgl = bitmap(surface("Composited bitmap").children[0]);
    assert.ok(pixel(webgl, 20, 20)[0] > 180);
    assert.ok(pixel(webgl, 140, 20)[2] > 150);
    assert.deepEqual(surface("Blank bitmap").children, []);
    const iframe =
      surface("iframe") ??
      surface("Map") ??
      surface("Map surface regression input");
    const opaque = bitmap(iframe.children[0]);
    assert.equal(opaque.width, 240);
    assert.ok(pixel(opaque, 15, 60)[2] > 170);
    assert.ok(pixel(opaque, 200, 60)[1] > 70);
    assert.equal(pixel(opaque, 78, 35)[3], 0);
    assert.equal(
      await host.page.locator(".scroll").evaluate((el) => el.scrollTop),
      0,
    );
    assert.match(
      data.warnings.join("\n"),
      /Graphical surface partially captured/,
    );
    assert.match(
      data.warnings.join("\n"),
      /Blank bitmap · Graphical surface capture failed/,
    );
  },
);

test(
  "a cross-origin map frame inside a same-origin wrapper frame is captured through the top viewport",
  { timeout: 90000 },
  async (t) => {
    const inner = await serve(
      '<body style="margin:0;background:linear-gradient(90deg,#064ade 50%,#086030 50%)"></body>',
    );
    t.after(() => inner.server.close());
    const wrapper = `<body style="margin:0"><iframe id="inner" title="Map surface regression input" width="240" height="120" src="${inner.url}/inner" style="border:0;display:block"></iframe></body>`;
    const outer = createServer((req, res) => {
      const body =
        req.url === "/wrapper"
          ? wrapper
          : '<body style="margin:0"><iframe id="wrap" src="/wrapper" width="260" height="140" style="border:0;display:block"></iframe></body>';
      res.writeHead(200, { "content-type": "text/html" }).end(body);
    });
    await new Promise((done) => outer.listen(0, "127.0.0.1", done));
    t.after(() => outer.close());
    const url = "http://127.0.0.1:" + outer.address().port;
    const host = await openPicker("chromium", url);
    t.after(() => host.ctx.close());
    await host.page.waitForTimeout(1200);
    await host.ui("select", { on: ["current"], scope: "full" });
    const result = await host.captureViaUi();
    assert.match(result.status, /Copied/);
    const raw = await host.paste();
    assert.ok(raw.startsWith("TO-FIGMA/1 "));
    const data = JSON.parse(raw.slice(11));
    const design = data.variants?.[0] ?? data;
    const flatten = (n) => [n, ...n.children.flatMap(flatten)];
    const surface = flatten(design.root).find(
      (n) => n.kind === "image" && n.name === "Map surface",
    );
    assert.ok(surface, "nested map surface image layer exists");
    const png = PNG.sync.read(Buffer.from(data.assets[surface.asset], "base64"));
    assert.equal(png.width, 240);
    assert.equal(png.height, 120);
    assert.ok(png.data[(png.width * 30 + 20) * 4 + 2] > 150, "blue left half");
    assert.ok(png.data[(png.width * 30 + 200) * 4 + 1] > 70, "green right half");
    assert.match(
      data.warnings.join("\n"),
      /Embedded map captured visually in a native image fill/,
    );
  },
);

test(
  "Quick Copy full page waits for a delayed cross-origin map frame and embeds its visible pixels",
  { timeout: 90000 },
  async (t) => {
    const inner = createServer((_, res) => {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(
          '<body style="margin:0;height:100vh;background:linear-gradient(90deg,#064ade 50%,#086030 50%)"></body>',
        );
      }, 500);
    });
    await new Promise((done) => inner.listen(0, "127.0.0.1", done));
    t.after(() => inner.close());
    const outer = createServer((req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<body style="margin:0;font-family:Arial,sans-serif">
        <h1 style="margin:20px">Delayed map quick-copy input</h1>
        <div style="height:1200px"></div>
        <iframe title="Map surface delayed input" src="http://127.0.0.1:${inner.address().port}/world-map" width="240" height="120" style="border:0;display:block;margin-left:20px"></iframe>
      </body>`);
    });
    await new Promise((done) => outer.listen(0, "127.0.0.1", done));
    t.after(() => outer.close());
    const host = await openPicker("chromium", "http://127.0.0.1:" + outer.address().port);
    t.after(() => host.ctx.close());
    await host.ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
    await host.ui("set-route", { route: "quick" });
    await host.ui("select", { on: ["current"], scope: "full" });
    await host.page.waitForTimeout(1200);
    const result = await host.captureViaUi({ route: "keep" });
    assert.match(result.status, /Copied|Captured/, result.status);
    const html = await host.page.evaluate(async () => {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        if (item.types.includes("text/html")) return await (await item.getType("text/html")).text();
      }
      return "";
    });
    assert.ok(html.includes("data-buffer="), "Quick Copy must write Figma HTML");
    const decoded = decodeFigmaData(parseClipboardHtml(html).fig);
    const nodes = decoded.message.nodeChanges;
    const mapSurface = nodes.find((n) => /map surface/i.test(n.name ?? ""));
    assert.ok(mapSurface, "map surface image layer must exist in the Quick Copy payload");
    assert.ok(
      (mapSurface.fillPaints ?? []).some((paint) => paint.type === "IMAGE"),
      "map surface must carry a native image fill",
    );
    const warningText = nodes.map((n) => n.name ?? "").join(" ");
    assert.ok(warningText.includes("Delayed map quick-copy input"));
  },
);

test(
  "a responsive copy using an independent live frame captures its cross-origin map surface",
  { timeout: 180000 },
  async (t) => {
    const inner = createServer((_, res) => {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(
          '<body style="margin:0;height:100vh;background:linear-gradient(90deg,#064ade 50%,#086030 50%)"></body>',
        );
      }, 500);
    });
    await new Promise((done) => inner.listen(0, "127.0.0.1", done));
    t.after(() => inner.close());
    const outer = createServer((_, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<body style="margin:0;font-family:Arial,sans-serif">
        <h1 style="margin:20px">Independent frame map input</h1>
        <div style="height:1200px"></div>
        <iframe title="Map surface independent input" src="http://127.0.0.1:${inner.address().port}/world-map" width="240" height="120" style="border:0;display:block;margin-left:20px"></iframe>
        <div style="height:1000px"></div>
      </body>`);
    });
    await new Promise((done) => outer.listen(0, "127.0.0.1", done));
    t.after(() => outer.close());
    const host = await openPicker(
      "chromium",
      "http://127.0.0.1:" + outer.address().port,
    );
    t.after(() => host.ctx.close());
    await host.ui("select", {
      on: ["desktop"],
      off: ["current"],
      scope: "full",
      allowFrame: true,
    });
    for (let i = 0; i < 100; i++) {
      const panel = await host.ui("panel");
      if (/Selection captured|Capture current viewport|Full page/i.test(panel.status)) break;
      await host.page.waitForTimeout(100);
    }
    const result = await host.captureViaUi({ route: "advanced" });
    assert.match(result.status, /Copied|Captured/, result.status);
    const raw = await host.paste();
    assert.ok(raw.startsWith("TO-FIGMA/1 "), "Clipboard must hold a capture");
    const bundle = JSON.parse(raw.slice(11));
    assert.deepEqual(
      bundle.variants.map((v) => v.viewport.width),
      [1920],
    );
    const design = bundle.variants[0];
    const flatten = (n) => [n, ...n.children.flatMap(flatten)];
    const surface = flatten(design.root).find(
      (n) => n.kind === "image" && n.name === "Map surface",
    );
    assert.ok(surface, "independent-frame map surface image layer exists");
    const png = PNG.sync.read(Buffer.from(bundle.assets[surface.asset], "base64"));
    assert.equal(png.width, 240);
    assert.equal(png.height, 120);
    assert.ok(png.data[(png.width * 30 + 20) * 4 + 2] > 150, "blue left half");
    assert.ok(png.data[(png.width * 30 + 200) * 4 + 1] > 70, "green right half");
    const allWarnings = JSON.stringify({ warnings: bundle.warnings, variants: bundle.variants.map((v) => v.meta?.captureCompleteness) });
    assert.ok(!/independent responsive frame is offscreen/.test(allWarnings), allWarnings);
    assert.match(allWarnings, /staging the independent live frame on screen/);
    assert.ok(
      flatten(design.root).some(
        (n) => n.kind === "text" && n.text?.value?.includes("Independent frame map input"),
      ),
      "page content must be captured from the frame",
    );
  },
);

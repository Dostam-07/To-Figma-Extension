import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { PNG } from "pngjs";
import { openPicker } from "./viewport-host.mjs";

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
    assert.match(result.status, /Copied\./);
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
    assert.match(result.status, /Copied\./);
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

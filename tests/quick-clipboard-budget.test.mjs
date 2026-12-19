import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";

const PAGE = `<!doctype html><body style="margin:0">
  <canvas id="source" width="1200" height="800" style="display:none"></canvas>
  <div id="host" style="width:1200px"></div>
  <script>
    const source = document.getElementById("source");
    const ctx = source.getContext("2d");
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const dataUrlFor = (variant) => {
      const g = ctx.createLinearGradient(0, 0, 1200, 800);
      g.addColorStop(0, variant === 0 ? "#0945de" : variant === 1 ? "#0b7d45" : "#7a2bb8");
      g.addColorStop(1, "#f4b81a");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1200, 800);
      for (let i = 0; i < 500; i++) {
        ctx.fillStyle = "rgba(" + Math.floor(rand() * 255) + "," + Math.floor(rand() * 255) + "," + Math.floor(rand() * 255) + ",0.55)";
        ctx.beginPath();
        ctx.arc(rand() * 1200, rand() * 800, 12 + rand() * 70, 0, Math.PI * 2);
        ctx.fill();
      }
      const img = ctx.getImageData(0, 0, 1200, 800);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = Math.floor(rand() * 7);
        img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
        img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
      }
      ctx.putImageData(img, 0, 0);
      return source.toDataURL("image/png");
    };
    const host = document.getElementById("host");
    for (let v = 0; v < 3; v++) {
      const img = document.createElement("img");
      img.width = 1200;
      img.height = 800;
      img.style.display = "block";
      img.src = dataUrlFor(v);
      host.append(img);
    }
    window.__imagesReady = Promise.all(Array.from(host.querySelectorAll("img")).map((img) => img.decode()));
  </script>
</body>`;

test("Quick Copy recompresses large image assets so Figma's direct clipboard keeps rendering them", { timeout: 120000 }, async (t) => {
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.setContent(PAGE);
  await page.waitForFunction(() => window.__imagesReady);
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const outcome = await page.evaluate(async () => {
    const signal = new AbortController().signal;
    const capture = await T.captureSelection(
      [document.getElementById("host")],
      signal,
      () => {},
      false,
      { full: false, scroll: false },
    );
    const beforeBytes = capture.assets.reduce(
      (sum, a) => sum + Math.ceil((a.length * 3) / 4),
      0,
    );
    const beforeAssets = capture.assets.length;
    const paste = await T.prepareDirectFigmaPaste(capture, signal, {
      budget: 24 * 1024 * 1024,
      fontMode: "arial",
    });
    return {
      beforeBytes,
      beforeAssets,
      afterBytes: capture.assets.reduce(
        (sum, a) => sum + Math.ceil((a.length * 3) / 4),
        0,
      ),
      ok: paste.ok,
      message: paste.message,
      html: paste.result?.html,
      warnings: capture.warnings,
      stats: paste.result?.stats,
    };
  });
  assert.equal(outcome.ok, true, outcome.message);
  assert.ok(
    outcome.beforeBytes > 2_000_000,
    `synthetic source images must be large enough to exercise the limit (got ${outcome.beforeBytes})`,
  );
  assert.ok(
    outcome.afterBytes < outcome.beforeBytes / 2,
    `images must be recompressed (${outcome.beforeBytes} -> ${outcome.afterBytes})`,
  );
  const htmlBytes = new TextEncoder().encode(outcome.html).length;
  assert.ok(
    htmlBytes < 2_000_000,
    `Quick Copy payload must stay under Figma's clipboard limit (got ${htmlBytes})`,
  );
  assert.ok(
    !outcome.warnings.some((w) => /omitted to keep Quick Copy/.test(w)),
    "three images must fit the direct clipboard budget",
  );
  const msg = decodeFigmaData(parseClipboardHtml(outcome.html).fig).message;
  const blobs = msg.blobs || [];
  assert.equal(blobs.length, 3, "all three images must travel with the payload");
  for (const blob of blobs) {
    const head = Buffer.from(blob.bytes.slice(0, 3)).toString("hex");
    assert.equal(head, "ffd8ff", "opaque photos should be re-encoded as JPEG");
  }
  const paints = msg.nodeChanges.flatMap((n) =>
    (n.fillPaints || []).filter((p) => p.type === "IMAGE"),
  );
  assert.equal(paints.length, 3);
  for (const paint of paints) {
    assert.ok(
      Number.isInteger(paint.image.dataBlob) &&
        paint.image.dataBlob >= 0 &&
        paint.image.dataBlob < blobs.length,
      "every image fill must reference an embedded blob",
    );
  }
});

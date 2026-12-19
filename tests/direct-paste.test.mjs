import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "esbuild";
import { decodeFigmaData, parseClipboardHtml, treeOrder } from "@figit/fig-kiwi";

test("Quick Copy serializes and round-trips Figma Kiwi HTML (frames, Auto Layout, text, rectangles, image blobs) through Chromium clipboard (not Figma Desktop verified)", async (t) => {
  const tidePng = await readFile("fixtures/tide.png");
  const server = createServer((req, res) => {
    if (req.url === "/tide.png") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(tidePng);
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#fafafa;font-family:Inter,sans-serif;">
  <section id="card" style="width:420px;display:flex;flex-direction:column;gap:16px;padding:20px;background:#ffffff;border:1px solid #e5e5e5;border-radius:12px;box-shadow:0 4px 12px rgba(0,0,0,0.08);">
    <header id="card-row" style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:12px;">
      <img id="avatar" src="/tide.png" width="48" height="48" style="border-radius:8px;object-fit:cover;display:block;" />
      <div id="title-col" style="display:flex;flex-direction:column;gap:4px;flex:1;">
        <h2 style="margin:0;font-size:18px;font-weight:600;line-height:24px;color:#171717;">Native Card Header</h2>
        <p style="margin:0;font-size:13px;font-weight:400;line-height:18px;color:#525252;">Direct Ctrl+V paste without opening a plugin</p>
      </div>
    </header>
    <div id="accent-bar" style="height:6px;background:#ed795f;border-radius:3px;"></div>
  </section>
</body>
</html>`);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = server.address().port;

  const bundle = await build({
    stdin: {
      contents: `
        export { captureSelection } from "./extension/capture";
        export { prepareDirectFigmaPaste } from "./extension/figma-clipboard";
        export { writeFigmaHtmlFromCopyEvent } from "./extension/clipboard-html";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "ToFigmaDirectSpike",
    write: false,
  });

  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const outcome = await page.evaluate(async () => {
    const root = document.getElementById("card");
    const ctrl = new AbortController();
    const capture = await window.ToFigmaDirectSpike.captureSelection(
      [root],
      ctrl.signal,
      () => {},
      true,
      { full: false, scroll: false },
    );
    const res = await window.ToFigmaDirectSpike.prepareDirectFigmaPaste(
      capture,
      ctrl.signal,
    );
    const button = document.body.appendChild(document.createElement("button"));
    button.id = "copy-fixture";
    button.textContent = "Copy test input";
    button.onclick = () => {
      window.copyWritten = window.ToFigmaDirectSpike.writeFigmaHtmlFromCopyEvent(res.result.html);
    };
    document.addEventListener("paste", (event) => {
      event.preventDefault();
      window.pastedHtml = event.clipboardData.getData("text/html");
    }, { once: true });
    return {
      ok: res.ok,
      bytes: res.bytes,
      message: res.message,
      stats: res.result?.stats,
      html: res.result?.html,
    };
  });

  assert.equal(outcome.ok, true, outcome.message);
  await page.locator("#copy-fixture").click();
  assert.equal(await page.evaluate(() => window.copyWritten), true);
  await page.keyboard.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
  const clipHtml = await page.evaluate(() => window.pastedHtml);
  assert.equal(clipHtml, outcome.html, "the paste event must retain the exact Figma envelope");

  const parsed = parseClipboardHtml(clipHtml);
  assert.equal(parsed.meta?.dataType, "scene");
  assert.ok(parsed.fig.length > 100);

  const decoded = decodeFigmaData(parsed.fig);
  assert.equal(decoded.message.type, "NODE_CHANGES");
  assert.ok(Array.isArray(decoded.message.blobs) && decoded.message.blobs.length >= 1, "expected image blob in clipboard");

  const trees = treeOrder(decoded.message.nodeChanges);
  assert.equal(trees.length, 1);
  const nodes = trees[0].nodes;

  const frames = nodes.filter((n) => n.type === "FRAME");
  const texts = nodes.filter((n) => n.type === "TEXT");
  const rects = nodes.filter((n) => n.type === "RECTANGLE");
  const verticalStacks = frames.filter((n) => n.stackMode === "VERTICAL");
  const horizontalStacks = frames.filter((n) => n.stackMode === "HORIZONTAL");
  const imageNode = nodes.find((n) =>
    Array.isArray(n.fillPaints) && n.fillPaints.some((p) => p.type === "IMAGE"),
  );

  assert.ok(frames.length >= 3, `expected >= 3 frames, got ${frames.length}`);
  assert.ok(verticalStacks.length >= 2, `expected >= 2 vertical Auto Layout frames, got ${verticalStacks.length}`);
  assert.ok(horizontalStacks.length >= 1, `expected >= 1 horizontal Auto Layout frame, got ${horizontalStacks.length}`);
  assert.equal(texts.length, 2, "expected 2 native editable TEXT nodes");
  assert.deepEqual(
    texts.map((t) => t.textData?.characters),
    ["Native Card Header", "Direct Ctrl+V paste without opening a plugin"],
  );
  assert.ok(rects.length >= 2, `expected >= 2 native RECTANGLE nodes (image + accent bar), got ${rects.length}`);
  assert.ok(imageNode, "expected node with native IMAGE fill");

  // Verify Auto Layout padding & spacing preserved on root card (20px padding + 1px inside border)
  const rootFrame = nodes[0];
  assert.equal(rootFrame.stackMode, "VERTICAL");
  assert.equal(rootFrame.stackSpacing, 16);
  assert.equal(rootFrame.stackHorizontalPadding, 21);
  assert.equal(rootFrame.stackVerticalPadding, 21);
  assert.equal(rootFrame.stackPaddingRight, 21);
  assert.equal(rootFrame.stackPaddingBottom, 21);

  // Verify parent-child hierarchy exists via parentIndex.guid links
  const byGuid = new Map(nodes.map((n) => [`${n.guid.sessionID}:${n.guid.localID}`, n]));
  for (const n of nodes.slice(1)) {
    const pKey = `${n.parentIndex.guid.sessionID}:${n.parentIndex.guid.localID}`;
    assert.ok(byGuid.has(pKey), `missing parent ${pKey} for ${n.name}`);
  }
});

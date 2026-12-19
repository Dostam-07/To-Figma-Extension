import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";

function flattenLayers(node, out = []) {
  out.push(node);
  for (const c of node.children || []) flattenLayers(c, out);
  return out;
}

test("Phase 1 capture fidelity settles opacity transitions, reveal-on-scroll, skeletons, gradient text, and hidden opacity:0 opt-in", async (t) => {
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html>
<html>
<head>
  <style>
    body { margin: 0; font-family: Inter, sans-serif; }
    .fade-in {
      opacity: 0;
      transition: opacity 180ms ease;
    }
    .fade-in.ready { opacity: 1; }
    .below-fold-reveal {
      margin-top: 1200px;
      opacity: 0;
      transition: opacity 120ms linear;
    }
    .below-fold-reveal.revealed { opacity: 1; }
    .hidden-zero { opacity: 0; }
    .transparent-clipped {
      background: linear-gradient(90deg, #ff5500, #aa00ff);
      -webkit-background-clip: text;
      background-clip: text;
      -webkit-text-fill-color: transparent;
      color: transparent;
      font-size: 28px;
      font-weight: 700;
    }
    .pure-transparent {
      -webkit-text-fill-color: transparent;
      color: transparent;
      font-size: 16px;
    }
    .skeleton-box {
      width: 240px;
      height: 80px;
      background: linear-gradient(90deg, #eee 25%, #ddd 50%, #eee 75%);
    }
    @keyframes shimmer-slide {
      from { background-position: 0 0; }
      to { background-position: 48px 0; }
    }
    .shimmer-anon {
      width: 200px;
      height: 28px;
      background: linear-gradient(90deg, #ececec 0%, #f7f7f7 50%, #ececec 100%);
      background-size: 48px 28px;
      animation: shimmer-slide 1s linear infinite;
    }
  </style>
</head>
<body>
  <main id="root" style="width:900px;padding:24px;">
    <p id="animated" class="fade-in">Settled Fade Copy</p>
    <h1 id="grad" class="transparent-clipped">Gradient Clip Title</h1>
    <p id="invis" class="pure-transparent">Pure Transparent Skip</p>
    <p id="hidden-zero" class="hidden-zero">Hidden Zero Opacity Text</p>
    <div id="busy-box" aria-busy="true" class="skeleton-box">Loading...</div>
    <div id="empty-skeleton" class="skeleton" style="width:180px;height:20px;background:#eee;"></div>
    <p id="shimmer-anon" class="shimmer-anon"></p>
    <p id="rich-p" style="font-size:16px;color:#111111;">Hello <strong>Bold</strong> <a href="https://example.org/docs" style="color:#0055ff;text-decoration:underline;">Docs Link</a> <code>mono_id</code></p>
    <p id="source-sans" style="font-family:'Source Sans 3',sans-serif;font-weight:600;font-style:italic;font-size:16px;color:#111111;">Semi Bold Source Run</p>
    <p id="source-sans-plain" style="font-family:'Source Sans 3',sans-serif;font-weight:600;font-size:16px;color:#111111;">Semi Bold Plain Run</p>
    <div id="reveal" class="below-fold-reveal">Revealed On Scroll Copy</div>
  </main>
  <script>
    requestAnimationFrame(() => {
      document.getElementById("animated").classList.add("ready");
    });
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) e.target.classList.add("revealed");
      }
    });
    io.observe(document.getElementById("reveal"));
  </script>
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
        export { buildFigmaClipboardPayload } from "./shared/figma-kiwi";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "ToFigmaFidelityTest",
    write: false,
  });

  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1024, height: 700 } });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  // Scroll to bottom before capturing to verify scroll restoration too
  await page.evaluate(() => window.scrollTo(0, 120));

  const res = await page.evaluate(async () => {
    const root = document.getElementById("root");
    const ctrl = new AbortController();
    const initialScrollY = window.scrollY;
    const defaultCap = await window.ToFigmaFidelityTest.captureSelection(
      [document.body],
      ctrl.signal,
      () => {},
      true,
      { depth:"quick", fullPage:true },
    );
    const afterScrollY = window.scrollY;
    const retryCap = await window.ToFigmaFidelityTest.captureSelection(
      [root],
      ctrl.signal,
      () => {},
      true,
      { full: false, scroll: false, includeHiddenOpacity0: true },
    );
    const kiwiOrig = window.ToFigmaFidelityTest.buildFigmaClipboardPayload(defaultCap);
    const kiwiArial = window.ToFigmaFidelityTest.buildFigmaClipboardPayload(defaultCap, {
      fontMode: "arial",
    });
    return {
      initialScrollY,
      afterScrollY,
      defaultCap,
      retryCap,
      kiwiOrigHtml: kiwiOrig.html,
      kiwiOrigFonts: kiwiOrig.requestedFonts,
      kiwiOrigStats: kiwiOrig.stats,
      kiwiArialFonts: kiwiArial.requestedFonts,
      kiwiArialHtml: kiwiArial.html,
    };
  });

  assert.equal(res.afterScrollY, res.initialScrollY, "scroll position must be restored after capture");

  const flat = flattenLayers(res.defaultCap.root);
  const textValues = flat.filter((n) => n.kind === "text").map((n) => n.text.value);
  assert.ok(textValues.some((v) => v.includes("Settled Fade Copy")), "settled fade-in text captured");
  assert.ok(textValues.some((v) => v.includes("Revealed On Scroll Copy")), "below-fold reveal text captured");
  assert.ok(textValues.some((v) => v.includes("Gradient Clip Title")), "background-clip gradient text captured with fallback color");
  assert.ok(!textValues.some((v) => v.includes("Pure Transparent Skip")), "pure transparent text must be skipped");
  assert.ok(!textValues.some((v) => v.includes("Hidden Zero Opacity Text")), "opacity:0 text must be skipped by default");

  const retryFlat = flattenLayers(res.retryCap.root);
  const retryTextValues = retryFlat.filter((n) => n.kind === "text").map((n) => n.text.value);
  assert.ok(!retryTextValues.some((v) => v.includes("Hidden Zero Opacity Text")), "a longer reveal wait must never expose permanently hidden text");

  const skeletonLayers = flat.filter((n) => n.role === "skeleton");
  assert.ok(skeletonLayers.length >= 2, "aria-busy and empty .skeleton shimmer tagged with role=skeleton");

  const integrity = res.defaultCap.meta.textIntegrity;
  assert.ok(integrity, "textIntegrity telemetry attached");
  assert.ok(integrity.skipped.opacity0 >= 1, "opacity0 skip counted");
  assert.ok(integrity.skipped.transparentFill >= 1, "transparentFill skip counted");
  assert.equal(
    integrity.domVisibleTextNodes,
    integrity.domNonEmptyTextNodes -
      integrity.skipped.displayNone -
      integrity.skipped.visibilityHidden -
      integrity.skipped.opacity0 -
      integrity.skipped.contentVisibilityHidden,
    "visible DOM text count subtracts hidden-by-CSS nodes after the capture walk",
  );
  assert.ok(integrity.domVisibleTextNodes < integrity.domNonEmptyTextNodes);
  assert.ok(integrity.skeletonsDetected >= 1, "skeleton detected");
  assert.equal(integrity.settledTimedOut, true, "persistent aria-busy and infinite gradient shimmer time out cleanly with warning");
  assert.ok(res.defaultCap.warnings.some((w) => /Gradient text approximated/i.test(w)), "gradient text warning emitted");
  assert.ok(res.defaultCap.warnings.some((w) => /hidden at opacity:\s*0/i.test(w)), "opacity0 warning emitted");
  assert.ok(res.defaultCap.warnings.some((w) => /still loading/i.test(w)), "settle timeout warning emitted");
  assert.ok(
    (res.defaultCap.meta.truncation?.reasons ?? []).every((r) => !/still loading/i.test(r)),
    "settle timeout is a warning, not a node-truncation reason",
  );

  // Decode Quick Copy Kiwi output (R5 runs + hyperlink, R6 monospace -> Roboto Mono, 400 -> Regular)
  const parsedOrig = parseClipboardHtml(res.kiwiOrigHtml);
  const decodedOrig = decodeFigmaData(parsedOrig.fig);
  const richNode = decodedOrig.message.nodeChanges.find(
    (nc) => nc.type === "TEXT" && nc.textData?.characters?.includes("Docs Link"),
  );
  assert.ok(richNode, "rich text node emitted in Kiwi payload");
  assert.equal(richNode.fontName.style, "Regular", "weight 400 must map to Regular (not Light)");
  assert.ok(Array.isArray(richNode.textData.characterStyleIDs), "characterStyleIDs populated for mixed runs");
  assert.ok(
    richNode.textData.styleOverrideTable.some((ov) => ov.fontName?.style === "Bold"),
    "bold run encoded in styleOverrideTable",
  );
  assert.ok(
    richNode.textData.styleOverrideTable.some((ov) => ov.hyperlink?.url === "https://example.org/docs"),
    "link run hyperlink encoded in styleOverrideTable",
  );
  assert.ok(
    richNode.textData.styleOverrideTable.some((ov) => ov.fontName?.family === "Roboto Mono"),
    "CSS generic monospace mapped to Roboto Mono",
  );
  assert.ok(res.kiwiOrigFonts.includes("Roboto Mono"), "requestedFonts reports non-Inter font");

  const semiBoldItalicNode = decodedOrig.message.nodeChanges.find(
    (nc) => nc.type === "TEXT" && nc.textData?.characters?.includes("Semi Bold Source Run"),
  );
  assert.ok(semiBoldItalicNode, "600 italic text node emitted");
  assert.equal(semiBoldItalicNode.fontName.family, "Source Sans 3");
  assert.equal(semiBoldItalicNode.fontName.style, "SemiBold Italic", "family-specific compact SemiBold + Italic style");
  const semiBoldPlainNode = decodedOrig.message.nodeChanges.find(
    (nc) => nc.type === "TEXT" && nc.textData?.characters?.includes("Semi Bold Plain Run"),
  );
  assert.ok(semiBoldPlainNode, "600 plain text node emitted");
  assert.equal(semiBoldPlainNode.fontName.style, "SemiBold", "family-specific compact SemiBold style");
  assert.ok(res.kiwiOrigFonts.includes("Source Sans 3"), "requestedFonts reports Source Sans 3");

  const parsedArial = parseClipboardHtml(res.kiwiArialHtml);
  const decodedArial = decodeFigmaData(parsedArial.fig);
  const arialRichNode = decodedArial.message.nodeChanges.find(
    (nc) => nc.type === "TEXT" && nc.textData?.characters?.includes("Docs Link"),
  );
  assert.equal(arialRichNode.fontName.family, "Arial");
  assert.equal(arialRichNode.fontName.style, "Regular");
  assert.equal(arialRichNode.fontName.postscript, "ArialMT");
  const arialSemiPlain = decodedArial.message.nodeChanges.find(
    (nc) => nc.type === "TEXT" && nc.textData?.characters?.includes("Semi Bold Plain Run"),
  );
  assert.equal(arialSemiPlain?.fontName?.family, "Arial");
  assert.equal(arialSemiPlain?.fontName?.style, "Bold", "fontMode=arial maps 600 to Arial Bold");
  assert.equal(arialSemiPlain?.fontName?.postscript, "Arial-BoldMT");
  const arialSemiItalic = decodedArial.message.nodeChanges.find(
    (nc) => nc.type === "TEXT" && nc.textData?.characters?.includes("Semi Bold Source Run"),
  );
  assert.equal(arialSemiItalic?.fontName?.family, "Arial");
  assert.equal(arialSemiItalic?.fontName?.style, "Bold Italic");
  assert.equal(arialSemiItalic?.fontName?.postscript, "Arial-BoldItalicMT");
  const arialPostscripts = {
    Regular: "ArialMT",
    Bold: "Arial-BoldMT",
    Italic: "Arial-ItalicMT",
    "Bold Italic": "Arial-BoldItalicMT",
  };
  for (const nc of decodedArial.message.nodeChanges) {
    if (nc.type !== "TEXT") continue;
    assert.equal(nc.fontName?.family, "Arial");
    assert.ok(
      Object.hasOwn(arialPostscripts, nc.fontName?.style ?? ""),
      `Arial face must be one of its four installed styles, got ${nc.fontName?.style}`,
    );
    assert.equal(
      nc.fontName?.postscript,
      arialPostscripts[nc.fontName?.style],
      "Figma resolves Arial from its PostScript name",
    );
    for (const override of nc.textData?.styleOverrideTable ?? []) {
      if (!override.fontName) continue;
      assert.equal(override.fontName.family, "Arial");
      assert.equal(override.fontName.postscript, arialPostscripts[override.fontName.style]);
    }
  }
  assert.deepEqual(res.kiwiArialFonts, [], "fontMode=arial leaves no requested replacement fonts");
});

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { build } from "esbuild";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";
import { activate, args } from "./toolbar.mjs";
import { plugin } from "./contract.mjs";

test("floating design dock: toolkit panels, localhost-only bridge, dual transfer, and interactive pass-through", async (t) => {
  const tide = await readFile("fixtures/tide.png");
  const server = createServer((req, res) => {
    if (req.url === "/tide.png") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(tide);
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html>
<html>
<head>
<style>
  :root { --brand-coral: #ed795f; --brand-dark: #171717; }
  body { margin: 0; padding: 24px; background: #fafafa; font-family: Inter, sans-serif; color: var(--brand-dark); }
  .card { width: 360px; display: flex; flex-direction: column; gap: 12px; padding: 16px; background: #ffffff; border: 1px solid #e5e5e5; border-radius: 10px; transition: transform 180ms ease; }
  .badge { display: inline-flex; padding: 4px 10px; background: var(--brand-coral); color: #171717; border-radius: 999px; font-weight: 600; font-size: 12px; }
</style>
</head>
<body>
  <main style="display:flex;gap:24px;align-items:flex-start;">
    <article id="card-a" class="card">
      <div style="display:flex;gap:12px;align-items:center;">
        <img src="/tide.png" width="44" height="44" alt="Tide" style="border-radius:8px;" />
        <div>
          <h1 style="margin:0;font-size:18px;font-weight:600;">Design Dock Target</h1>
          <span class="badge">Live Component</span>
        </div>
      </div>
      <p style="margin:0;font-size:13px;color:#525252;">Test element for Quick Copy and Toolkit panels.</p>
    </article>
    <aside id="card-b" class="card" style="width:220px;">
      <button id="live-counter" type="button" onclick="this.dataset.clicks = String(Number(this.dataset.clicks || 0) + 1)">Click me</button>
      <svg aria-label="Spark" width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4" fill="#ed795f"/></svg>
    </aside>
  </main>
</body>
</html>`);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = server.address().port;

  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1280, height: 800 },
    args,
  });
  t.after(() => ctx.close());

  const sw =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 20000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());

  // 1. Test on localhost -> Bridge button MUST be visible.
  await page.goto(`http://localhost:${port}/`, { waitUntil: "networkidle" });
  const localTabId = await activate(ctx, sw, page);

  const localState = await sw.evaluate(async (tabId) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        const ids = [
          "#dock-grip",
          "#tool-select",
          "#inspect",
          "#tool-measure",
          "#tool-colors",
          "#tool-responsive",
          "#tool-assets",
          "#copy-primary",
          "#copy-chevron",
          "#more-btn",
          "#exit",
        ];
        const dock = root.querySelector("#to-figma-dock");
        const dockRect = dock.getBoundingClientRect();
        root.querySelector("#more-btn").click();
        const bridgeWidth = root
          .querySelector("#bridge-btn")
          .getBoundingClientRect().width;
        root.querySelector("#more-close").click();
        return {
          allPresent: ids.every((s) => !!root.querySelector(s)),
          dockHeight: dockRect.height,
          responsiveVisible: root
            .querySelector("#popover-responsive")
            .classList.contains("open"),
          bridgeWidth,
        };
      },
    });
    return out.result;
  }, localTabId);

  assert.equal(localState.allPresent, true);
  assert.ok(
    localState.dockHeight >= 48 && localState.dockHeight <= 56,
    `expected 48-56px single-row dock, got ${localState.dockHeight}`,
  );
  assert.equal(
    localState.responsiveVisible,
    false,
    "responsive popover must be closed on launch",
  );
  assert.ok(
    localState.bridgeWidth > 0,
    "Bridge button should be visible inside More menu on localhost",
  );

  // Select #card-a and test Inspector tabs, units, Colors, Assets, Measure, Grid, Code, Quick Copy & Bundle Copy
  const boxA = await page.locator("#card-a").boundingBox();
  const boxB = await page.locator("#card-b").boundingBox();
  await page.mouse.click(boxA.x + 12, boxA.y + 12);
  await page.waitForTimeout(250);

  // Move pointer onto #card-b for Measure test, toggle inspector & drawers
  await page.evaluate(() => {});
  const toolkitCheck = await sw.evaluate(async (tabId) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        const pick = (s) => root.querySelector(s);

        pick("#inspect").click();
        const propsCount = root.querySelectorAll(
          "#panel-inspector .kv-row",
        ).length;
        const authoredText = pick("#insp-sec-css").textContent;
        pick("#unit-toggle").click();
        const unitLabel = pick("#unit-toggle").textContent;
        pick("#insp-tab-page").click();
        const pageRows = root.querySelectorAll(
          "#insp-page-body .kv-row",
        ).length;

        pick("#tool-colors").click();
        const swatches = root.querySelectorAll("#color-list .swatch").length;
        const contrastText = pick("#color-contrast").textContent;

        pick("#tool-assets").click();
        const assetCards = root.querySelectorAll(
          "#asset-grid .asset-card",
        ).length;

        pick("#more-btn").click();
        pick("#grid-toggle").click();
        const gridCols = root.querySelectorAll("#grid-overlay div").length;
        pick("#anim-btn").click();
        const animRows = root.querySelectorAll("#anim-box .kv-row").length;
        pick("#code-btn").click();
        root.querySelector('[data-code-fmt="tailwind"]').click();
        const tailwindCode = pick("#code-pre").textContent;

        pick("#tool-measure").click();
        return {
          propsCount,
          authoredText,
          unitLabel,
          pageRows,
          swatches,
          contrastText,
          assetCards,
          gridCols,
          animRows,
          tailwindCode,
          copyEnabled: !pick("#copy-primary").disabled,
        };
      },
    });
    return out.result;
  }, localTabId);

  assert.ok(
    toolkitCheck.propsCount >= 10,
    "expected full inspector properties",
  );
  assert.match(toolkitCheck.authoredText, /\.card|computed styles/i);
  assert.equal(toolkitCheck.unitLabel, "rem");
  assert.ok(toolkitCheck.pageRows >= 5);
  assert.ok(
    toolkitCheck.swatches >= 3,
    "expected extracted page/element color swatches",
  );
  assert.match(toolkitCheck.contrastText, /Contrast/);
  assert.ok(
    toolkitCheck.assetCards >= 2,
    "expected Tide PNG + Spark SVG assets",
  );
  assert.equal(toolkitCheck.gridCols, 12);
  assert.ok(toolkitCheck.animRows >= 1, "expected CSS transition detection");
  assert.match(toolkitCheck.tailwindCode, /flex-col/);
  assert.equal(toolkitCheck.copyEnabled, true);

  // Inline SVGs copied from the page need a standalone xmlns to preview in an <img>.
  await sw.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#tool-assets").click();
      },
    });
  }, localTabId);
  let assetPreviews = { cards: 0, loaded: 0, failed: 0, visible: 0 };
  for (let i = 0; i < 25; i++) {
    await page.waitForTimeout(80);
    assetPreviews = await sw.evaluate(async (tabId) => {
      const [out] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(
            document.querySelector("[data-to-figma-overlay]"),
          );
          const cards = Array.from(
            root.querySelectorAll("#asset-grid .asset-card"),
          );
          const thumbs = cards.map((card) => {
            const img = card.querySelector(".asset-thumb img");
            return {
              complete: Boolean(img?.complete),
              loaded: Boolean(img && img.naturalWidth > 0),
              errorText:
                card.querySelector(".asset-thumb span")?.textContent || "",
            };
          });
          return {
            cards: thumbs.length,
            loaded: thumbs.filter((t) => t.loaded).length,
            failed: thumbs.filter((t) => t.errorText.includes("Preview failed"))
              .length,
            visible: thumbs.filter((t) => t.complete && t.loaded).length,
          };
        },
      });
      return out.result;
    }, localTabId);
    if (
      assetPreviews.cards >= 2 &&
      assetPreviews.visible === assetPreviews.cards
    )
      break;
  }
  assert.ok(assetPreviews.cards >= 2, "expected IMG + inline SVG asset cards");
  assert.equal(
    assetPreviews.failed,
    0,
    `inline SVG assets must preview: ${JSON.stringify(assetPreviews)}`,
  );
  assert.equal(
    assetPreviews.loaded,
    assetPreviews.cards,
    `all asset previews loaded: ${JSON.stringify(assetPreviews)}`,
  );
  await sw.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#asset-close").click();
      },
    });
  }, localTabId);

  // Move mouse to #card-b and assert Measure SVG renders segments + guides
  await page.mouse.move(boxB.x + 20, boxB.y + 20);
  let measureSvgCount = { lines: 0, texts: [] };
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(50);
    measureSvgCount = await sw.evaluate(async (tabId) => {
      const [out] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(
            document.querySelector("[data-to-figma-overlay]"),
          );
          return {
            lines: root.querySelectorAll("#measure-svg line").length,
            texts: Array.from(root.querySelectorAll("#measure-svg text")).map(
              (n) => n.textContent,
            ),
          };
        },
      });
      return out.result;
    }, localTabId);
    if (measureSvgCount.lines >= 3) break;
  }
  assert.ok(measureSvgCount.lines >= 3, "expected crosshair + distance line");
  assert.ok(
    measureSvgCount.texts.some((t) => /^\d+px$/.test(t)),
    "expected pixel gap label",
  );

  // Select Quick Copy mode in #popover-copy, then click #copy-primary -> verify native Figma Kiwi HTML in clipboard
  const quickPoint = await sw.evaluate(async (tabId) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#copy-chevron").click();
        root.querySelector("#mode-quick").click();
        const r = root.querySelector("#copy-primary").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
    });
    return out.result;
  }, localTabId);
  const copyPopup = ctx.waitForEvent("page", { timeout: 5000 }).catch(() => null);
  await page.mouse.click(quickPoint.x, quickPoint.y);
  const popup = await copyPopup;
  if (popup?.url().startsWith("chrome-extension://")) {
    await popup.bringToFront();
    await popup.waitForLoadState();
    const closed = popup.waitForEvent("close", { timeout: 20000 });
    await popup.locator("button:enabled").click({ timeout: 15000 });
    await closed;
    await page.bringToFront();
  }
  await page.waitForFunction(
    async () =>
      (await navigator.clipboard.read()).some((item) =>
        item.types.includes("text/html"),
      ),
    undefined,
    { timeout: 15000 },
  );

  const quickClipHtml = await page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      if (item.types.includes("text/html"))
        return await (await item.getType("text/html")).text();
    }
    return "";
  });
  if (!quickClipHtml.includes("data-buffer=")) {
    const [out] = await sw.evaluate(async tabId => {
      const [result] = await chrome.scripting.executeScript({
        target:{tabId},
        func:()=>chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"))
          .querySelector("#diagnostics-report")?.textContent,
      });
      return [result.result];
    },localTabId);
    assert.fail("Quick Copy did not write native Figma HTML. Capture report: "+out);
  }
  const parsedQuick = parseClipboardHtml(quickClipHtml);
  const decodedQuick = decodeFigmaData(parsedQuick.fig);
  assert.ok(
    decodedQuick.message.nodeChanges.some((n) => n.stackMode === "VERTICAL"),
    "Quick Copy preserves Auto Layout",
  );

  // Expanded Screen Sizes rows must not truncate preset names while custom inputs are visible.
  const sizesCheck = await sw.evaluate(async (tabId) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#copy-pop-close").click();
        root.querySelector("#tool-responsive").click();
        root.querySelector("#vp-more").click();
        const rows = Array.from(root.querySelectorAll("#vp-grid .vp-row")).map(
          (row) => {
            const name = row.querySelector(".name");
            const inputs = Array.from(
              row.querySelectorAll(".vp-dims-inputs input"),
              (input) => ({
                value: input.value,
                width: input.getBoundingClientRect().width,
              }),
            );
            return {
              name: name.textContent,
              clientWidth: name.clientWidth,
              scrollWidth: name.scrollWidth,
              inputs,
            };
          },
        );
        const panel = root
          .querySelector("#popover-responsive")
          .getBoundingClientRect();
        root.querySelector("#vp-pop-close").click();
        return {
          rows,
          panel: {
            left: panel.left,
            right: panel.right,
            top: panel.top,
            bottom: panel.bottom,
          },
        };
      },
    });
    return out.result;
  }, localTabId);
  assert.ok(
    sizesCheck.rows.length >= 8,
    "expected all presets plus Current viewport",
  );
  assert.ok(
    sizesCheck.rows.every((row) => row.scrollWidth <= row.clientWidth + 1),
    `expanded preset names must be readable: ${JSON.stringify(sizesCheck.rows.filter((row) => row.scrollWidth > row.clientWidth + 1))}`,
  );
  assert.ok(
    sizesCheck.panel.left >= 0 && sizesCheck.panel.right <= 1280,
    "sizes panel stays inside viewport",
  );
  const sizeInputs = sizesCheck.rows.flatMap((row) => row.inputs);
  assert.ok(
    sizeInputs.length >= 14,
    "expanded preset rows expose editable width/height inputs",
  );
  assert.ok(
    sizeInputs.every((input) => input.width >= 64),
    `preset number inputs need room for four digits: ${JSON.stringify(sizeInputs.filter((input) => input.width < 64))}`,
  );

  // A dragged dock must keep open popovers anchored above/below it instead of overlapping.
  const gripRect = await sw.evaluate(async (tabId) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        const r = root.querySelector("#dock-grip").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
    });
    return out.result;
  }, localTabId);
  await page.mouse.move(gripRect.x, gripRect.y);
  await page.mouse.down();
  await page.mouse.move(gripRect.x, gripRect.y - 90, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(80);
  const anchored = await sw.evaluate(async (tabId) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#tool-colors").click();
        const dock = root
          .querySelector("#to-figma-dock")
          .getBoundingClientRect();
        const pop = root
          .querySelector("#popover-colors")
          .getBoundingClientRect();
        root.querySelector("#color-close").click();
        return {
          dock: {
            left: dock.left,
            top: dock.top,
            right: dock.right,
            bottom: dock.bottom,
          },
          pop: {
            left: pop.left,
            top: pop.top,
            right: pop.right,
            bottom: pop.bottom,
          },
        };
      },
    });
    return out.result;
  }, localTabId);
  assert.ok(
    anchored.pop.bottom <= anchored.dock.top ||
      anchored.pop.top >= anchored.dock.bottom,
    `popover must not cover dragged dock: ${JSON.stringify(anchored)}`,
  );
  assert.ok(
    anchored.pop.left >= 0 &&
      anchored.pop.right <= 1280 &&
      anchored.pop.top >= 0 &&
      anchored.pop.bottom <= 800,
    `anchored popover inside viewport: ${JSON.stringify(anchored)}`,
  );

  // Toggle Select OFF (#tool-select) and verify page button receives genuine clicks!
  await sw.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#tool-select").click();
      },
    });
  }, localTabId);
  await page.locator("#live-counter").click();
  assert.equal(
    await page.locator("#live-counter").getAttribute("data-clicks"),
    "1",
  );

  // 2. Verify non-localhost public URL hides the bridge button cleanly
  const publicPage = await ctx.newPage();
  await publicPage.route("http://public-site.test/**", (route) => {
    route.fulfill({
      contentType: "text/html",
      body: "<html><body><h1>Public</h1></body></html>",
    });
  });
  await publicPage.goto("http://public-site.test/", {
    waitUntil: "domcontentloaded",
  });
  const publicTabId = await activate(ctx, sw, publicPage);
  const bridgeWidthOnPublic = await sw.evaluate(async (tabId) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#more-btn").click();
        return root.querySelector("#bridge-btn").getBoundingClientRect().width;
      },
    });
    return out.result;
  }, publicTabId);
  assert.equal(
    bridgeWidthOnPublic,
    0,
    "Bridge button must stay hidden on public websites",
  );
});

test("Image Reference pixel reconstruction builds editable Auto Layout frames and cropped images without transparent screenshot overlay", async () => {
  // Synthesize a structured 320x220 PNG card image in memory (test input only)
  const w = 320;
  const h = 220;
  const png = new PNG({ width: w, height: h });
  const fillRect = (x0, y0, rw, rh, r, g, b) => {
    for (let y = y0; y < Math.min(h, y0 + rh); y++) {
      for (let x = x0; x < Math.min(w, x0 + rw); x++) {
        const i = (y * w + x) * 4;
        png.data[i] = r;
        png.data[i + 1] = g;
        png.data[i + 2] = b;
        png.data[i + 3] = 255;
      }
    }
  };
  // Off-white page background
  fillRect(0, 0, w, h, 250, 250, 250);
  // Header strip with dark text bar
  fillRect(20, 20, 280, 36, 255, 255, 255);
  fillRect(32, 30, 140, 16, 23, 23, 23);
  // Textured photo region + coral primary action button side-by-side
  for (let y = 76; y < 140; y++) {
    for (let x = 20; x < 100; x++) {
      const i = (y * w + x) * 4;
      png.data[i] = (x * 7 + y * 3) % 255;
      png.data[i + 1] = (x * 3 + y * 11) % 255;
      png.data[i + 2] = (x * 13 + y * 5) % 255;
      png.data[i + 3] = 255;
    }
  }
  fillRect(120, 88, 160, 40, 237, 121, 95);
  fillRect(156, 102, 88, 12, 23, 23, 23);

  const built = await build({
    stdin: {
      contents: `export { analyzeImageToCapture } from "./shared/image-analysis";`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "esm",
    write: false,
  });
  const mod = await import(
    `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`
  );
  const capture = mod.analyzeImageToCapture(new Uint8ClampedArray(png.data), {
    width: w,
    height: h,
    name: "SyntheticUI",
    mode: "smart-auto-layout",
    cropPng: (cx, cy, cw, ch) => {
      const out = new PNG({ width: cw, height: ch });
      PNG.bitblt(png, out, cx, cy, cw, ch, 0, 0);
      return PNG.sync.write(out).toString("base64");
    },
  });

  const walk = (n) => [n, ...n.children.flatMap(walk)];
  const nodes = walk(capture.root);
  assert.ok(
    nodes.length >= 3,
    `expected segmented tree, got ${nodes.length} nodes`,
  );
  assert.ok(
    nodes.some((n) => n.kind === "text"),
    "expected editable text layer",
  );
  // Ensure cropped sub-images only cover sub-regions, NOT full 320x220 overlay
  const imgs = nodes.filter((n) => n.kind === "image");
  for (const im of imgs) {
    assert.ok(
      im.box.w < w || im.box.h < h,
      "smart mode must not fake editability with a full screenshot background",
    );
  }

  // Verify the output runs through the real compiled plugin `reconstruct-image` handler
  const host = plugin();
  await host.send({
    type: "reconstruct-image",
    requestId: "recon-test-1",
    name: "SyntheticUI",
    capture,
    width: w,
    height: h,
    originalWidth: w,
    originalHeight: h,
    mode: "smart-auto-layout",
    extractDesignSystem: true,
    createComponents: false,
  });
  const doneMsg = [...host.messages].reverse().find((m) => m.done);
  assert.ok(
    doneMsg?.report,
    `expected final reconstruction report, got messages: ${JSON.stringify(host.messages)}`,
  );
  assert.ok(
    doneMsg.report.layers >= 3,
    `expected >= 3 built layers, got ${doneMsg.report.layers}`,
  );
  assert.ok(
    doneMsg.report.texts >= 1,
    `expected >= 1 editable text layer, got ${doneMsg.report.texts}`,
  );
});

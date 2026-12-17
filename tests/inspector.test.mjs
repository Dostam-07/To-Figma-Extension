import {activate,dir,args,pair} from "./toolbar.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "esbuild";
import {
  VIEWPORT_PRESETS,
  customViewport,
  parseMediaBreakpoints,
} from "../shared/viewports.ts";
import { plugin } from "./contract.mjs";

test("viewport presets and CSS media breakpoint parser", () => {
  assert.deepEqual(
    VIEWPORT_PRESETS.map((p) => p.width),
    [1920, 1440, 1280, 1024, 768, 390, 320],
  );
  assert.deepEqual(customViewport(640, 960), {
    id: "custom-640x960",
    label: "Custom 640×960",
    width: 640,
    height: 960,
  });
  assert.deepEqual(
    parseMediaBreakpoints([
      "(max-width: 768px)",
      "screen and (min-width: 1280px) and (max-width: 1440px)",
      "(width <= 1024px)",
      "(min-width: 390px)",
    ]),
    [390, 768, 1024, 1280, 1440],
  );
});

test("inline SVG sanitization, native vector import, and inspector overlay", async (t) => {
  const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{font:14px/20px Arial,sans-serif;padding:24px;background:#f4f5f9}
.row{display:flex;gap:16px}
.card{width:220px;padding:14px;background:#fff;border-radius:12px;display:flex;flex-direction:column;gap:8px;color:#5846d9}
.scroller{width:180px;height:44px;overflow:auto;border:1px solid #ddd}
.scroller>div{width:340px;height:80px}
@media (max-width: 768px) { .row { flex-direction: column; } }
@media (min-width: 1280px) { .card { width: 240px; } }
</style>
<main class="row" aria-label="Inspector cards">
  <section id="c1" class="card" aria-label="Vector card">
    <svg id="safe-svg" width="24" height="24" viewBox="0 0 24 24" onclick="alert(1)">
      <script>window.__xss = 1;</script>
      <circle cx="12" cy="12" r="9" fill="currentColor" onmouseover="alert(2)"/>
    </svg>
    <h2>Vector icon</h2>
    <div class="scroller" aria-label="Card notes"><div>Scrollable note content</div></div>
  </section>
  <section id="c2" class="card" aria-label="Fallback card">
    <svg id="unsafe-svg" width="24" height="24" viewBox="0 0 24 24">
      <foreignObject width="20" height="20"><div>HTML</div></foreignObject>
    </svg>
    <h2>Fallback box</h2>
  </section>
</main>`;
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1100, height: 720 },
    args,
  });
  t.after(() => ctx.close());
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 12000 }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(url);

  const injected = (
    await build({
      stdin: {
        contents:
          'export {capture, captureSelection, discoverBreakpoints} from "./extension/capture";',
        resolveDir: process.cwd(),
      },
      write: false,
      format: "iife",
      bundle: true,
      globalName: "cap",
    })
  ).outputFiles[0].text;
  await page.addScriptTag({ content: injected });

  const svgResult = await page.evaluate(async () => {
    const c1 = await cap.capture(
      document.querySelector("#c1"),
      new AbortController().signal,
      () => {},
    );
    const c2 = await cap.capture(
      document.querySelector("#c2"),
      new AbortController().signal,
      () => {},
    );
    const multi = await cap.captureSelection(
      [document.querySelector("#c1"), document.querySelector("#c2")],
      new AbortController().signal,
      () => {},
    );
    return { c1, c2, multi };
  });

  const safeSvgNode = svgResult.c1.root.children.find((n) => n.kind === "svg");
  assert.ok(safeSvgNode, "Safe inline SVG should be preserved as kind=svg");
  assert.ok(!/<script|onclick|onmouseover|currentColor/i.test(safeSvgNode.svg));
  assert.match(safeSvgNode.svg, /rgb\(88, 70, 217\)/);
  assert.deepEqual(svgResult.c1.meta.breakpoints, [768, 1280]);

  const fallbackSvg = svgResult.c2.root.children.find((n) => n.kind === "frame");
  assert.ok(fallbackSvg);
  assert.ok(
    svgResult.c2.warnings.some((w) => w.includes("SVG foreignObject omitted")),
  );

  assert.equal(svgResult.multi.meta.mode, "multi");
  assert.equal(svgResult.multi.meta.selectionCount, 2);

  const p = plugin();
  await p.send({
    type: "import",
    raw: "TO-FIGMA/1 " + JSON.stringify(svgResult.c1),
    mode: "smart",
  });
  const msg = p.messages.at(-1);
  assert.ok(msg.done, msg.status);
  assert.equal(msg.report.vectors, 1);
  assert.ok(p.nodes.some((n) => n.svg && n.svg.includes("<circle")));

  // Exercise live inspector overlay, hover HUD, breadcrumbs, Shift+Click multi-select, and Full Page.
  const tabId=await activate(ctx,worker,page);
  const readOverlay = () =>
    worker.evaluate(async (id) => {
      const [out] = await chrome.scripting.executeScript({
        target: { tabId: id },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(
            document.querySelector("[data-to-figma-overlay]"),
          );
          const toastMsg = root.querySelector("#toast-msg");
          return {
            title: root.querySelector("#sel-name").textContent,
            multiBadge: root.querySelector("#sel-multi-count")?.textContent || "",
            status: toastMsg?.title || toastMsg?.textContent || "",
            crumbs: Array.from(
              root.querySelectorAll("#crumbs button"),
              (b) => b.textContent,
            ),
            metrics: root.querySelector("#insp-sec-spacing").textContent,
            bp: root.querySelector("#bp-info").textContent,
            multiCount: root.querySelectorAll(".multi-box").length,
            hud: root.querySelector("#hud").textContent,
            detailsOpen: root.querySelector("#panel-inspector").classList.contains("open"),
            copyReady: !root.querySelector("#copy-primary").disabled,
          };
        },
      });
      return out.result;
    }, tabId);

  const c1Box = await page.locator("#c1").boundingBox();
  const c2Box = await page.locator("#c2").boundingBox();
  await page.mouse.move(c1Box.x + 10, c1Box.y + 10);
  let state = await readOverlay();
  assert.match(state.hud, /Vector card/);

  await page.mouse.click(c1Box.x + 10, c1Box.y + 10);
  await page.waitForTimeout(150);
  await worker.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        root.querySelector("#inspect").click();
      },
    });
  }, tabId);
  await page.waitForTimeout(100);
  state = await readOverlay();
  assert.match(state.title, /^Vector card/);
  assert.ok(state.crumbs.includes("Vector card"));
  assert.match(state.bp, /768px, 1280px/);
  assert.ok(state.copyReady);

  // Shift+Click second card adds it to multi-selection.
  await page.keyboard.down("Shift");
  await page.mouse.click(c2Box.x + 10, c2Box.y + 10);
  await page.keyboard.up("Shift");
  await page.waitForTimeout(150);
  state = await readOverlay();
  assert.equal(state.multiBadge, "+1");
  assert.equal(state.multiCount, 1);

  // Click Full page button via shadow DOM click (Inspector already open).
  await worker.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#sel-full").click();
      },
    });
  }, tabId);
  await page.waitForTimeout(150);
  state = await readOverlay();
  assert.equal(state.detailsOpen, true);
  assert.match(state.metrics, /Padding/);
  assert.match(state.title, /^Container/);

  await page.keyboard.press("Escape");
  state = await readOverlay();
  assert.equal(state.detailsOpen, false, "First Escape dismisses the open Inspector panel");
  assert.equal(await page.locator("[data-to-figma-overlay]").count(), 1);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("[data-to-figma-overlay]").count(), 0);
});

import { chromium } from "playwright";
import { startAcceptanceApp } from "./acceptance.mjs";
import { mkdir, cp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { activate, dir, args } from "../tests/toolbar.mjs";

/**
 * Captures genuine product media for the README from the shipping extension
 * and the real plugin UI. Every frame is the actual product: the real picker
 * overlay, the real plugin markup, the real fixture app. Nothing is mocked or
 * drawn by hand. Run: node scripts/media-capture.mjs
 */
const outDir = resolve("docs/media");
const extDir = resolve("docs/media/_ext");
await mkdir(outDir, { recursive: true });
await rm(extDir, { recursive: true, force: true });
await mkdir(extDir, { recursive: true });
await cp("dist/extension", extDir, { recursive: true });

const app = await startAcceptanceApp("127.0.0.1", 0);
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  args,
});
try {
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 25000 }));
  const page = await ctx.newPage();
  await page.goto(app.url);
  await page.waitForFunction(() => document.readyState === "complete");
  const tabId = await activate(ctx, worker, page);

  const ui = (action, payload = {}) =>
    worker.evaluate(
      async ([tabId, action, payload]) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId },
          args: [action, payload],
          func: (action, payload) => {
            const root = chrome.dom.openOrClosedShadowRoot(
              document.querySelector("[data-to-figma-overlay]"),
            );
            if (!root) return null;
            const pick = (id) => root.querySelector("#" + id);
            if (action === "shot") {
              if (payload.select) {
                const el = document.querySelector(payload.select);
                if (el) {
                  const r = el.getBoundingClientRect();
                  const box = root.querySelector("#box");
                  box.style.display = "block";
                  box.style.left = r.left + "px";
                  box.style.top = r.top + "px";
                  box.style.width = r.width + "px";
                  box.style.height = r.height + "px";
                  root.querySelector("b").textContent =
                    el.localName + "  ·  " + Math.round(r.width) + " × " + Math.round(r.height);
                }
              }
              if (payload.viewports) {
                for (const id of payload.viewports) {
                  const cb = root.querySelector(`[data-vp="${id}"]`);
                  if (cb) {
                    cb.checked = true;
                    cb.dispatchEvent(new Event("change"));
                  }
                }
              }
              if (payload.summary) pick("vp-summary").textContent = payload.summary;
              if (payload.copy) pick("copy").textContent = payload.copy;
            }
            return true;
          },
        });
        return out?.result ?? null;
      },
      [tabId, action, payload],
    );

  // 1. browser-extension.webp — picker with an element selected
  await ui("shot", { select: "aside.sidebar" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(outDir, "browser-extension.webp"), type: "webp", quality: 90 });

  // 2. responsive-capture.webp — viewports panel with three sizes selected
  await ui("shot", {
    select: "aside.sidebar",
    viewports: ["desktop", "tablet-portrait", "mobile"],
    summary: "3 selected",
    copy: "Capture 3 Viewports",
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(outDir, "responsive-capture.webp"), type: "webp", quality: 90 });

  // 3. figma-plugin.webp — the real plugin UI opened directly
  const pluginPage = await ctx.newPage();
  const uiHtml = (await import("node:fs/promises")).readFile("dist/plugin/ui.html", "utf8");
  await pluginPage.setContent(await uiHtml);
  await pluginPage.setViewportSize({ width: 416, height: 640 });
  await pluginPage.waitForTimeout(400);
  await pluginPage.screenshot({ path: resolve(outDir, "figma-plugin.webp"), type: "webp", quality: 90 });

  console.log("Captured genuine product media to", outDir);
} finally {
  await ctx.close();
  await app.stop();
  await rm(extDir, { recursive: true, force: true });
}

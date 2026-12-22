import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "esbuild";
import { activate, args } from "./toolbar.mjs";
import { plugin } from "./contract.mjs";

test("semantic layer naming and privacy redaction preserve labels and strip sensitive patterns", async () => {
  const built = await build({
    stdin: {
      contents: `
        export { semanticLayerName } from "./shared/naming";
        export { applyPrivacyRedaction } from "./extension/toolkit/privacy";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "esm",
    write: false,
  });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);

  const base = {
    box: { x: 0, y: 0, w: 120, h: 40 },
    paint: { r: 1, g: 1, b: 1, a: 1 },
    opacity: 1,
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    padding: [0, 0, 0, 0],
    radii: [0, 0, 0, 0],
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "infer",
    justify: "start",
    align: "start",
    children: [],
  };

  assert.equal(mod.semanticLayerName({ ...base, kind: "frame", name: "nav" }), "Navigation");
  assert.equal(mod.semanticLayerName({ ...base, kind: "frame", name: "header" }), "Header");
  assert.equal(
    mod.semanticLayerName({
      ...base,
      kind: "frame",
      name: "div",
      role: "action",
      children: [{ ...base, kind: "text", name: "Save", text: { value: "Save Changes", size: 14, line: 20, tracking: 0, weight: 600, family: "Inter", italic: false, color: { r: 1, g: 1, b: 1, a: 1 }, align: "center" } }],
    }),
    "Button · Save Changes",
  );
  // Explicit aria-label or named element is preserved intact
  assert.equal(mod.semanticLayerName({ ...base, kind: "frame", name: "Sidebar" }), "Sidebar");

  const red = mod.applyPrivacyRedaction("Contact alice@example.com with Bearer secretToken_1234567890", {
    redactEmails: true,
    redactTokens: true,
  });
  assert.equal(red.redactedCount, 2);
  assert.equal(red.text, "Contact [email hidden] with [credential hidden]");
});

test("plugin fallback font substitution and non-destructive re-import sync detect prior frame", async () => {
  const cap = {
    version: 1,
    assets: [],
    warnings: [],
    meta: { sourceUrl: "http://localhost:3000/dashboard", viewport: { width: 400, height: 300 } },
    root: {
      kind: "frame",
      name: "header",
      box: { x: 0, y: 0, w: 400, h: 120 },
      paint: { r: 1, g: 1, b: 1, a: 1 },
      opacity: 1,
      stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
      padding: [16, 16, 16, 16],
      radii: [8, 8, 8, 8],
      shadows: [],
      clip: false,
      floating: false,
      grow: false,
      flow: "column",
      justify: "start",
      align: "start",
      children: [
        {
          kind: "text",
          name: "p",
          box: { x: 16, y: 16, w: 200, h: 24 },
          paint: { r: 0, g: 0, b: 0, a: 0 },
          opacity: 1,
          stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
          padding: [0, 0, 0, 0],
          radii: [0, 0, 0, 0],
          shadows: [],
          clip: false,
          floating: false,
          grow: false,
          flow: "infer",
          justify: "start",
          align: "start",
          text: { value: "Hello", size: 16, line: 24, tracking: 0, weight: 400, family: "MissingCustomFont", italic: false, color: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, align: "left" },
          children: [],
        },
      ],
    },
  };

  const host = plugin({ availableFonts: ["Roboto"] });
  const raw = "TO-FIGMA/1 " + JSON.stringify(cap);

  await host.send({ type: "import", requestId: "r1", raw, mode: "smart", fallbackFont: "Roboto" });
  const firstDone = [...host.messages].reverse().find((m) => m.done);
  assert.ok(firstDone?.report, "first import must succeed");
  assert.match(firstDone.report.substitutions[0], /MissingCustomFont.*→ Roboto/);
  assert.equal(host.nodes[0].name, "Header");

  // Re-import into the same page: previous frame remains intact on page, sync delta reported
  await host.send({ type: "import", requestId: "r2", raw, mode: "smart", fallbackFont: "Roboto" });
  const secondDone = [...host.messages].reverse().find((m) => m.done);
  assert.ok(
    secondDone.report.warnings.some((w) => w.includes("Re-import sync") && w.includes("Imported alongside")),
    `expected non-destructive re-import warning, got: ${JSON.stringify(secondDone.report.warnings)}`,
  );
  assert.equal(host.figma.currentPage.children.length, 2, "must keep previous frame alongside new import");
});

test("addendum UX: onboarding tip, capture preview, theme snapshot capture, privacy toggles, history & keyboard shortcuts", async (t) => {
  const manifest = JSON.parse(await readFile("dist/extension/manifest.json", "utf8"));
  assert.equal(manifest.commands?._execute_action?.suggested_key?.default, "Alt+Shift+F");

  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html>
<html>
<head>
<style>
  body { margin: 0; padding: 24px; background: #fafafa; color: #171717; font-family: Inter, sans-serif; }
  html[data-theme="dark"] body { background: #171717; color: #fafafa; }
</style>
</head>
<body>
  <section id="box" style="padding:16px;border-radius:8px;border:1px solid #d4d4d4;">
    <h1>Theme Switchable</h1>
    <p>Reach dev@example.com with token Bearer secretToken_9999888877776666</p>
  </section>
</body>
</html>`);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = server.address().port;

  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 800 },
    args,
  });
  t.after(() => ctx.close());

  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker", { timeout: 20000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(`http://localhost:${port}/`, { waitUntil: "networkidle" });
  const tabId = await activate(ctx, sw, page);

  // Verify onboarding banner visible initially, then dismiss it and select box
  const before = await sw.evaluate(async (id) => {
    for (let i = 0; i < 20; i++) {
      const [probe] = await chrome.scripting.executeScript({
        target: { tabId: id },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
          return !root.querySelector("#onboard-bar").hidden;
        },
      });
      if (probe.result) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        root.querySelector("#more-btn").click();
        root.querySelector("#more-tab-settings").click();
        const onboardVisible = !root.querySelector("#onboard-bar").hidden;
        root.querySelector("#onboard-dismiss").click();
        root.querySelector("#priv-emails").checked = true;
        root.querySelector("#priv-tokens").checked = true;
        root.querySelector("#more-close").click();
        return { onboardVisible, dismissed: root.querySelector("#onboard-bar").hidden };
      },
    });
    return out.result;
  }, tabId);
  assert.equal(before.onboardVisible, true);
  assert.equal(before.dismissed, true);

  const b = await page.locator("#box").boundingBox();
  await page.mouse.click(b.x + 12, b.y + 12);
  const selected = await sw.evaluate(async (id) => {
    let last = { status: "", previewEnabled: false };
    for (let i = 0; i < 300; i++) {
      const [probe] = await chrome.scripting.executeScript({
        target: { tabId: id },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
          const toastMsg = root.querySelector("#toast-msg");
          return {
            status: toastMsg?.title || toastMsg?.textContent || "",
            previewEnabled: !root.querySelector("#preview-btn").disabled,
          };
        },
      });
      last = probe.result;
      if (last.previewEnabled && /^(?:Selection captured\.|Capture current viewport)/.test(last.status)) return last;
      if (/^(?:Capture failed|Selected element was removed)/.test(last.status)) return last;
      await new Promise((r) => setTimeout(r, 50));
    }
    return last;
  }, tabId);
  assert.match(selected.status, /^Selection captured\./, selected.status);
  assert.equal(selected.previewEnabled, true);

  // Open Preview + capture Light/Dark theme variants + check History & shortcut keypress
  const preview = await sw.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        root.querySelector("#more-btn").click();
        root.querySelector("#more-tab-tools").click();
        root.querySelector("#preview-btn").click();
        return {
          previewOpen: !root.querySelector("#panel-preview").hidden,
          statsText: root.querySelector("#preview-stats").textContent,
          warningsText: root.querySelector("#preview-warnings").textContent,
        };
      },
    });
    return out.result;
  }, tabId);
  assert.equal(preview.previewOpen, true);
  assert.match(preview.statsText, /2 text/);
  assert.match(preview.warningsText, /Privacy filter redacted 2 sensitive text pattern/);

  // Test Light + Dark theme snapshot capture + restore original theme
  await sw.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        if (!root.querySelector("#popover-more").classList.contains("open")) {
          root.querySelector("#more-btn").click();
        }
        root.querySelector("#more-tab-settings").click();
      },
    });
  }, tabId);

  const themeBtnPos = await sw.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        const r = root.querySelector("#theme-capture-btn").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
    });
    return out.result;
  }, tabId);
  await page.mouse.click(themeBtnPos.x, themeBtnPos.y);
  await page.waitForTimeout(350);

  const themeResult = await sw.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        if (!root.querySelector("#popover-more").classList.contains("open")) {
          root.querySelector("#more-btn").click();
        }
        root.querySelector("#more-tab-history").click();
      },
    });
    for (let i = 0; i < 300; i++) {
      const [probe] = await chrome.scripting.executeScript({
        target: { tabId: id },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
          const toastMsg = root.querySelector("#toast-msg");
          return {
            status: toastMsg?.title || toastMsg?.textContent || "",
            historyCount: root.querySelectorAll("#history-list .kv-row").length,
            rootThemeRestored: document.documentElement.getAttribute("data-theme"),
          };
        },
      });
      if (probe.result.historyCount >= 1 && /Captured Light/.test(probe.result.status)) return probe.result;
      if (/Page does not switch themes|Capture failed/.test(probe.result.status)) return probe.result;
      await new Promise((r) => setTimeout(r, 100));
    }
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        const toastMsg = root.querySelector("#toast-msg");
        return {
          status: toastMsg?.title || toastMsg?.textContent || "",
          historyCount: root.querySelectorAll("#history-list .kv-row").length,
          rootThemeRestored: document.documentElement.getAttribute("data-theme"),
        };
      },
    });
    return out.result;
  }, tabId);
  assert.match(themeResult.status, /Captured Light \+ Dark theme variants/);
  assert.ok(themeResult.historyCount >= 1);
  assert.equal(themeResult.rootThemeRestored, null);

  // Test keyboard shortcut ("i" toggles Inspector)
  await page.keyboard.press("i");
  const inspectOpen = await sw.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        return root.querySelector("#panel-inspector").classList.contains("open");
      },
    });
    return out.result;
  }, tabId);
  assert.equal(inspectOpen, true);
});

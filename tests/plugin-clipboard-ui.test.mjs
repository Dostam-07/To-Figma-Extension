import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "esbuild";
import { startAcceptanceApp } from "../scripts/acceptance.mjs";
import { plugin } from "./contract.mjs";

test("Clipboard tab immediately exposes Viewports, Extraction, Font fallback, Actions, and handles paste without auto-importing", async (t) => {
  const ui = await readFile("dist/plugin/ui.html", "utf8");
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  const manifest = JSON.parse(await readFile("dist/plugin/manifest.json", "utf8"));
  assert.equal("version" in manifest, false, "Figma plugin manifest must not contain a version field");

  const app = await startAcceptanceApp("127.0.0.1", 0);
  t.after(() => app.stop());

  const injected = (
    await build({
      stdin: {
        contents: 'export { capture } from "./extension/capture";',
        resolveDir: process.cwd(),
      },
      write: false,
      format: "iife",
      bundle: true,
      globalName: "cap",
    })
  ).outputFiles[0].text;

  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());

  const capPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const appUrl = app.url.replace("127.0.0.1", "localhost");
  await capPage.goto(appUrl);
  await capPage.evaluate(() =>
    Promise.all(Array.from(document.images, (i) => i.decode())),
  );
  await capPage.addScriptTag({ content: injected });

  const desktopCap = await capPage.evaluate(async () =>
    await cap.capture(document.body, new AbortController().signal, () => {}),
  );
  await capPage.setViewportSize({ width: 768, height: 1024 });
  await capPage.waitForTimeout(80);
  const tabletCap = await capPage.evaluate(async () =>
    await cap.capture(document.body, new AbortController().signal, () => {}),
  );
  await capPage.setViewportSize({ width: 390, height: 844 });
  await capPage.waitForTimeout(80);
  const mobileCap = await capPage.evaluate(async () =>
    await cap.capture(document.body, new AbortController().signal, () => {}),
  );

  const singleRaw = "TO-FIGMA/1 " + JSON.stringify(desktopCap);
  const multiBundle = {
    ...desktopCap,
    variants: [
      { label: "Desktop", viewport: { width: 1920, height: 1080 }, root: desktopCap.root, meta: desktopCap.meta },
      { label: "Tablet", viewport: { width: 768, height: 1024 }, root: tabletCap.root, meta: { ...tabletCap.meta, status: "truncated" } },
      { label: "Mobile", viewport: { width: 390, height: 844 }, root: mobileCap.root, meta: mobileCap.meta },
    ],
  };
  const multiRaw = "TO-FIGMA/1 " + JSON.stringify(multiBundle);

  const uiServer = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(ui);
  });
  await new Promise((r) => uiServer.listen(0, "127.0.0.1", r));
  t.after(() => {
    uiServer.close();
    uiServer.closeAllConnections();
  });

  const uiOrigin = `http://127.0.0.1:${uiServer.address().port}`;
  const page = await browser.newPage({ viewport: { width: 460, height: 820 } });
  await page.goto(`${uiOrigin}/ui.html`);
  await page.evaluate(() => {
    window.__posted = [];
    const orig = window.postMessage.bind(window);
    window.postMessage = (msg, target) => {
      if (msg?.pluginMessage) window.__posted.push(msg.pluginMessage);
      return orig(msg, target);
    };
  });

  // Clipboard is the first, default active tab immediately on load (without needing a tab click).
  assert.equal(await page.locator("#tab-clip").getAttribute("aria-selected"), "true");
  assert.equal(await page.locator(".tabs button").first().getAttribute("id"), "tab-clip");

  // Verify ALL Clipboard Input, Viewports, Extraction, Font Fallback, and Actions are immediately visible.
  for (const selector of [
    "#paste-box",
    "#bundle-open",
    "#clip-state-pill",
    "#clip-summary",
    'input.vp[value="Current"]',
    'input.vp[value="Desktop:1920:1080"]',
    'input.vp[value="Tablet:768:1024"]',
    'input.vp[value="Mobile:390:844"]',
    "#vp-custom",
    "#custom-w",
    "#custom-h",
    "#opt-frame",
    "#opt-full",
    "#opt-scroll",
    "#opt-al",
    "#opt-ds",
    "#opt-comp",
    "#opt-fallback-font",
    '.font-preset[data-font="Inter"]',
    '.font-preset[data-font="Roboto"]',
    '.font-preset[data-font="Segoe UI"]',
    "#clip-import",
    "#clip-cancel",
    "#clip-reset",
    "#about-meta",
  ]) {
    assert.equal(await page.locator(selector).isVisible(), true, `${selector} should be visible on Clipboard tab`);
  }

  assert.equal(await page.locator("#clip-quick-note").isVisible(), true, "Quick Copy paste-on-canvas note is visible on the Clipboard tab");
  assert.match(await page.locator("#clip-quick-note").innerText(), /Using Quick Copy\?\s+Paste directly on the Figma canvas, not here\./);
  assert.match(await page.locator("#paste-box").getAttribute("placeholder"), /Paste your capture here/);
  assert.equal(await page.locator("#recon-lang").evaluate((el) => el.closest("[hidden]") !== null), true, "reserved OCR language field stays hidden");
  assert.ok(!/Advanced Import|Waiting for Advanced Import|Design System Only Import/.test(ui), "old terminology is removed from plugin UI");
  assert.match(await page.locator("#opt-frame").locator("xpath=..").innerText(), /Reload page in a separate frame \(may reset unsaved state\)/);

  assert.equal(await page.locator("#clip-state-pill").textContent(), "Awaiting clipboard capture");
  assert.equal(await page.locator("#clip-import").isDisabled(), true);
  assert.equal(await page.locator("#clip-cancel").isDisabled(), true);
  assert.ok(!ui.includes("__VERSION__") && !ui.includes("__REVISION__"));
  assert.ok((await page.locator("#about-meta").textContent()).includes(pkg.version));

  // Verify clicking paste area focuses it.
  await page.locator("#bundle-open").focus();
  await page.locator("#paste-box").click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), "paste-box");

  // Pre-configure preferences BEFORE pasting to ensure they survive paste.
  await page.locator('input.vp[value="Current"]').uncheck();
  await page.locator('input.vp[value="Desktop:1920:1080"]').check();
  await page.locator('input.vp[value="Mobile:390:844"]').check();
  await page.locator("#opt-al").uncheck();
  await page.locator("#opt-ds").check();
  await page.locator("#opt-comp").check();
  await page.locator('.font-preset[data-font="Roboto"]').click();
  assert.equal(await page.locator("#opt-fallback-font").inputValue(), "Roboto");

  // Paste Quick Copy native Figma HTML -> explain direct canvas paste without failing silently.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/html", '<meta charset="utf-8"><span data-metadata="<!--(figmeta)abc(/figmeta)-->"></span>');
    document.querySelector("#paste-box").dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  });
  assert.equal(await page.locator("#clip-error").isVisible(), true);
  assert.match(await page.locator("#clip-error").textContent(), /Quick Copy/i);
  assert.match(await page.locator("#clip-error").textContent(), /canvas/i);
  assert.equal(await page.locator("#clip-import").isDisabled(), true);

  // Paste unsupported format -> Invalid capture format + actionable error.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "not a bundle");
    document.querySelector("#paste-box").dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  });
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Invalid capture format");
  assert.equal(await page.locator("#clip-error").isVisible(), true);
  assert.equal(await page.locator("#clip-import").isDisabled(), true);

  // Paste valid single-viewport Desktop capture -> MUST NOT auto-import AND MUST preserve preferences!
  const beforePasteCount = await page.evaluate(() => window.__posted.length);
  await page.evaluate((raw) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", raw);
    document.querySelector("#paste-box").dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, singleRaw);
  assert.equal(await page.evaluate(() => window.__posted.length), beforePasteCount, "Clipboard paste must not auto-import");

  // User preferences remained intact.
  assert.equal(await page.locator("#opt-al").isChecked(), false);
  assert.equal(await page.locator("#opt-ds").isChecked(), true);
  assert.equal(await page.locator("#opt-comp").isChecked(), true);
  assert.equal(await page.locator("#opt-fallback-font").inputValue(), "Roboto");

  // Mobile 390x844 was requested but bundle only captured Desktop 1920x1080 -> Missing viewport data warning!
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Missing viewport data");
  assert.equal(await page.locator("#clip-mismatch").isVisible(), true);
  assert.match(await page.locator("#clip-mismatch").textContent(), /Mobile \(390×844\)/);
  assert.match(await page.locator("#clip-summary").textContent(), new RegExp(appUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  // Unchecking uncaptured Mobile preference resolves mismatch -> Capture ready!
  await page.locator('input.vp[value="Mobile:390:844"]').uncheck();
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Capture ready");
  assert.equal(await page.locator("#clip-mismatch").isHidden(), true);
  assert.equal(await page.locator("#clip-import").isDisabled(), false);

  // Click Import -> sends settings from shared config.
  await page.locator("#clip-import").click();
  const sentClip = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(sentClip.type, "import");
  assert.equal(sentClip.mode, "fixed");
  assert.equal(sentClip.designSystem, true);
  assert.equal(sentClip.components, true);
  assert.equal(sentClip.fallbackFont, "Roboto");

  // Simulate Generating design system & Extracting components progress states + Cancel.
  await page.evaluate(({ ch, reqId }) => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { pluginMessage: { channel: ch, requestId: reqId, busy: true, status: "Generating design system tokens & styles…" } },
    }));
  }, { ch: sentClip.channel, reqId: sentClip.requestId });
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Generating design system");
  assert.equal(await page.locator("#clip-cancel").isDisabled(), false);

  await page.evaluate(({ ch, reqId }) => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { pluginMessage: { channel: ch, requestId: reqId, busy: true, status: "Extracting reusable components…" } },
    }));
  }, { ch: sentClip.channel, reqId: sentClip.requestId });
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Extracting components");

  await page.locator("#clip-cancel").click();
  const cancelMsg = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(cancelMsg.type, "cancel");
  await page.evaluate(({ ch, reqId }) => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { pluginMessage: { channel: ch, requestId: reqId, jobState: "cancelled", status: "Import cancelled." } },
    }));
  }, { ch: sentClip.channel, reqId: sentClip.requestId });
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Import cancelled");
  // Staged capture remains available for repeated import / retry after cancel!
  assert.equal(await page.locator("#clip-import").isDisabled(), false);

  // Change Auto Layout ON and click Import again (repeated import).
  await page.locator("#opt-al").check();
  await page.locator("#clip-import").click();
  const repeatedSent = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(repeatedSent.mode, "smart");

  await page.evaluate(({ channel, requestId }) => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { pluginMessage: {
        channel,
        requestId,
        confirmNeeded: true,
        estimate: { layers: 1450, estimatedVramBytes: 5242880, reasons: ["Large layer count"] },
        status: "Confirmation needed",
      } },
    }));
  }, repeatedSent);
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Confirmation needed");
  assert.ok(await page.locator("#risk-go").evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= innerHeight;
  }));
  await page.locator("#risk-go").click();
  assert.equal(await page.evaluate(() => window.__posted.at(-1).confirmed), true);

  // Complete repeated import.
  await page.evaluate(({ ch, reqId }) => {
    window.dispatchEvent(new MessageEvent("message", {
      data: {
        pluginMessage: {
          channel: ch,
          requestId: reqId,
          done: true,
          jobState: "completed",
          status: "Done",
          report: { layoutStatus: "structural-defects", viewports: ["Desktop"], scrolls: [] },
        },
      },
    }));
  }, { ch: repeatedSent.channel, reqId: repeatedSent.requestId });
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Imported with structural defects");
  assert.match(await page.locator("#clip-summary").textContent(), /Imported with structural defects/);
  assert.equal(await page.locator("#clip-import").isDisabled(), false);

  // Open multi-viewport saved bundle via Open bundle file -> uses exact same pipeline & preserves preferences!
  const beforeFileCount = await page.evaluate(() => window.__posted.length);
  await page.setInputFiles("#bundle-file", {
    name: "shikshagraha-multi.json",
    mimeType: "application/json",
    buffer: Buffer.from(multiRaw, "utf8"),
  });
  await page.locator("#clip-vp-list input").nth(2).waitFor();
  assert.equal(await page.evaluate(() => window.__posted.length), beforeFileCount, "Saved bundle must not auto-import");
  assert.equal(await page.locator("#opt-ds").isChecked(), true);
  assert.equal(await page.locator("#opt-fallback-font").inputValue(), "Roboto");
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Truncated capture ready");
  assert.equal(await page.locator("#clip-import").isDisabled(), false);
  await page.locator("#clip-vp-list input").nth(1).uncheck();
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Capture ready");
  await page.locator("#clip-import").click();
  const multiSent = await page.evaluate(() => window.__posted.at(-1));
  assert.deepEqual(multiSent.selectedViewportIndices, [0, 2]);
  assert.equal(multiSent.designSystem, true);
  assert.equal(multiSent.components, true);

  // Reset settings restores defaults cleanly.
  await page.evaluate(({ ch, reqId }) => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { pluginMessage: { channel: ch, requestId: reqId, done: true, jobState: "completed", status: "Done" } },
    }));
  }, { ch: multiSent.channel, reqId: multiSent.requestId });
  await page.locator("#clip-reset").click();
  assert.equal(await page.locator('input.vp[value="Current"]').isChecked(), true);
  assert.equal(await page.locator('input.vp[value="Desktop:1920:1080"]').isChecked(), false);
  assert.equal(await page.locator("#opt-al").isChecked(), true);
  assert.equal(await page.locator("#opt-ds").isChecked(), false);
  assert.equal(await page.locator("#opt-comp").isChecked(), false);
  assert.equal(await page.locator("#opt-fallback-font").inputValue(), "Inter");
});

test("Clipboard reconstruction settings produce corresponding Figma node, Auto Layout, style, component, and font differences", async (t) => {
  const injected = (
    await build({
      stdin: {
        contents: 'export { capture } from "./extension/capture";',
        resolveDir: process.cwd(),
      },
      write: false,
      format: "iife",
      bundle: true,
      globalName: "cap",
    })
  ).outputFiles[0].text;

  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const capPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await capPage.setContent(`
    <main style="display:flex;gap:16px;padding:24px;background:#f8fafc;font-family:'UnknownBrandFont',sans-serif">
      <article aria-label="Feature card" style="display:flex;flex-direction:column;gap:8px;padding:16px;background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;width:240px">
        <div style="font-size:18px;font-weight:700;color:#0f172a">Card Title</div>
        <div style="font-size:14px;color:#475569">Consistent repeated structure for component extraction.</div>
      </article>
      <article aria-label="Feature card" style="display:flex;flex-direction:column;gap:8px;padding:16px;background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;width:240px">
        <div style="font-size:18px;font-weight:700;color:#0f172a">Card Title</div>
        <div style="font-size:14px;color:#475569">Consistent repeated structure for component extraction.</div>
      </article>
    </main>
  `);
  await capPage.addScriptTag({ content: injected });
  const desktopCap = await capPage.evaluate(async () =>
    await cap.capture(document.querySelector("main"), new AbortController().signal, () => {}),
  );
  await capPage.setViewportSize({ width: 390, height: 844 });
  await capPage.waitForTimeout(50);
  const mobileCap = await capPage.evaluate(async () =>
    await cap.capture(document.querySelector("main"), new AbortController().signal, () => {}),
  );

  const multiBundle = {
    ...desktopCap,
    variants: [
      { label: "Desktop", viewport: { width: 1920, height: 1080 }, root: desktopCap.root, meta: desktopCap.meta },
      { label: "Mobile", viewport: { width: 390, height: 844 }, root: mobileCap.root, meta: mobileCap.meta },
    ],
  };
  const raw = "TO-FIGMA/1 " + JSON.stringify(multiBundle);

  // Configuration 1: Smart Auto Layout ON, Design System ON, Components ON, fallbackFont = Roboto, both viewports
  const { runInNewContext } = await import("node:vm");
  function makeCloneableFigma(availableFonts, { staleRemoval = false } = {}) {
    const base = plugin({ availableFonts });
    // Reuse contract harness but supply a full-property SceneNode.clone & createInstance for real component extraction.
    const cloneDeep = (src, asInstance = false) => {
      const dst = asInstance
        ? base.figma.createFrame()
        : src.type === "TEXT"
          ? base.figma.createText()
          : src.type === "RECTANGLE"
            ? base.figma.createRectangle()
            : base.figma.createFrame();
      if (dst.parent) dst.parent.children.splice(dst.parent.children.indexOf(dst), 1);
      dst.parent = null;
      dst.type = asInstance ? "INSTANCE" : src.type;
      for (const [k, v] of Object.entries(src)) {
        if (["id", "type", "parent", "children", "removed", "gridRowSizes", "gridColumnSizes", "_pluginData"].includes(k)) continue;
        if (Object.getOwnPropertyDescriptor(src, k)?.get) continue;
        if (typeof v !== "function") dst[k] = structuredClone(v);
      }
      dst.children = [];
      for (const c of src.children) dst.appendChild(cloneDeep(c, false));
      return dst;
    };
    const origCreateFrame = base.figma.createFrame;
    const origCreateText = base.figma.createText;
    const origCreateRect = base.figma.createRectangle;
    const ancestorRemoved = (n) => {
      let cur = n.parent;
      while (cur) {
        if (cur.removed) return true;
        cur = cur.parent;
      }
      return false;
    };
    const attach = (n) => {
      n.clone = () => cloneDeep(n, false);
      n.createInstance = () => cloneDeep(n, true);
      if (staleRemoval) {
        n.remove = () => {
          n.removed = true;
          const siblings = n.parent ? n.parent.children : base.figma.currentPage.children;
          const i = siblings.indexOf(n);
          if (i >= 0) siblings.splice(i, 1);
          // Deliberately leave descendants with removed=false, mirroring Figma's stale child handles.
        };
        for (const key of ["layoutSizingHorizontal", "layoutSizingVertical"]) {
          const desc = Object.getOwnPropertyDescriptor(n, key);
          const read = desc?.get ?? function () { return this["_" + key] ?? "FIXED"; };
          const write = desc?.set ?? function (v) { this["_" + key] = v; };
          Object.defineProperty(n, key, {
            configurable: true,
            enumerable: true,
            get() {
              if (!this.removed && ancestorRemoved(this)) {
                throw new Error('in get_y: The node with id "' + this.id + '" does not exist');
              }
              return read.call(this);
            },
            set: write,
          });
        }
      }
      return n;
    };
    base.figma.createFrame = () => attach(origCreateFrame());
    base.figma.createText = () => attach(origCreateText());
    base.figma.createRectangle = () => attach(origCreateRect());
    base.figma.createComponentFromNode = (node) => {
      node.type = "COMPONENT";
      node.clone = () => cloneDeep(node, false);
      node.createInstance = () => cloneDeep(node, true);
      return node;
    };
    const mainJs = readFile("dist/plugin/main.js", "utf8");
    return mainJs.then((code) => {
      runInNewContext(code, { figma: base.figma, __html__: "", setTimeout, console });
      return base;
    });
  }

  const pSmart = await makeCloneableFigma(["Inter", "Roboto"]);
  await pSmart.send({
    type: "import",
    requestId: "req-smart",
    raw,
    mode: "smart",
    designSystem: true,
    components: true,
    fallbackFont: "Roboto",
    selectedViewportIndices: [0, 1],
  });
  const resSmart = pSmart.messages.at(-1);
  assert.equal(resSmart.done, true, resSmart.status);
  assert.equal(pSmart.figma.currentPage.selection.length, 2);
  assert.ok(resSmart.report.layouts > 0, "Smart Auto Layout should create native Auto Layout containers");
  assert.ok(resSmart.report.stylesCreated > 0 || resSmart.report.variablesCreated > 0, "Design system should create styles or variables");
  assert.ok(resSmart.report.componentsCreated > 0, `Expected componentsCreated > 0, got warnings=${JSON.stringify(resSmart.report.warnings)}`);
  assert.ok(resSmart.report.instancesCreated > 0, "Repeated Feature cards should produce instances");
  const smartText = pSmart.nodes.find((n) => n.type === "TEXT");
  assert.equal(smartText.fontName.family, "Roboto", "Selected fallback font Roboto should be used");

  // Configuration 2: Smart Auto Layout OFF (fixed), Design System OFF, Components OFF, fallbackFont = Inter, only viewport [1]
  const pFixed = await makeCloneableFigma(["Inter", "Roboto"]);
  await pFixed.send({
    type: "import",
    requestId: "req-fixed",
    raw,
    mode: "fixed",
    designSystem: false,
    components: false,
    fallbackFont: "Inter",
    selectedViewportIndices: [1],
  });
  const resFixed = pFixed.messages.at(-1);
  assert.equal(resFixed.done, true, resFixed.status);
  assert.equal(pFixed.figma.currentPage.selection.length, 1);
  assert.match(pFixed.figma.currentPage.selection[0].name, /Mobile/);
  assert.equal(resFixed.report.layouts, 0, "Measured/Fixed mode must disable Auto Layout containers");
  assert.equal(resFixed.report.stylesCreated, 0);
  assert.equal(resFixed.report.variablesCreated, 0);
  assert.equal(resFixed.report.componentsCreated, 0);
  const fixedText = pFixed.nodes.find((n) => n.type === "TEXT");
  assert.equal(fixedText.fontName.family, "Inter");

  // Configuration 3: component extraction when removed ancestors leave stale child handles
  // that throw Figma's "node does not exist" error on geometry reads. Import must still complete.
  const pStale = await makeCloneableFigma(["Inter", "Roboto"], { staleRemoval: true });
  await pStale.send({
    type: "import",
    requestId: "req-stale",
    raw,
    mode: "smart",
    designSystem: true,
    components: true,
    fallbackFont: "Roboto",
    selectedViewportIndices: [0, 1],
  });
  const resStale = pStale.messages.at(-1);
  assert.equal(resStale.done, true, resStale.status);
  assert.equal(resStale.jobState, "completed", resStale.status);
  assert.equal(resStale.report.componentsCreated, resSmart.report.componentsCreated);
  assert.ok(
    !resStale.report.warnings.some((w) => /Component extraction stopped early|Layout audit skipped/.test(w)),
    `Stale child handles should be skipped per group, not abort extraction: ${JSON.stringify(resStale.report.warnings)}`,
  );

  // Configuration 4: Design System Only with tokens/styles must leave zero page layers.
  const pDsTokens = await makeCloneableFigma(["Inter", "Roboto"]);
  await pDsTokens.send({
    type: "import-ds",
    requestId: "req-ds-tokens",
    raw,
    options: { designSystem: true, components: false },
  });
  const resDsTokens = pDsTokens.messages.at(-1);
  assert.equal(resDsTokens.done, true, resDsTokens.status);
  assert.equal(resDsTokens.jobState, "completed", resDsTokens.status);
  assert.equal(
    pDsTokens.figma.currentPage.children.length,
    0,
    "Design System Only with tokens only must remove temporary layout frames and leave zero page layers",
  );

  // Configuration 5: Design System Only with components keeps only component masters on the page.
  const pDsComponents = await makeCloneableFigma(["Inter", "Roboto"]);
  await pDsComponents.send({
    type: "import-ds",
    requestId: "req-ds-comps",
    raw,
    options: { designSystem: true, components: true },
  });
  const resDsComponents = pDsComponents.messages.at(-1);
  assert.equal(resDsComponents.done, true, resDsComponents.status);
  assert.equal(resDsComponents.jobState, "completed", resDsComponents.status);
  assert.ok(resDsComponents.report.componentsCreated > 0, "Expected components in Design System Only mode");
  const topLevel = pDsComponents.figma.currentPage.children;
  assert.ok(topLevel.length > 0, "Expected component masters on the page");
  assert.ok(
    topLevel.every((node) => node.type === "COMPONENT"),
    `Expected only component masters at page top level, got ${topLevel.map((n) => n.type).join(", ")}`,
  );
  assert.ok(
    topLevel.every((node) => node.parent === pDsComponents.figma.currentPage),
    "Component masters should be appended to the current page",
  );
  assert.ok(
    !resDsComponents.status.startsWith("·"),
    `Design System summary must not start with a dangling separator: ${resDsComponents.status.split("\n")[0]}`,
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";
import { activate, args } from "./toolbar.mjs";

const PAGE = `<!doctype html>
<html>
<head>
<style>
  body { margin: 0; padding: 32px; font-family: Inter, sans-serif; color: #171717; background: #fff; }
  #hero { width: 420px; padding: 20px; border: 1px solid #ddd; border-radius: 12px; font-family: Comfortaa, Inter, sans-serif; }
  h1 { margin: 0 0 8px; font-size: 24px; }
  p { margin: 0; font-size: 14px; color: #525252; }
</style>
</head>
<body>
  <main id="hero">
    <h1>Capture menu text check</h1>
    <p>Quick Copy must include editable text by default.</p>
  </main>
</body>
</html>`;

async function startPage() {
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(PAGE);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, port: server.address().port };
}

test("Figma logo capture menu selects page or component, switches devices and keeps Quick Copy text visible", async (t) => {
  const { server, port } = await startPage();
  t.after(() => server.close());
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1280, height: 800 },
    args,
  });
  t.after(() => ctx.close());
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker", { timeout: 20000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(`http://localhost:${port}/`, { waitUntil: "networkidle" });
  const tabId = await activate(ctx, sw, page);

  const run = (body) =>
    sw.evaluate(
      async ([id, source]) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId: id },
          func: new Function(
            `const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));\n${source}`,
          ),
        });
        return out.result;
      },
      [tabId, body],
    );

  // First-run coach bar is closed so it cannot cover the dock or menu.
  await run(`
    root.querySelector("#onboard-dismiss").click();
    root.querySelector("#toast").classList.remove("open");
    return true;
  `);

  // The Figma logo opens one capture chooser with page/component and device controls.
  const opened = await run(`
    root.querySelector("#dock-brand").click();
    return {
      open: root.querySelector("#popover-capture").classList.contains("open"),
      expanded: root.querySelector("#dock-brand").getAttribute("aria-expanded"),
      summary: root.querySelector("#capture-menu-summary").textContent,
      pagePressed: root.querySelector("#capture-page").getAttribute("aria-pressed"),
      componentPressed: root.querySelector("#capture-component").getAttribute("aria-pressed"),
      currentPressed: root.querySelector("#device-current").getAttribute("aria-pressed"),
      goLabel: root.querySelector("#capture-menu-go").textContent,
      goDisabled: root.querySelector("#capture-menu-go").disabled,
      devices: ["#device-desktop", "#device-tablet", "#device-mobile"].map((s) => ({
        id: s,
        text: root.querySelector(s).textContent.replace(/\\s+/g, " ").trim(),
      })),
    };
  `);
  assert.equal(opened.open, true);
  assert.equal(opened.expanded, "true");
  assert.equal(opened.summary, "Nothing selected · Current viewport");
  assert.equal(opened.pagePressed, "false");
  assert.equal(opened.componentPressed, "false");
  assert.equal(opened.currentPressed, "true");
  assert.equal(opened.goLabel, "Select an element first");
  assert.equal(opened.goDisabled, true);
  assert.match(opened.devices[0].text, /Desktop\s*1920/);
  assert.match(opened.devices[1].text, /Tablet\s*768/);
  assert.match(opened.devices[2].text, /Mobile\s*390/);

  // Capture page works immediately without picking a component first.
  const pageChoice = await run(`
    root.querySelector("#capture-page").click();
    return {
      pagePressed: root.querySelector("#capture-page").getAttribute("aria-pressed"),
      summary: root.querySelector("#capture-menu-summary").textContent,
      copyLabel: root.querySelector("#copy-primary span").textContent,
      goLabel: root.querySelector("#capture-menu-go").textContent,
      goDisabled: root.querySelector("#capture-menu-go").disabled,
      status: root.querySelector("#dock-status").textContent,
    };
  `);
  assert.equal(pageChoice.pagePressed, "true");
  assert.equal(pageChoice.summary, "Full page · Current viewport");
  assert.equal(pageChoice.copyLabel, "Quick Copy · Full page");
  assert.equal(pageChoice.goLabel, "Quick Copy · Full page");
  assert.equal(pageChoice.goDisabled, false);
  assert.match(pageChoice.status, /Selected: Full page/);

  // Device switches set one explicit screen size and update the existing Sizes panel too.
  const devices = await run(`
    const read = () => ({
      summary: root.querySelector("#capture-menu-summary").textContent,
      detail: root.querySelector("#capture-device-summary").textContent,
      desktop: root.querySelector("#device-desktop").getAttribute("aria-checked"),
      tablet: root.querySelector("#device-tablet").getAttribute("aria-checked"),
      mobile: root.querySelector("#device-mobile").getAttribute("aria-checked"),
      current: root.querySelector("#device-current").getAttribute("aria-pressed"),
      checked: Array.from(root.querySelectorAll("#vp-grid [data-vp]")).filter((i) => i.checked).map((i) => i.dataset.vp),
    });
    root.querySelector("#device-desktop").click();
    const desktop = read();
    root.querySelector("#device-tablet").click();
    const tablet = read();
    root.querySelector("#device-mobile").click();
    const mobile = read();
    root.querySelector("#device-current").click();
    const current = read();
    return { desktop, tablet, mobile, current };
  `);
  assert.deepEqual(devices.desktop.checked, ["desktop"]);
  assert.equal(devices.desktop.desktop, "true");
  assert.equal(devices.desktop.tablet, "false");
  assert.equal(devices.desktop.summary, "Full page · Desktop / Web · 1920 × 1080");
  assert.equal(devices.desktop.detail, "Desktop / Web · 1920×1080");
  assert.deepEqual(devices.tablet.checked, ["tablet-portrait"]);
  assert.equal(devices.tablet.tablet, "true");
  assert.equal(devices.tablet.summary, "Full page · Tablet portrait · 768 × 1024");
  assert.equal(devices.tablet.detail, "Tablet portrait · 768×1024");
  assert.deepEqual(devices.mobile.checked, ["mobile"]);
  assert.equal(devices.mobile.mobile, "true");
  assert.equal(devices.mobile.summary, "Full page · Mobile · 390 × 844");
  assert.equal(devices.mobile.detail, "Mobile · 390×844");
  assert.deepEqual(devices.current.checked, ["current"]);
  assert.equal(devices.current.current, "true");

  // Let the full-page selection capture settle, then press the menu's own copy action.
  await page.waitForTimeout(700);
  const goPoint = await run(`
    const button = root.querySelector("#capture-menu-go");
    const r = button.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: button.textContent, disabled: button.disabled };
  `);
  assert.equal(goPoint.disabled, false);
  const copyWindow = ctx.waitForEvent("page", { timeout: 30000 });
  await page.mouse.click(goPoint.x, goPoint.y);
  const popup = await copyWindow;
  const closed = popup.waitForEvent("close", { timeout: 30000 });
  await popup.locator("button:enabled").click();
  await closed;
  await page.bringToFront();
  for (let i = 0; i < 150; i++) {
    const status = await run(`
      return root.querySelector("#toast-msg").title || root.querySelector("#toast-msg").textContent || "";
    `);
    if (/Copied/.test(status)) break;
    await page.waitForTimeout(100);
  }
  const quickClipHtml = await page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      if (item.types.includes("text/html")) return await (await item.getType("text/html")).text();
    }
    return "";
  });
  assert.ok(quickClipHtml.includes("data-buffer="), "menu capture must write native Figma HTML payload");
  const decoded = decodeFigmaData(parseClipboardHtml(quickClipHtml).fig);
  const texts = decoded.message.nodeChanges.filter((n) => n.type === "TEXT");
  assert.ok(texts.length >= 2, `expected editable text nodes, got ${texts.length}`);
  assert.deepEqual(
    texts.map((t) => t.textData?.characters),
    ["Capture menu text check", "Quick Copy must include editable text by default."],
  );
  assert.ok(
    texts.every((t) => t.fontName?.family === "Arial"),
    `Quick Copy defaults to Arial so Figma does not hide text behind missing fonts: ${JSON.stringify(texts.map((t) => t.fontName))}`,
  );
  assert.ok(
    texts.some((t) => t.fontName?.style === "Bold" && t.fontName?.postscript === "Arial-BoldMT"),
    "heading is Arial Bold with the PostScript name Figma Desktop resolves",
  );
  assert.ok(
    texts.some((t) => t.fontName?.style === "Regular" && t.fontName?.postscript === "ArialMT"),
    "body is Arial Regular with the PostScript name Figma Desktop resolves",
  );

  // Capture component closes the menu into Select mode; the next page click chooses the component.
  const componentChoice = await run(`
    root.querySelector("#dock-brand").click();
    root.querySelector("#capture-component").click();
    const toast = root.querySelector("#toast-msg");
    return {
      menuOpen: root.querySelector("#popover-capture").classList.contains("open"),
      selectPressed: root.querySelector("#tool-select").getAttribute("aria-pressed"),
      toast: toast.title || toast.textContent || "",
    };
  `);
  assert.equal(componentChoice.menuOpen, false);
  assert.equal(componentChoice.selectPressed, "true");
  assert.match(componentChoice.toast, /Select mode active/);
  const box = await page.locator("#hero").boundingBox();
  await page.mouse.click(box.x + 12, box.y + 12);
  await page.waitForTimeout(700);
  const afterSelect = await run(`
    root.querySelector("#dock-brand").click();
    return {
      copyLabel: root.querySelector("#copy-primary span").textContent,
      componentPressed: root.querySelector("#capture-component").getAttribute("aria-pressed"),
      summary: root.querySelector("#capture-menu-summary").textContent,
      sub: root.querySelector("#capture-component-sub").textContent,
      goLabel: root.querySelector("#capture-menu-go").textContent,
      goDisabled: root.querySelector("#capture-menu-go").disabled,
      status: root.querySelector("#dock-status").textContent,
    };
  `);
  assert.equal(afterSelect.copyLabel, "Quick Copy · Component");
  assert.equal(afterSelect.componentPressed, "true");
  assert.match(afterSelect.summary, /^Component · Current viewport$/);
  assert.match(afterSelect.sub, /^Selected: /);
  assert.equal(afterSelect.goLabel, "Quick Copy · Component");
  assert.equal(afterSelect.goDisabled, false);
  assert.match(afterSelect.status, /Selected: Main/);
});

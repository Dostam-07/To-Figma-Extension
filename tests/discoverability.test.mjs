import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { activate, args } from "./toolbar.mjs";
import { openPicker } from "./viewport-host.mjs";

const PAGE = `<!doctype html>
<html>
<head>
<style>
  body { margin: 0; padding: 32px; font-family: Inter, sans-serif; color: #171717; background: #fff; }
  #hero { width: 420px; padding: 20px; border: 1px solid #ddd; border-radius: 12px; }
  h1 { margin: 0 0 8px; font-size: 24px; }
  p { margin: 0; font-size: 14px; }
</style>
</head>
<body>
  <main id="hero">
    <h1>Discoverable dock</h1>
    <p>Clicking this card selects it; it must never copy the page.</p>
  </main>
  <label>Page input <input id="page-input" value=""></label>
  <div id="page-editor" contenteditable="true">Editable page region</div>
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

test("first-run dock exposes labelled tools, focus tooltips, coach marks, and selecting never copies", async (t) => {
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
  let tabId = await activate(ctx, sw, page);

  const readRoot = (func, arg) =>
    sw.evaluate(
      async ([id, fnSource, payload]) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId: id },
          args: [payload],
          func: new Function("payload", `const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));\n${fnSource}`),
        });
        return out.result;
      },
      [tabId, func, arg ?? null],
    );

  // Wait for the first-run onboarding region to become visible.
  for (let i = 0; i < 60; i++) {
    const visible = await readRoot("return !root.querySelector('#onboard-bar').hidden;");
    if (visible) break;
    await page.waitForTimeout(50);
  }

  const initial = await readRoot(`
    const dock = root.querySelector("#to-figma-dock");
    const buttons = Array.from(dock.querySelectorAll("button"));
    const tip = root.querySelector("#dock-tooltip");
    const inspect = root.querySelector("#inspect");
    const brand = root.querySelector("#dock-brand");
    inspect.focus();
    const tipShown = tip.style.display === "block" ? tip.textContent : "";
    inspect.blur();
    const tipHiddenAfterBlur = tip.style.display === "none";
    const beforePopovers = Array.from(root.querySelectorAll(".popover.open")).length;
    brand.click();
    const afterBrandClick = Array.from(root.querySelectorAll(".popover.open")).length;
    const captureMenuOpen = root.querySelector("#popover-capture").classList.contains("open");
    const brandExpanded = brand.getAttribute("aria-expanded");
    root.querySelector("#capture-menu-close").click();
    const afterMenuClose = Array.from(root.querySelectorAll(".popover.open")).length;
    return {
      toolTexts: buttons.map((b) => (b.textContent || "").replace(/\\s+/g, " ").trim()).filter(Boolean),
      ariaLabels: buttons.map((b) => b.getAttribute("aria-label")).filter(Boolean),
      brandTag: brand.tagName,
      brandAriaHidden: brand.getAttribute("aria-hidden"),
      brandRole: brand.getAttribute("role"),
      brandLabel: brand.getAttribute("aria-label"),
      brandHaspopup: brand.getAttribute("aria-haspopup"),
      captureMenuOpen,
      brandExpanded,
      afterMenuClose,
      gripRole: root.querySelector("#dock-grip").getAttribute("role"),
      gripLabel: root.querySelector("#dock-grip").getAttribute("aria-label"),
      gripTabIndex: root.querySelector("#dock-grip").tabIndex,
      gripTip: root.querySelector("#dock-grip").dataset.tip,
      tipShown,
      tipHiddenAfterBlur,
      initialTipHidden: beforePopovers === 0,
      onboardVisible: !root.querySelector("#onboard-bar").hidden,
      coachText: root.querySelector("#onboard-bar .coach-steps").textContent.replace(/\\s+/g, " ").trim(),
      legacyBars: [!!root.querySelector("#capture-bar"), !!root.querySelector("#capture-device")],
      statusText: root.querySelector("#dock-status").textContent,
      copyLabel: root.querySelector("#copy-primary span").textContent,
      copyDisabled: root.querySelector("#copy-primary").disabled,
    };
  `);

  for (const label of ["Select", "Inspect", "Measure", "Colors", "Sizes", "Assets"]) {
    assert.ok(initial.toolTexts.includes(label), `visible dock label missing: ${label}`);
  }
  assert.ok(initial.toolTexts.some((t) => /Quick Copy · Component/.test(t)));
  assert.ok(initial.ariaLabels.includes("Inspect styles"));
  assert.ok(initial.ariaLabels.includes("Select element"));
  assert.ok(initial.ariaLabels.includes("Capture page or component"));
  assert.equal(initial.brandTag, "BUTTON");
  assert.equal(initial.brandAriaHidden, null);
  assert.equal(initial.brandRole, null);
  assert.equal(initial.brandLabel, "Capture page or component");
  assert.equal(initial.brandHaspopup, "dialog");
  assert.equal(initial.captureMenuOpen, true, "the Figma logo opens the capture menu");
  assert.equal(initial.brandExpanded, "true");
  assert.equal(initial.afterMenuClose, 0, "the capture menu closes cleanly");
  assert.equal(initial.gripRole, "button");
  assert.equal(initial.gripLabel, "Drag toolbar");
  assert.equal(initial.gripTabIndex, 0);
  assert.match(initial.gripTip, /Drag toolbar/);
  assert.match(initial.tipShown, /Inspect styles \(I\)/, "focus shows the dock tooltip");
  assert.equal(initial.tipHiddenAfterBlur, true);
  assert.equal(initial.initialTipHidden, true);
  assert.equal(initial.onboardVisible, true);
  assert.match(initial.coachText, /1.*Pick page or component.*2.*Choose Quick Copy or Copy to Figma.*3.*Paste in Figma/);
  assert.deepEqual(initial.legacyBars, [false, false], "legacy capture bars stay removed");
  assert.match(initial.statusText, /Quick Copy, then Ctrl\/Cmd\+V in Figma/);
  assert.equal(initial.copyLabel, "Quick Copy · Component");
  assert.equal(initial.copyDisabled, true, "Component copy is disabled until something is selected");

  // Narrow windows collapse labels instead of pushing controls inside the dock off-screen.
  await page.setViewportSize({ width: 758, height: 600 });
  await page.waitForTimeout(120);
  const narrow = await readRoot(`
    const dock = root.querySelector("#to-figma-dock").getBoundingClientRect();
    const more = root.querySelector("#more-btn").getBoundingClientRect();
    return {
      dockRight: dock.right,
      dockLeft: dock.left,
      moreRight: more.right,
      moreLeft: more.left,
      width: window.innerWidth,
      selectLabelDisplay: getComputedStyle(root.querySelector("#tool-select span")).display,
      selectAria: root.querySelector("#tool-select").getAttribute("aria-label"),
    };
  `);
  assert.ok(narrow.dockLeft >= 8 && narrow.dockRight <= narrow.width - 8, `dock stays inside narrow viewport: ${JSON.stringify(narrow)}`);
  assert.ok(narrow.moreRight <= narrow.width - 8, "More button remains clickable inside the narrow viewport");
  assert.equal(narrow.selectLabelDisplay, "none", "compact width collapses tool labels");
  assert.equal(narrow.selectAria, "Select element", "icon-only tools keep accessible names");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(120);

  // Dismissing onboarding persists across a fresh picker mount; How it works reopens it.
  const dismissed = await readRoot(`
    root.querySelector("#onboard-dismiss").click();
    root.querySelector("#exit").click();
    return true;
  `);
  assert.equal(dismissed, true);
  await page.waitForFunction(() => !document.querySelector("[data-to-figma-overlay]"));
  await page.waitForTimeout(100);
  const storage = await sw.evaluate(() => chrome.storage.local.get(null));
  assert.ok(
    Object.entries(storage).some(([key, value]) => /onboard/i.test(key) && value === true),
    `dismissal should persist an onboarding-seen flag, got keys: ${Object.keys(storage).join(", ")}`,
  );
  tabId = await activate(ctx, sw, page);
  await page.waitForTimeout(150);
  const reopened = await readRoot(`
    const hiddenAfterRemount = root.querySelector("#onboard-bar").hidden;
    root.querySelector("#more-btn").click();
    root.querySelector("#how-it-works-btn").click();
    return {
      hiddenAfterRemount,
      visibleViaHowItWorks: !root.querySelector("#onboard-bar").hidden,
      moreClosed: !root.querySelector("#popover-more").classList.contains("open"),
    };
  `);
  assert.equal(reopened.hiddenAfterRemount, true, "dismissed coach marks stay hidden on the next mount");
  assert.equal(reopened.visibleViaHowItWorks, true, "How it works reopens coach marks");
  assert.equal(reopened.moreClosed, true);

  // Selecting an element updates state and toast without touching the clipboard.
  await page.evaluate(() => navigator.clipboard.writeText("sentinel-clipboard-value"));
  const box = await page.locator("#hero").boundingBox();
  await page.mouse.click(box.x + 12, box.y + 12);
  await page.waitForTimeout(450);
  const afterSelect = await readRoot(`
    const toast = root.querySelector("#toast-msg");
    return {
      copyLabel: root.querySelector("#copy-primary span").textContent,
      copyDisabled: root.querySelector("#copy-primary").disabled,
      status: root.querySelector("#dock-status").textContent,
      toast: toast.title || toast.textContent || "",
    };
  `);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(clipboard, "sentinel-clipboard-value", "selecting an element must not write to the clipboard");
  assert.equal(afterSelect.copyLabel, "Quick Copy · Component");
  assert.equal(afterSelect.copyDisabled, false);
  assert.match(afterSelect.status, /Selected: Main · \d+×\d+/);
  assert.ok(!/Copied/i.test(afterSelect.toast), `selection toast must not imply a copy: ${afterSelect.toast}`);

  // Single-key shortcuts stay inert while the user types in an input or editable region.
  await readRoot(`
    for (const id of ["#popover-copy", "#popover-colors", "#panel-inspector", "#popover-responsive"]) {
      root.querySelector(id).classList.remove("open");
    }
    return true;
  `);
  await page.locator("#page-input").focus();
  await page.keyboard.type("viqmc");
  const afterInputTyping = await readRoot(`
    return {
      inspectorOpen: root.querySelector("#panel-inspector").classList.contains("open"),
      colorsOpen: root.querySelector("#popover-colors").classList.contains("open"),
      responsiveOpen: root.querySelector("#popover-responsive").classList.contains("open"),
      copyOpen: root.querySelector("#popover-copy").classList.contains("open"),
      toast: (() => { const t = root.querySelector("#toast-msg"); return t.title || t.textContent || ""; })(),
    };
  `);
  assert.equal(await page.locator("#page-input").inputValue(), "viqmc");
  assert.equal(afterInputTyping.inspectorOpen, false);
  assert.equal(afterInputTyping.colorsOpen, false);
  assert.equal(afterInputTyping.responsiveOpen, false);
  assert.equal(afterInputTyping.copyOpen, false);
  assert.ok(!/Copied/i.test(afterInputTyping.toast));
  await page.locator("#page-editor").evaluate((el) => el.focus());
  await page.keyboard.type("imq");
  assert.match(await page.locator("#page-editor").innerText(), /imq[\s\S]*Editable page region/);
  const afterEditorTyping = await readRoot(`
    return {
      inspectorOpen: root.querySelector("#panel-inspector").classList.contains("open"),
      measurePressed: root.querySelector("#tool-measure").getAttribute("aria-pressed"),
      copyOpen: root.querySelector("#popover-copy").classList.contains("open"),
    };
  `);
  assert.equal(afterEditorTyping.inspectorOpen, false);
  assert.equal(afterEditorTyping.measurePressed, "false");
  assert.equal(afterEditorTyping.copyOpen, false);
});

test("Copy panel exposes scope, route, budget estimate and resets scope when an element is selected", async (t) => {
  const { server, port } = await startPage();
  t.after(() => server.close());
  const host = await openPicker("chromium", `http://localhost:${port}/`);
  t.after(async () => {
    await host.ctx.close();
  });
  const { page, worker, tabId } = host;
  const run = (source) =>
    worker.evaluate(
      async ([id, body]) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId: id },
          func: new Function(`const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));\n${body}`),
        });
        return out.result;
      },
      [tabId, source],
    );

  const initial = await run(`
    root.querySelector("#copy-chevron").click();
    return {
      open: root.querySelector("#popover-copy").classList.contains("open"),
      scopes: Array.from(root.querySelectorAll(".scope-tabs button")).map((b) => b.textContent.trim()),
      elementDisabled: root.querySelector("#scope-element").disabled,
      elementChecked: root.querySelector("#scope-element").getAttribute("aria-checked"),
      routeQuick: root.querySelector("#mode-quick").getAttribute("aria-checked"),
      quickSelected: root.querySelector("#route-card-quick").dataset.selected,
      advHidden: root.querySelector("#adv-sub").hidden,
      quickHidden: root.querySelector("#quick-sub").hidden,
      status: root.querySelector("#copy-panel-status").textContent,
      goLabel: root.querySelector("#copy-panel-go").textContent,
    };
  `);
  assert.equal(initial.open, true);
  assert.deepEqual(initial.scopes, ["Component", "Full page", "Visible area"]);
  assert.equal(initial.elementDisabled, true);
  assert.equal(initial.elementChecked, "true");
  assert.equal(initial.routeQuick, "true");
  assert.equal(initial.quickSelected, "true");
  assert.equal(initial.advHidden, true);
  assert.equal(initial.quickHidden, false);
  assert.match(initial.status, /Click an element on the page to copy a component/);
  assert.equal(initial.goLabel, "Quick Copy · Component");

  const full = await run(`
    root.querySelector("#scope-full").click();
    return {
      label: root.querySelector("#copy-primary span").textContent,
      go: root.querySelector("#copy-panel-go").textContent,
      fullChecked: root.querySelector("#scope-full").getAttribute("aria-checked"),
      hint: root.querySelector("#copy-scope-hint").textContent,
      budgetHidden: root.querySelector("#quick-budget-note").hidden,
      budgetText: root.querySelector("#quick-budget-text").textContent,
      quickHidden: root.querySelector("#quick-sub").hidden,
    };
  `);
  assert.equal(full.label, "Quick Copy · Full page");
  assert.equal(full.go, "Quick Copy · Full page");
  assert.equal(full.fullChecked, "true");
  assert.match(full.hint, /Entire scrollable page will be captured/);
  assert.equal(full.budgetHidden, false, "Full page shows the upfront Quick Copy estimate");
  assert.match(full.budgetText, /Full page estimate: ~\d+ elements · ~/);
  assert.equal(full.quickHidden, false);

  const visible = await run(`
    root.querySelector("#scope-visible").click();
    return {
      label: root.querySelector("#copy-primary span").textContent,
      hint: root.querySelector("#copy-scope-hint").textContent,
      budgetHidden: root.querySelector("#quick-budget-note").hidden,
    };
  `);
  assert.equal(visible.label, "Quick Copy · Visible area");
  assert.match(visible.hint, /Current viewport \(1280×800\) will be captured/);
  assert.equal(visible.budgetHidden, true);

  const plugin = await run(`
    root.querySelector("#mode-plugin").click();
    const state = {
      label: root.querySelector("#copy-primary span").textContent,
      quickChecked: root.querySelector("#mode-quick").getAttribute("aria-checked"),
      pluginChecked: root.querySelector("#mode-plugin").getAttribute("aria-checked"),
      quickSelected: root.querySelector("#route-card-quick").dataset.selected,
      pluginSelected: root.querySelector("#route-card-plugin").dataset.selected,
      quickHidden: root.querySelector("#quick-sub").hidden,
      advHidden: root.querySelector("#adv-sub").hidden,
      saveText: root.querySelector("#download").textContent.trim(),
      status: root.querySelector("#copy-panel-status").textContent,
    };
    root.querySelector("#copy-pop-close").click();
    return state;
  `);
  assert.equal(plugin.label, "Copy to Figma · Visible area");
  assert.equal(plugin.quickChecked, "false");
  assert.equal(plugin.pluginChecked, "true");
  assert.equal(plugin.quickSelected, "false");
  assert.equal(plugin.pluginSelected, "true");
  assert.equal(plugin.quickHidden, true);
  assert.equal(plugin.advHidden, false);
  assert.match(plugin.saveText, /Save as file/);
  assert.match(plugin.status, /Creates a structured bundle for the To Figma plugin/);

  const box = await page.locator("#hero").boundingBox();
  await page.mouse.click(box.x + 12, box.y + 12);
  await page.waitForTimeout(400);
  const afterClick = await run(`
    root.querySelector("#copy-chevron").click();
    return {
      label: root.querySelector("#copy-primary span").textContent,
      elementChecked: root.querySelector("#scope-element").getAttribute("aria-checked"),
      elementDisabled: root.querySelector("#scope-element").disabled,
      hint: root.querySelector("#copy-scope-hint").textContent,
      pluginChecked: root.querySelector("#mode-plugin").getAttribute("aria-checked"),
    };
  `);
  assert.equal(afterClick.elementChecked, "true", "selecting an element resets the copy scope to Component");
  assert.equal(afterClick.elementDisabled, false);
  assert.match(afterClick.hint, /^Component: Main \(\d+×\d+\)/);
  assert.equal(afterClick.label, "Copy to Figma · Component");
  assert.equal(afterClick.pluginChecked, "true", "the chosen route preference is preserved");
});

import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

async function loadCopyCta() {
  const res = await build({
    entryPoints: ["shared/copy-cta.ts"],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
  });
  const module = { exports: {} };
  runInNewContext(res.outputFiles[0].text, { module, exports: module.exports, require });
  return module.exports;
}

const base = {
  route: "quick",
  scope: "element",
  viewportCount: 1,
  hasSelection: true,
  state: "idle",
  capturedCount: 0,
  activeIndex: 1,
  failedLabels: [],
  hasBundle: false,
};

test("copy CTA table covers route and scope labels", async () => {
  const { formatCopyCta } = await loadCopyCta();
  const cases = [
    [{ route: "quick", scope: "element" }, "Quick Copy · Component", "quick", "Paste straight into Figma with Ctrl/Cmd+V. No plugin needed."],
    [{ route: "quick", scope: "full" }, "Quick Copy · Full page", "quick", "Paste straight into Figma with Ctrl/Cmd+V. No plugin needed."],
    [{ route: "quick", scope: "visible" }, "Quick Copy · Visible area", "quick", "Paste straight into Figma with Ctrl/Cmd+V. No plugin needed."],
    [{ route: "plugin", scope: "element" }, "Advanced Copy · Component", "plugin", "Creates a structured bundle for the To Figma plugin."],
    [{ route: "plugin", scope: "full" }, "Advanced Copy · Full page", "plugin", "Creates a structured bundle for the To Figma plugin."],
    [{ route: "plugin", scope: "visible" }, "Advanced Copy · Visible area", "plugin", "Creates a structured bundle for the To Figma plugin."],
  ];
  for (const [input, label, effectiveRoute, panelStatus] of cases) {
    const out = formatCopyCta({ ...base, ...input });
    assert.equal(out.primaryLabel, label);
    assert.equal(out.effectiveRoute, effectiveRoute);
    assert.equal(out.routeLabel, effectiveRoute === "quick" ? "Quick Copy" : "Advanced Copy");
    assert.equal(out.primaryDisabled, false);
    assert.equal(out.quickDisabled, false);
    assert.equal(out.quickDisabledReason, null);
    assert.equal(out.panelStatus, panelStatus);
    assert.equal(out.saveFileVisible, effectiveRoute === "plugin");
    assert.equal(out.sizeChipsVisible, effectiveRoute === "plugin");
  }
});

test("copy CTA table disables Component without selection and Viewport-less selections", async () => {
  const { formatCopyCta } = await loadCopyCta();
  const noElement = formatCopyCta({ ...base, hasSelection: false });
  assert.equal(noElement.primaryDisabled, true);
  assert.equal(noElement.panelStatus, "Click an element on the page to copy a component.");
  const fullPage = formatCopyCta({ ...base, scope: "full", hasSelection: false });
  assert.equal(fullPage.primaryDisabled, false);
  assert.equal(fullPage.primaryLabel, "Quick Copy · Full page");
  const none = formatCopyCta({ ...base, viewportCount: 0 });
  assert.equal(none.primaryDisabled, true);
  assert.equal(none.panelStatus, "Choose at least one screen size.");
  assert.equal(none.primaryLabel, "Quick Copy · Component");
  const disabled = formatCopyCta({ ...base, state: "disabled" });
  assert.equal(disabled.primaryDisabled, true);
  const capturing = formatCopyCta({ ...base, state: "capturing" });
  assert.equal(capturing.primaryDisabled, true);
  assert.equal(capturing.panelStatus, "Capturing component…");
  const capturingMulti = formatCopyCta({ ...base, viewportCount: 3, state: "capturing", activeIndex: 2 });
  assert.equal(capturingMulti.primaryDisabled, true);
  assert.equal(capturingMulti.panelStatus, "Capturing size 2 of 3…");
});

test("copy CTA table forces Advanced Copy for multiple screen sizes and explains why", async () => {
  const { formatCopyCta } = await loadCopyCta();
  for (const scope of ["element", "full", "visible"]) {
    const out = formatCopyCta({ ...base, route: "quick", scope, viewportCount: 2 });
    assert.equal(out.effectiveRoute, "plugin");
    assert.equal(out.routeLabel, "Advanced Copy");
    assert.equal(out.primaryLabel, `Advanced Copy · ${out.scopeLabel} · 2 screen sizes`);
    assert.equal(out.quickDisabled, true);
    assert.equal(out.quickDisabledReason, "Quick Copy supports one screen size. Use Advanced Copy or select 1 size.");
    assert.equal(out.panelStatus, "Captures 2 screen sizes for the To Figma plugin.");
    assert.equal(out.saveFileVisible, true);
    assert.equal(out.sizeChipsVisible, true);
    assert.equal(out.primaryDisabled, false);
  }
  const pluginMulti = formatCopyCta({ ...base, route: "plugin", scope: "full", viewportCount: 3 });
  assert.equal(pluginMulti.effectiveRoute, "plugin");
  assert.equal(pluginMulti.primaryLabel, "Advanced Copy · Full page · 3 screen sizes");
  assert.equal(pluginMulti.quickDisabled, true);
});

test("copy CTA table reports partial, failed, stale and done states honestly", async () => {
  const { formatCopyCta } = await loadCopyCta();
  const partial = formatCopyCta({
    ...base,
    route: "plugin",
    scope: "full",
    viewportCount: 2,
    state: "partial",
    capturedCount: 1,
    failedLabels: ["Mobile"],
    hasBundle: true,
  });
  assert.equal(partial.primaryDisabled, false);
  assert.equal(partial.panelStatus, "1 of 2 sizes captured. Retry Mobile");
  const failed = formatCopyCta({
    ...base,
    route: "plugin",
    viewportCount: 2,
    state: "failed",
    failedLabels: ["Desktop", "Mobile"],
    hasBundle: false,
  });
  assert.equal(failed.panelStatus, "Capture failed (Desktop, Mobile). Retry or Save as file.");
  const failedNoLabels = formatCopyCta({ ...base, route: "plugin", state: "failed" });
  assert.equal(failedNoLabels.panelStatus, "Copy failed. Retry or Save as file.");
  const stale = formatCopyCta({ ...base, route: "quick", state: "stale" });
  assert.equal(stale.panelStatus, "Settings changed. Press Quick Copy · Component to update.");
  assert.equal(formatCopyCta({ ...base, route: "quick", state: "done" }).panelStatus, "Copied. Click the Figma canvas and press Ctrl/Cmd+V.");
  assert.equal(
    formatCopyCta({ ...base, route: "plugin", state: "done" }).panelStatus,
    "Copied. Open To Figma · Local in Figma and paste into the Clipboard tab.",
  );
  const doneWithoutBundle = formatCopyCta({ ...base, scope: "full", state: "done", hasBundle: false });
  assert.equal(doneWithoutBundle.primaryDisabled, false);
  const staleElementNoSelection = formatCopyCta({ ...base, hasSelection: false, state: "idle" });
  assert.equal(staleElementNoSelection.primaryDisabled, true);
  const staleWithSelection = formatCopyCta({ ...base, hasSelection: true, state: "stale", hasBundle: true });
  assert.equal(staleWithSelection.primaryDisabled, false);
  const partialNoSelection = formatCopyCta({
    ...base,
    hasSelection: false,
    state: "partial",
    hasBundle: true,
    viewportCount: 2,
    capturedCount: 1,
    failedLabels: ["Mobile"],
  });
  assert.equal(partialNoSelection.primaryDisabled, false, "an existing bundle still allows transfer when the old selection is gone");
  assert.equal(partialNoSelection.panelStatus, "1 of 2 sizes captured. Retry Mobile");
});

test("Quick Copy full-page estimate reports node and byte limits with actionable reasons", async () => {
  const { estimateQuickCopyBudget } = await loadCopyCta();
  const ok = estimateQuickCopyBudget(120, 2 * 1024 * 1024, 2500, 24 * 1024 * 1024);
  assert.equal(ok.exceeds, false);
  assert.equal(ok.reason, null);
  assert.equal(ok.label, "~120 elements · ~2.0 MB");
  assert.equal(ok.overNodeLimit, false);
  assert.equal(ok.overByteLimit, false);

  const nodeOnly = estimateQuickCopyBudget(2500, 1024 * 1024, 2500, 24 * 1024 * 1024);
  assert.equal(nodeOnly.exceeds, true);
  assert.equal(nodeOnly.overNodeLimit, true);
  assert.match(nodeOnly.reason, /2,500 DOM elements \(Quick Copy cap: 2,500 nodes\)\. Switch to Advanced Copy to avoid truncation\./);

  const byteOnly = estimateQuickCopyBudget(10, 30 * 1024 * 1024, 2500, 24 * 1024 * 1024);
  assert.equal(byteOnly.exceeds, true);
  assert.equal(byteOnly.overNodeLimit, false);
  assert.match(byteOnly.reason, /Estimated size \(~30\.0 MB\) exceeds 24 MB direct clipboard limit/);

  const both = estimateQuickCopyBudget(3000, 50 * 1024 * 1024, 2500, 24 * 1024 * 1024);
  assert.equal(both.exceeds, true);
  assert.match(both.reason, /Full page exceeds 2,500 nodes and 24 MB Quick Copy limits\./);

  const small = estimateQuickCopyBudget(3, 200, 2500, 24 * 1024 * 1024);
  assert.equal(small.label, "~3 elements · ~1 KB");
});

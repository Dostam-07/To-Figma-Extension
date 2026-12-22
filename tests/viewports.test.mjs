import test from "node:test";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { startAcceptanceApp } from "../scripts/acceptance.mjs";
import { openPicker } from "./viewport-host.mjs";
import { activate } from "./toolbar.mjs";
import { plugin } from "./contract.mjs";

const layers = (node) => [node, ...node.children.flatMap(layers)];
const bundleOf = (raw) => {
  assert.ok(raw.startsWith("TO-FIGMA/1 "), "Clipboard must hold a capture");
  return JSON.parse(raw.slice("TO-FIGMA/1 ".length));
};

test("Visible scope clips the current viewport at a nonzero document scroll offset", async (t) => {
  await withCapture(
    t,
    "chromium",
    async ({ ui, page, captureViaUi, confirmCopyPopup, paste }) => {
      await page.evaluate(() => {
        document.body.style.minHeight = "2600px";
        const top = document.createElement("aside");
        top.setAttribute("aria-label", "Outside viewport test");
        top.style.cssText =
          "position:absolute;left:160px;top:20px;width:120px;height:60px;background:red";
        const overlap = document.createElement("aside");
        overlap.setAttribute("aria-label", "Crossing viewport test");
        overlap.style.cssText =
          "position:absolute;left:160px;top:480px;width:120px;height:60px;background:blue";
        const fixed = document.createElement("aside");
        fixed.setAttribute("aria-label", "Fixed viewport test");
        fixed.style.cssText =
          "position:fixed;left:100px;top:12px;width:60px;height:40px;background:green";
        document.body.append(top, overlap, fixed);
        window.scrollTo(0, 500);
      });
      await ui("select", { scope: "visible" });
      const done = await captureViaUi();
      assert.match(done.status, /Copied|Captured/);
      const doc = bundleOf(await paste()),
        root = doc.variants?.[0]?.root ?? doc.root;
      assert.deepEqual(root.box, {
        x: 0,
        y: 0,
        w: done.window[0],
        h: done.window[1],
      });
      assert.equal(root.clip, true);
      const all = layers(root);
      assert.ok(!all.some((n) => n.name === "Outside viewport test"));
      assert.equal(
        all.find((n) => n.name === "Crossing viewport test")?.box.h,
        60,
      );
      assert.equal(
        all.find((n) => n.name === "Fixed viewport test")?.box.h,
        40,
      );
      assert.equal(await page.evaluate(() => scrollY), 500);
    },
  );
});

test("synthetic regression: denied embedding offers a working Current viewport capture", async (t) => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html", "X-Frame-Options": "DENY" });
    response.end("<!doctype html><p>Restricted frame regression</p>");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const host = await openPicker("chromium", "http://127.0.0.1:" + server.address().port);
  t.after(() => host.ctx.close());
  const { page, ui, captureViaUi, confirmCopyPopup, paste } = host;
  await ui("select", { scope: "full", off: ["current"], on: ["tablet-portrait"], allowFrame: true });
  const failed = await captureViaUi();
  assert.match(failed.status, /768 × 1024.*separate frame.*Current viewport/);
  assert.ok(await ui("click-id", { id: "toast-action-2" }));
  let result;
  for (let i = 0; i < 200; i++) {
    await confirmCopyPopup();
    result = await ui("panel");
    if (/Copied/.test(result.status)) break;
    await page.waitForTimeout(100);
  }
  assert.match(result.status, /Copied/);
  const capture = bundleOf(await paste());
  assert.equal(capture.root.box.w, result.window[0]);
  assert.ok(layers(capture.root).some(n => n.text?.value === "Restricted frame regression"));
});

async function withCapture(t, channel, run) {
  const app = await startAcceptanceApp("127.0.0.1", 0);
  const host = await openPicker(channel, app.url);
  try {
    await run({ app, ...host });
  } finally {
    await host.ctx.close();
    await app.stop();
  }
}

test("a multi-size capture blocked by window limits offers one-click separate-frame retry", async (t) => {
  await withCapture(
    t,
    "chromium",
    async ({ ui, page, captureViaUi, confirmCopyPopup, paste }) => {
      await ui("select", {
        on: ["desktop", "mobile"],
        off: ["current"],
        scope: "full",
        allowFrame: false,
      });
      const ready = await ui("panel");
      assert.match(ready.copy, /^Copy to Figma · Full page · 2 screen sizes/);
      const failed = await captureViaUi({ route: "keep" });
      assert.match(failed.status, /Capture failed|Nothing was captured/, failed.status);
      await ui("open-copy");
      await page.waitForTimeout(250);
      const failedPanel = await ui("panel");
      assert.equal(failedPanel.frameRetry, true, "frame retry action must be offered");
      assert.ok(
        failedPanel.frameRetryPoint.x > 0 && failedPanel.frameRetryPoint.x < failedPanel.window[0],
        `frame retry action must be on screen: ${JSON.stringify(failedPanel.frameRetryPoint)}`,
      );
      assert.ok(
        failedPanel.states.some((s) => /independent page reloads are off/.test(s.text)),
        JSON.stringify(failedPanel.states),
      );
      await page.mouse.click(failedPanel.frameRetryPoint.x, failedPanel.frameRetryPoint.y);
      let done = await ui("panel");
      for (let i = 0; i < 600; i++) {
        await confirmCopyPopup();
        done = await ui("panel");
        if (!done.progress && /Captured 2 screen sizes|Copied|failed/i.test(done.status)) break;
        await page.waitForTimeout(100);
      }
      assert.match(done.status, /Captured 2 screen sizes|Copied/, `${done.status} ${JSON.stringify(done.states)}`);
      assert.equal(done.allowFrame, true, "the retry enables separate frames");
      const raw = await paste();
      assert.ok(raw.startsWith("TO-FIGMA/1 "), "clipboard must hold the multi-size bundle");
      const bundle = bundleOf(raw);
      assert.deepEqual(
        bundle.variants.map((v) => v.viewport.width).sort((a, b) => a - b),
        [390, 1920],
      );
    },
  );
});

test("the extension captures desktop, tablet and mobile in one job", async (t) => {
  await withCapture(
    t,
    "chromium",
    async ({ ui, paste, captureViaUi, copyExisting, page, ctx, worker }) => {
      // 1. The default dock is a compact single row; viewport controls stay inside the Responsive popover.
      const closedPanel = await ui("panel");
      assert.equal(closedPanel.visible, false, "Responsive popover must start closed to keep dock single-row");
      assert.ok(closedPanel.dockHeight >= 48 && closedPanel.dockHeight <= 56, `Dock height must be 48-56px, got ${closedPanel.dockHeight}`);
      await ui("open-responsive");
      const panel = await ui("panel");
      assert.equal(panel.visible, true, "The responsive popover must open on click");
      for (const label of ["Desktop / Web", "Tablet portrait", "Mobile"])
        assert.ok(
          panel.labels.includes(label),
          `Missing viewport option: ${label} (have ${panel.labels.join(", ")})`,
        );
      assert.match(panel.summary, /1 selected/);
      assert.equal(
        panel.copy,
        "Quick Copy · Component",
        "Quick Copy is the default single-size route and Current viewport stays selected",
      );
      assert.equal(
        panel.copyDisabled,
        true,
        "Component copy waits for a selected element",
      );
      assert.equal(
        panel.allowFrame,
        true,
        "Independent live frames are enabled by default so multi-size capture works on displays smaller than 1920 × 1080",
      );
      const chosen = await ui("select", {
        on: ["desktop", "tablet-portrait", "mobile"],
        off: ["current"],
        allowFrame: true,
      });
      assert.match(chosen.copy, /^Copy to Figma · Component · 3 screen sizes/);
      assert.match(chosen.summary, /3 selected/);
      const original = panel.window;

      // 2. Three viewports, full page, nested scroll on.
      await ui("select", { scope: "full" });
      const done = await captureViaUi();
      assert.match(done.status, /Captured 3 screen sizes/);
      assert.deepEqual(
        done.window,
        original,
        "The window must return to its size",
      );

      const raw = await paste();
      await mkdir("artifacts/round3", { recursive: true });
      await writeFile("artifacts/round3/responsive.txt", raw);
      const bundle = bundleOf(raw);
      assert.equal(bundle.version, 1);
      assert.equal(bundle.variants.length, 3);
      assert.deepEqual(
        bundle.variants.map((v) => v.viewport.width),
        [1920, 768, 390],
      );
      assert.deepEqual(
        bundle.variants.map((v) => v.viewport.height),
        [1080, 1024, 844],
      );
      for (const variant of bundle.variants) {
        assert.equal(variant.meta.requested.width, variant.viewport.width);
        assert.equal(variant.meta.requested.height, variant.viewport.height);
        assert.ok(variant.meta.captureId, "Each viewport keeps its capture id");
        // Full page keeps the captured document height, which can exceed the
        // viewport it was rendered in. It is never the viewport height by default.
        assert.ok(
          variant.root.box.h >= variant.viewport.height,
          `${variant.label} lost its document height (${variant.root.box.h} vs ${variant.viewport.height})`,
        );
      }
      assert.ok(
        bundle.variants.some((v) => v.root.box.h > v.viewport.height),
        "At least one viewport must capture content taller than its viewport",
      );
      // The layouts differ because the page really reflowed.
      const desktopRoot = bundle.variants[0].root;
      const mobileRoot = bundle.variants[2].root;
      const hasTopNav = (node) =>
        layers(node).some((n) => n.name === "Primary links");
      assert.equal(hasTopNav(desktopRoot), true);
      assert.equal(
        hasTopNav(mobileRoot),
        false,
        "Mobile must not reuse the desktop tree",
      );
      const desktopGrid = layers(desktopRoot).filter(
        (n) => n.name === "div" && n.box.w < 500,
      );
      const mobileGrid = layers(mobileRoot).filter(
        (n) => n.name === "div" && n.box.w < 500,
      );
      assert.notEqual(desktopGrid.length, mobileGrid.length);
      assert.ok(layers(mobileRoot).filter((n) => n.text).length > 10);
      assert.ok(
        layers(mobileRoot).some((n) => n.scroll?.vertical),
        "The nested scroll container survives on mobile",
      );
      // Assets are deduplicated across viewports.
      const refs = new Set();
      for (const variant of bundle.variants)
        for (const node of layers(variant.root))
          for (const asset of [node.asset, node.background?.asset])
            if (asset !== null && asset !== undefined) refs.add(asset);
      assert.ok(refs.size <= bundle.assets.length);

      // 3. One paste into the plugin renders three native frames.
      const p = plugin();
      await p.send({
        type: "import",
        raw: await paste(),
        mode: "smart",
        designSystem: true,
      });
      const message = p.messages.at(-1);
      assert.ok(message.done, message.status);
      assert.equal(message.report.succeededViewports.length, 3);
      assert.equal(message.report.failedViewports.length, 0);
      const roots = p.nodes.filter((n) => n.parent === null);
      assert.equal(roots.length, 3);
      assert.ok(roots.every((n) => n.type === "FRAME"));
      assert.deepEqual(
        roots.map((n) => Math.round(n.width)),
        [1920, 768, 390],
      );
      assert.deepEqual(
        roots.map((n) => Math.round(n.height)),
        bundle.variants.map((v) => Math.round(v.root.box.h)),
        "Each frame keeps its captured document height",
      );
      assert.ok(p.nodes.filter((n) => n.type === "TEXT").length > 40);
      assert.ok(
        p.nodes.filter((n) => n.layoutMode && n.layoutMode !== "NONE").length >
          20,
      );
      assert.ok(
        p.nodes.some((n) => n.clipsContent && n.children[0]?.height > 176),
      );
      // One design system for the bundle, not one per viewport.
      assert.ok(message.report.stylesCreated > 0);
      assert.ok(
        message.report.stylesCreated < 40,
        String(message.report.stylesCreated),
      );
      assert.ok(message.report.variablesCreated < 40);

      // 4. Mobile only: one frame, no desktop tree. Preserve/prototype options
      // toggled in the panel must travel through the viewport worker into the
      // variant metadata (not silently revert to defaults).
      await ui("select", {
        on: ["mobile"],
        off: ["desktop", "tablet-portrait"],
        custom: false,
      });
      await ui("open-copy");
      assert.equal(await ui("click-id", { id: "deep-prototype" }), true);
      assert.equal(await ui("click-id", { id: "deep-preserve-scroll" }), true);
      const mobileOnly = await ui("panel");
      // The previous session used different settings, so it must not be reused.
      assert.match(mobileOnly.copy, /^Copy to Figma · Full page/);
      const single = await captureViaUi();
      assert.match(single.status, /Captured 1 screen size/);
      const singleBundle = bundleOf(await paste());
      const singleViewport =
        singleBundle.variants?.[0]?.viewport ?? singleBundle.meta.viewport;
      assert.equal(singleViewport.width, 390);
      assert.equal(singleBundle.variants?.length ?? 0, 1);
      assert.equal(
        singleBundle.variants[0].meta.options.generatePrototype,
        false,
        "generatePrototype toggle reaches the viewport worker",
      );
      assert.equal(
        singleBundle.variants[0].meta.options.preserveScroll,
        false,
        "preserveScroll toggle reaches the viewport worker",
      );

      // 5. Custom viewport next to a preset.
      await ui("select", {
        on: ["desktop"],
        off: ["mobile"],
        custom: [1024, 700],
      });
      const customInfo = await ui("panel");
      assert.match(customInfo.copy, /^Copy to Figma · Full page · 2 screen sizes/);
      await captureViaUi();
      const customBundle = bundleOf(await paste());
      assert.deepEqual(
        customBundle.variants
          .map((v) => v.viewport.width)
          .sort((a, b) => a - b),
        [1024, 1920],
      );

      // 6. An element hidden at the mobile breakpoint is reported, not substituted.
      await ui("select", {
        on: ["mobile", "desktop"],
        off: ["tablet-portrait"],
        custom: false,
        allowFrame: true,
      });
      await ui("select", { scope: "element" });
      const navRect = await ui("rect", { selector: "header .topnav" });
      assert.ok(navRect && navRect.w > 0, "The desktop nav must be measurable");
      await page.bringToFront();
      await page.mouse.click(navRect.x + 5, navRect.y + 5);
      await page.waitForTimeout(700);
      const picked = await ui("panel");
      assert.match(
        picked.copy,
        /^Copy to Figma · Component · 2 screen sizes/,
        picked.copy,
      );
      const hiddenRun = await captureViaUi();
      assert.match(hiddenRun.status, /Not captured: Mobile/);
      assert.match(hiddenRun.status, /hidden at this width/);
      assert.match(hiddenRun.status, /Captured 1 of 2 screen sizes/);
      assert.equal(
        hiddenRun.retryFailed,
        true,
        "A failed viewport can be retried",
      );
      // An incomplete bundle is never copied automatically: the user copies what
      // finished, deliberately.
      await ui("toast-action");
      await page.waitForFunction(() => document.hasFocus());
      for (let i=0;i<100 && !/Copied/.test((await ui("panel")).status);i++) await page.waitForTimeout(100);
      assert.match((await ui("panel")).status,/Copied/);
      const partial = bundleOf(await paste());
      assert.equal(partial.variants.length, 1);
      assert.equal(partial.variants[0].viewport.width, 1920);

      // 7. Cancelling during the second viewport keeps the finished one and restores.
      await ui("select", {
        on: ["desktop", "tablet-portrait", "mobile"],
        off: [],
        scope: "full",
        allowFrame: true,
      });
      const beforeCancel = await ui("panel");
      await page.bringToFront();
      await page.mouse.click(beforeCancel.point.x, beforeCancel.point.y);
      let reachedSecond = false;
      for (let i = 0; i < 250; i++) {
        const info = await ui("panel");
        if (/2 of 3|Capturing Tablet/.test(info.progress)) {
          reachedSecond = true;
          break;
        }
        await page.waitForTimeout(60);
      }
      assert.ok(
        reachedSecond,
        "The job must reach the second viewport before cancelling",
      );
      const cancelPoint = (await ui("panel")).cancelPoint;
      await page.mouse.click(cancelPoint.x, cancelPoint.y);
      let cancelled = await ui("panel");
      for (let i = 0; i < 400; i++) {
        cancelled = await ui("panel");
        if (
          !cancelled.progress &&
          /Copied|Nothing was captured|cancelled/i.test(cancelled.status)
        )
          break;
        await page.waitForTimeout(100);
      }
      assert.ok(
        /Captured 1 of 3 screen sizes|Captured 1 screen size|Nothing was captured/.test(
          cancelled.status,
        ),
        cancelled.status,
      );
      assert.deepEqual(
        (await ui("panel")).window,
        original,
        "Cancelling must restore the window",
      );

      // 8. Capture preferences survive closing and reopening the picker.
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      await activate(ctx, worker, page);
      let reopened = await ui("panel");
      for (let i = 0; i < 15 && !/3 selected/.test(reopened.summary); i++) {
        await page.waitForTimeout(50);
        reopened = await ui("panel");
      }
      assert.match(reopened.summary, /3 selected/);
      assert.equal(
        reopened.allowFrame,
        true,
        "The reload policy is remembered",
      );
      // The panel opens compact; every preset stays one click away.
      const expanded = await ui("more");
      assert.equal(
        expanded.includes("Small mobile"),
        true,
        `Expanding must reveal every preset (have ${expanded.join(", ")})`,
      );
    },
  );
});

test("the same responsive workflow works in Microsoft Edge", async (t) => {
  const app = await startAcceptanceApp("127.0.0.1", 0);
  let host;
  try {
    host = await openPicker("msedge", app.url);
  } catch (error) {
    await app.stop();
    t.skip("Microsoft Edge is not available: " + String(error).slice(0, 120));
    return;
  }
  try {
    const { ui, paste, captureViaUi } = host;
    const before = await ui("panel");
    assert.equal(before.visible, false);
    await ui("open-responsive");
    const opened = await ui("panel");
    assert.equal(opened.visible, true);
    assert.ok(opened.labels.includes("Tablet portrait"));
    await ui("select", {
      on: ["desktop", "tablet-portrait", "mobile"],
      off: ["current"],
      scope: "full",
      allowFrame: true,
    });
    const done = await captureViaUi();
    assert.match(done.status, /Captured 3 screen sizes/, done.status);
    assert.deepEqual(
      done.window,
      before.window,
      "Edge must restore the window",
    );
    const bundle = bundleOf(await paste());
    assert.deepEqual(
      bundle.variants.map((v) => v.viewport.width),
      [1920, 768, 390],
    );
    assert.ok(layers(bundle.variants[2].root).some((n) => n.text));
  } finally {
    await host.ctx.close();
    await app.stop();
  }
});

test("Custom and Tablet views stay immediately accessible, editable via typing, and immune to host iframe max-width styles", async (t) => {
  await withCapture(
    t,
    "chromium",
    async ({ ui, worker, tabId, page, captureViaUi, paste }) => {
      // Simulate host page CSS rules that try to constrain iframes (e.g. tailwind/prose reset).
      await page.evaluate(() => {
        const style = document.createElement("style");
        style.textContent = "iframe { max-width: 100%; max-height: 100%; min-width: 300px; box-sizing: content-box; }";
        document.head.appendChild(style);
      });

      await ui("open-responsive");
      // Custom row must be visible immediately without needing "All presets",
      // and typing into custom inputs must auto-enable Custom + update summary.
      const domState = await worker.evaluate(async ([tabId]) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => {
            const overlay = chrome.dom.openOrClosedShadowRoot(
              document.querySelector("[data-to-figma-overlay]"),
            );
            const customRow = overlay.querySelector("#vp-custom");
            const customW = overlay.querySelector("#vp-custom-w");
            const customH = overlay.querySelector("#vp-custom-h");
            const customOn = overlay.querySelector("#vp-custom-on");
            const hiddenBeforeMore = customRow.hidden;

            customW.value = "1024";
            customW.dispatchEvent(new Event("input", { bubbles: true }));
            customH.value = "1366";
            customH.dispatchEvent(new Event("input", { bubbles: true }));

            return {
              hiddenBeforeMore,
              customCheckedAfterInput: customOn.checked,
              summary: overlay.querySelector("#vp-summary").textContent,
            };
          },
        });
        return out.result;
      }, [tabId]);

      assert.equal(domState.hiddenBeforeMore, false, "#vp-custom must be visible without expanding All presets");
      assert.equal(domState.customCheckedAfterInput, true, "typing into #vp-custom-w/#vp-custom-h must auto-enable Custom");

      // Select Tablet portrait + typed Custom only (deselect current & desktop) and capture.
      await ui("select", {
        on: ["tablet-portrait"],
        off: ["current", "desktop"],
        scope: "full",
        allowFrame: true,
      });
      const done = await captureViaUi();
      assert.match(done.status, /Captured 2 screen sizes/, done.status);
      const bundle = bundleOf(await paste());
      assert.deepEqual(
        bundle.variants.map((v) => [v.viewport.width, v.viewport.height]),
        [
          [768, 1024],
          [1024, 1366],
        ],
      );
    },
  );
});

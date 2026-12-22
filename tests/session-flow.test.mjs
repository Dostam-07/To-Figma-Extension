import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { startAcceptanceApp } from "../scripts/acceptance.mjs";
import { openPicker } from "./viewport-host.mjs";

const bundleOf = (raw) => JSON.parse(raw.slice("TO-FIGMA/1 ".length));
const widths = (bundle) =>
  bundle.variants.map((v) => v.viewport.width).sort((a, b) => a - b);

async function withPicker(t, run) {
  const app = await startAcceptanceApp("127.0.0.1", 0);
  const host = await openPicker("chromium", app.url);
  try {
    await run({ app, ...host });
  } finally {
    await host.ctx.close();
    await app.stop();
  }
}

/**
 * Serves the acceptance fixture with a switchable stylesheet patch, so the same
 * URL can hide the desktop nav and then reveal it (including inside the
 * extension's independent frame).
 */
async function startRevealableApp() {
  const html = await readFile("fixtures/acceptance/index.html", "utf8");
  const tide = await readFile("fixtures/tide.png");
  const state = { reveal: false };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/tide.png") {
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      });
      res.end(tide);
      return;
    }
    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }
    const body = state.reveal
      ? html.replace(".topnav { display: none; }", ".topnav { display: flex; }")
      : html;
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/`,
    reveal() {
      state.reveal = true;
    },
    stop: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

test("a retry keeps the viewports that already succeeded", async (t) => {
  const app = await startRevealableApp();
  const host = await openPicker("chromium", app.url);
  try {
    const { ui, paste, captureViaUi, confirmCopyPopup, page } = host;
    await ui("select", {
      on: ["desktop", "mobile"],
      off: ["current"],
      scope: "element",
      allowFrame: true,
    });
    // Select the primary navigation, which the fixture hides below 640 px.
    const nav = await ui("rect", { selector: "header .topnav" });
    assert.ok(nav && nav.w > 0);
    await page.bringToFront();
    await page.mouse.click(nav.x + 6, nav.y + 6);
    await page.waitForTimeout(600);
    const first = await captureViaUi();
    assert.match(first.status, /Captured 1 of 2 screen sizes/);
    assert.match(first.status, /Not captured: Mobile/);
    assert.equal(first.retryFailed, true);

    // Fix the page, then retry only the failed viewport.
    app.reveal();
    await ui("clear-status");
    await ui("open-copy");
    const retryPoint = (await ui("panel")).retryPoint;
    assert.ok(retryPoint.x > 0, "The retry control must be visible");
    await page.mouse.click(retryPoint.x, retryPoint.y);
    let info = await ui("panel");
    for (let i = 0; i < 600; i++) {
      // Under load the retry can outlive the click's user activation and open
      // the real copy confirmation window before reporting the copied status.
      await confirmCopyPopup();
      info = await ui("panel");
      if (!info.progress && /Copied/.test(info.status)) break;
      await page.waitForTimeout(100);
    }
    assert.match(info.status, /Captured 2 screen sizes/, info.status);
    assert.equal(info.retryFailed, false);
    const bundle = bundleOf(await paste());
    assert.deepEqual(widths(bundle), [390, 1920]);
    // Ordering is preserved: desktop first, mobile second.
    assert.deepEqual(
      bundle.variants.map((v) => v.viewport.width),
      [1920, 390],
    );
  } finally {
    await host.ctx.close();
    await app.stop();
  }
});

test("changing the settings starts a new capture instead of reusing the bundle", async (t) => {
  await withPicker(t, async ({ ui, paste, captureViaUi }) => {
    await ui("select", {
      on: ["desktop", "mobile"],
      off: ["current"],
      scope: "full",
      allowFrame: true,
    });
    const done = await captureViaUi();
    assert.match(done.status, /Captured 2 screen sizes/);
    const copied = await ui("panel");
    assert.match(copied.copy, /^Copy to Figma · Full page · 2 screen sizes/);
    const first = bundleOf(await paste());
    const firstIds = first.variants.map((v) => v.meta.captureId);

    // Reconstruction toggles are part of the capture config key: changing one
    // must force a fresh capture and the new option values must reach every
    // viewport's metadata.
    await ui("open-copy");
    assert.equal(await ui("click-id", { id: "deep-prototype" }), true);
    assert.equal(await ui("click-id", { id: "deep-preserve-scroll" }), true);
    const refreshed = await captureViaUi();
    assert.match(refreshed.status, /Captured 2 screen sizes/);
    const toggled = bundleOf(await paste());
    assert.notDeepEqual(
      toggled.variants.map((v) => v.meta.captureId),
      firstIds,
      "changing a reconstruction option must not reuse the previous bundle",
    );
    for (const variant of toggled.variants) {
      assert.equal(variant.meta.options.generatePrototype, false);
      assert.equal(variant.meta.options.preserveScroll, false);
    }

    // Scope change invalidates the cache key even though the sizes are the same.
    await ui("select", { scope: "visible" });
    const stale = await ui("panel");
    assert.match(
      stale.copy,
      /^Copy to Figma · Visible area · 2 screen sizes/,
      stale.copy,
    );

    // A different viewport set does too.
    await ui("select", {
      scope: "full",
      on: ["tablet-portrait"],
      off: ["mobile"],
    });
    const changed = await ui("panel");
    assert.match(
      changed.copy,
      /^Copy to Figma · Full page · 2 screen sizes/,
      changed.copy,
    );

    // Capturing again produces a bundle for the new selection, not the old one.
    await captureViaUi();
    const bundle = bundleOf(await paste());
    assert.deepEqual(widths(bundle), [768, 1920]);
  });
});

test("Current viewport keeps its original size wherever it is selected", async (t) => {
  await withPicker(t, async ({ ui, paste, captureViaUi }) => {
    const initial = await ui("panel");
    // Current first, then a fixed size.
    await ui("select", {
      on: ["current", "mobile"],
      off: ["desktop"],
      scope: "full",
      allowFrame: true,
    });
    await captureViaUi();
    const first = bundleOf(await paste());
    assert.equal(first.variants[0].viewport.width, initial.window[0]);
    assert.equal(first.variants[0].viewport.height, initial.window[1]);
    assert.equal(first.variants[0].meta.resolved.width, initial.window[0]);
    assert.equal(first.variants[1].viewport.width, 390);

    // Mobile first in the list, Current still resolved before any resize.
    await ui("select", {
      on: ["mobile", "current"],
      off: [],
      scope: "full",
      allowFrame: true,
    });
    await captureViaUi();
    const second = bundleOf(await paste());
    assert.deepEqual(
      second.variants.map((v) => v.viewport.width),
      [initial.window[0], 390],
    );
    assert.equal(second.variants[0].meta.resolved.height, initial.window[1]);
    assert.equal(second.variants[0].viewport.height, initial.window[1]);
  });
});

test("a second capture cannot take over the window of a running job", async (t) => {
  const app = await startAcceptanceApp("127.0.0.1", 0);
  const first = await openPicker("chromium", app.url);
  const secondTab = await first.openTab(app.url + "#second-tab");
  const second = { page: secondTab.page, ui: secondTab.ui };
  try {
    for (const host of [first, second])
      await host.ui("select", {
        on: ["desktop", "tablet-portrait", "mobile"],
        off: ["current"],
        scope: "full",
        allowFrame: true,
      });
    for (const host of [first, second])
      await host.ui("set-route", { route: "plugin" });
    const startPoint = (await first.ui("panel")).point;
    await first.page.bringToFront();
    await first.page.mouse.click(startPoint.x, startPoint.y);
    for (let i = 0; i < 100; i++) {
      const info = await first.ui("panel");
      if (/1 of 3|2 of 3/.test(info.progress)) break;
      await first.page.waitForTimeout(50);
    }
    // The other browser starts its own job while the first is still running.
    const otherPoint = (await second.ui("panel")).point;
    await second.page.bringToFront();
    await second.page.mouse.click(otherPoint.x, otherPoint.y);
    let blocked = await second.ui("panel");
    for (let i = 0; i < 200; i++) {
      blocked = await second.ui("panel");
      if (/already running/i.test(blocked.status)) break;
      if (!/^Capturing/.test(blocked.copy)) break;
      await second.page.waitForTimeout(100);
    }
    assert.match(
      blocked.status,
      /already running|Start a new capture|Nothing left/,
      blocked.status,
    );
    // The first job finishes and restores its window.
    let done = await first.ui("panel");
    for (let i = 0; i < 400; i++) {
      done = await first.ui("panel");
      if (!/^Capturing/.test(done.copy)) break;
      await first.page.waitForTimeout(100);
    }
    assert.deepEqual(done.window, (await first.ui("panel")).window);
  } finally {
    await first.ctx.close();
    await app.stop();
  }
});

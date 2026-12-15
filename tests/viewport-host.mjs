import { chromium } from "playwright";
import { activate, args } from "./toolbar.mjs";

/**
 * Shared harness for the shipping extension's responsive capture. Everything a
 * user does happens through the real toolbar action, the real closed shadow
 * overlay and real mouse clicks.
 */
export async function openPicker(channel, url, { realWindow = false, viewport = { width: 1280, height: 800 } } = {}) {
  const ctx = await chromium.launchPersistentContext("", {
    channel,
    headless: !realWindow && !process.env.VIEWPORT_HEADED,
    viewport: realWindow ? null : viewport,
    deviceScaleFactor: realWindow ? undefined : 1,
    args: ["--force-device-scale-factor=1", ...args],
  });
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 25000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.setDefaultTimeout(15000);
  await page.goto(url);
  await page.waitForFunction(() => document.readyState === "complete");
  const tabId = await activate(ctx, worker, page);

  /** Runs inside the page through chrome.scripting, so the closed overlay is reachable. */
  const uiOn = (targetTab, action, payload = {}) =>
    worker.evaluate(
      async ([tabId, action, payload]) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId },
          args: [action, payload],
          func: (action, payload) => {
            const overlay = chrome.dom.openOrClosedShadowRoot(
              document.querySelector("[data-to-figma-overlay]"),
            );
            if (!overlay) return { error: "picker missing" };
            const pick = (id) => overlay.querySelector("#" + id);
            const center = (el) => {
              const r = el.getBoundingClientRect();
              return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            };
            if (action === "clear-status") {
              overlay.querySelector("small").textContent = "";
              return true;
            }
            if (action === "more") {
              pick("vp-more").click();
              return Array.from(overlay.querySelectorAll("#vp-grid .name")).map(
                (n) => n.textContent,
              );
            }
            if (action === "panel") {
              return {
                labels: Array.from(
                  overlay.querySelectorAll("#vp-grid .name"),
                ).map((n) => n.textContent),
                summary: pick("vp-summary").textContent,
                copy: pick("copy").textContent,
                copyDisabled: pick("copy").disabled,
                progress: pick("progress").textContent,
                status: overlay.querySelector("small").textContent,
                retryFailed: pick("retry-failed").classList.contains("on"),
                recapture: pick("recapture").classList.contains("on"),
                discard: pick("discard").classList.contains("on"),
                allowFrame: pick("allow-frame").checked,
                allowFrameDisabled: pick("allow-frame").disabled,
                states: Array.from(overlay.querySelectorAll("#vp-states li")).map(
                  (li) => ({
                    state: li.querySelector("b")?.textContent,
                    text: li.querySelector("span")?.textContent,
                  }),
                ),
                saveBundle: pick("download").classList.contains("on"),
                visible: !!pick("vp-viewports").offsetParent,
                point: center(pick("copy")),
                cancelPoint: center(pick("cancel")),
                retryPoint: center(pick("retry-failed")),
                savePoint: center(pick("download")),
                discardPoint: center(pick("discard")),
                window: [window.innerWidth, window.innerHeight],
              };
            }
            if (action === "select") {
              for (const id of payload.on ?? []) {
                const box = overlay.querySelector(`#vp-grid [data-vp="${id}"]`);
                if (!box) continue;
                box.checked = true;
                box.dispatchEvent(new Event("change", { bubbles: true }));
              }
              for (const id of payload.off ?? []) {
                const box = overlay.querySelector(`#vp-grid [data-vp="${id}"]`);
                if (!box) continue;
                box.checked = false;
                box.dispatchEvent(new Event("change", { bubbles: true }));
              }
              const customOn = pick("vp-custom-on");
              if (payload.custom === false) {
                customOn.checked = false;
                customOn.dispatchEvent(new Event("change", { bubbles: true }));
              }
              if (Array.isArray(payload.custom)) {
                customOn.checked = true;
                customOn.dispatchEvent(new Event("change", { bubbles: true }));
                for (const [id, value] of [
                  ["vp-custom-w", payload.custom[0]],
                  ["vp-custom-h", payload.custom[1]],
                ]) {
                  const input = pick(id);
                  input.value = String(value);
                  input.dispatchEvent(new Event("change", { bubbles: true }));
                }
              }
              if (payload.scope) pick("scope-" + payload.scope).click();
              if (typeof payload.allowFrame === "boolean") {
                const frame = pick("allow-frame");
                if (frame.checked !== payload.allowFrame) {
                  frame.checked = payload.allowFrame;
                  frame.dispatchEvent(new Event("change", { bubbles: true }));
                }
              }
              return {
                copy: pick("copy").textContent,
                summary: pick("vp-summary").textContent,
              };
            }
            if (action === "checked") {
              return Array.from(
                overlay.querySelectorAll("#vp-grid [data-vp]"),
              ).map((box) => [box.dataset.vp, box.checked]);
            }
            if (action === "rect") {
              const el = document.querySelector(payload.selector);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.left, y: r.top, w: r.width, h: r.height };
            }
            return null;
          },
        });
        return out.result;
      },
      [targetTab, action, payload],
    );
  const ui = (action, payload = {}) => uiOn(tabId, action, payload);

  /** Open a second tab in the same browser and attach the picker to it. */
  async function openTab(url) {
    const extra = await ctx.newPage();
    await extra.setViewportSize({ width: 1280, height: 800 });
    await extra.goto(url);
    await extra.waitForFunction(() => document.readyState === "complete");
    const extraTab = await activate(ctx, worker, extra);
    return { page: extra, tabId: extraTab, ui: (a, p) => uiOn(extraTab, a, p) };
  }

  async function paste() {
    const reader = await ctx.newPage();
    await reader.setContent("<textarea></textarea>");
    await reader.bringToFront();
    await reader.focus("textarea");
    await reader.keyboard.press(
      process.platform === "darwin" ? "Meta+v" : "Control+v",
    );
    const raw = await reader.locator("textarea").inputValue();
    await reader.close();
    return raw;
  }

  /** Click the picker's copy control and wait until the bundle reaches the clipboard. */
  async function captureViaUi() {
    await ui("clear-status");
    const before = await ui("panel");
    const fallback = !(await page.evaluate(() => window.isSecureContext))
      ? ctx.waitForEvent("page", { timeout: 30000 })
      : undefined;
    await page.bringToFront();
    await page.mouse.click(before.point.x, before.point.y);
    if (fallback) {
      const popup = await fallback;
      await popup.waitForLoadState();
      if (popup.url().startsWith("chrome-extension://")) {
        await popup.bringToFront();
        const closed = popup.waitForEvent("close", { timeout: 20000 });
        await popup.locator("button:enabled").click({ timeout: 20000 });
        await closed;
      }
      await page.bringToFront();
    }
    // Only a settled result counts. The picker writes selection hints into the
    // same status line, so "status is not empty" returns before the job starts,
    // and the pre-click label does not begin with "Capturing" either. Wait for a
    // terminal phrase while nothing reports progress.
    let info = before;
    for (let i = 0; i < 900; i++) {
      info = await ui("panel");
      const busy =
        /^Capturing/.test(info.copy) || /^Capturing/i.test(info.progress);
      const settled =
        /Copied\.|Captured \d|Saved|Nothing left|fail/i.test(info.status);
      if (!busy && settled) return info;
      await page.waitForTimeout(100);
    }
    return info;
  }

  /** Copy the bundle that is already in hand, without starting a new capture. */
  async function copyExisting() {
    await ui("clear-status");
    const before = await ui("panel");
    await page.bringToFront();
    await page.mouse.click(before.point.x, before.point.y);
    let info = before;
    for (let i = 0; i < 300; i++) {
      info = await ui("panel");
      if (/Copied\./.test(info.status)) return info;
      await page.waitForTimeout(100);
    }
    return info;
  }

  return {
    ctx,
    worker,
    page,
    tabId,
    ui,
    uiOn,
    openTab,
    paste,
    captureViaUi,
    copyExisting,
  };
}

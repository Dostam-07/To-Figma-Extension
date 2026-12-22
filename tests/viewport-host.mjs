import { chromium } from "playwright";
import { activate, args } from "./toolbar.mjs";

/**
 * Shared harness for the shipping extension's responsive capture. Everything a
 * user does happens through the real toolbar action, the real closed shadow
 * overlay and real mouse clicks.
 */
export async function openPicker(
  channel,
  url,
  {
    realWindow = false,
    viewport = { width: 1280, height: 800 },
    gotoTimeout,
    domReady = false,
    headed = Boolean(process.env.VIEWPORT_HEADED),
  } = {},
) {
  const ctx = await chromium.launchPersistentContext("", {
    channel,
    headless: !realWindow && !headed,
    viewport: realWindow ? null : viewport,
    deviceScaleFactor: realWindow ? undefined : 1,
    args: ["--force-device-scale-factor=1", ...args],
  });
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 25000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.setDefaultTimeout(15000);
  try {
    const response = await page.goto(url, {
      timeout: gotoTimeout,
      waitUntil: domReady ? "domcontentloaded" : "load",
    });
    if (domReady && !response?.ok())
      throw Error("Public site HTTP " + response?.status());
    if (!domReady)
      await page.waitForFunction(() => document.readyState === "complete");
  } catch (e) {
    await ctx.close();
    throw e;
  }
  const tabId = await activate(ctx, worker, page).catch(async (e) => {
    await ctx.close();
    throw e;
  });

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
              const t = pick("toast");
              if (t) t.classList.remove("open");
              const m = pick("toast-msg");
              if (m) {
                m.textContent = "";
                m.title = "";
              }
              return true;
            }
            if (action === "click-id") {
              const el = pick(payload.id);
              if (!el) return false;
              el.click();
              return true;
            }
            if (action === "picker-state") {
              const box = pick("box");
              const r = box.getBoundingClientRect();
              return {
                copy: pick("copy-primary").textContent,
                scopeHint: pick("copy-scope-hint")?.textContent || "",
                dockStatus: pick("dock-status")?.textContent || "",
                targetRect: { x: r.left, y: r.top, w: r.width, h: r.height },
                toast:
                  pick("toast-msg")?.title ||
                  pick("toast-msg")?.textContent ||
                  "",
              };
            }
            if (action === "record-info") {
              const bar = pick("record-bar");
              return {
                recording: !!bar && !bar.hidden,
                barText: pick("record-bar-text")?.textContent || "",
                status: pick("record-status")?.textContent || "",
                list: Array.from(
                  overlay.querySelectorAll("#record-list li span"),
                ).map((n) => n.textContent),
                startHidden: pick("record-start")?.hidden,
                startDisabled: pick("record-start")?.disabled,
                stopHidden: pick("record-stop")?.hidden,
                panelOpen: pick("popover-copy").classList.contains("open"),
                copy: pick("copy-primary").textContent,
              };
            }
            if (action === "record-remove") {
              const buttons = Array.from(
                overlay.querySelectorAll("#record-list li button"),
              );
              const button = buttons[payload.index ?? 0];
              if (!button) return false;
              button.click();
              return true;
            }
            if (action === "open-copy") {
              const pop = pick("popover-copy");
              if (pop && !pop.classList.contains("open"))
                pick("copy-chevron").click();
              return !!pop?.classList.contains("open");
            }
            if (action === "open-responsive") {
              const pop = pick("popover-responsive");
              if (pop && !pop.classList.contains("open"))
                pick("tool-responsive").click();
              return !!pop?.classList.contains("open");
            }
            if (action === "close-responsive") {
              const pop = pick("popover-responsive");
              if (pop?.classList.contains("open")) pick("vp-pop-close").click();
              return !pop?.classList.contains("open");
            }
            if (action === "more") {
              const pop = pick("popover-responsive");
              if (pop && !pop.classList.contains("open"))
                pick("tool-responsive").click();
              pick("vp-more").click();
              return Array.from(overlay.querySelectorAll("#vp-grid .name")).map(
                (n) => n.textContent,
              );
            }
            if (action === "diagnostics")
              return pick("diagnostics-report")?.textContent;
            if (action === "panel") {
              const toastAction = pick("toast-action");
              const toastEl = pick("toast-msg");
              const toastMsg = toastEl?.title || toastEl?.textContent || "";
              const cancelActive =
                toastAction &&
                !toastAction.hidden &&
                /cancel/i.test(toastAction.textContent ?? "");
              return {
                labels: Array.from(
                  overlay.querySelectorAll("#vp-grid .name"),
                ).map((n) => n.textContent),
                summary: pick("vp-summary").textContent,
                copy: pick("copy-primary").textContent,
                copyDisabled: pick("copy-primary").disabled,
                progress:
                  cancelActive || /^Capturing|^Retrying/i.test(toastMsg)
                    ? toastMsg
                    : "",
                status: toastMsg,
                retryFailed: !pick("retry-failed").hidden,
                frameRetry: !pick("frame-retry").hidden,
                frameRetryPoint: center(pick("frame-retry")),
                recapture: !pick("recapture").hidden,
                discard: !pick("discard").hidden,
                allowFrame: pick("allow-frame").checked,
                allowFrameDisabled: pick("allow-frame").disabled,
                states: Array.from(
                  overlay.querySelectorAll("#vp-states li"),
                ).map((li) => ({
                  state: li.querySelector("b")?.textContent,
                  text: li.querySelector("span")?.textContent,
                })),
                saveBundle: /save/i.test(
                  pick("copy-primary").textContent ?? "",
                ),
                visible: pick("popover-responsive").classList.contains("open"),
                dockHeight:
                  pick("to-figma-dock").getBoundingClientRect().height,
                point: center(pick("copy-primary")),
                cancelPoint: center(toastAction),
                retryPoint: center(pick("retry-failed")),
                savePoint: center(pick("download")),
                discardPoint: center(pick("discard")),
                window: [window.innerWidth, window.innerHeight],
              };
            }
            if (action === "warnings") {
              return {
                summary: pick("warn-summary")?.textContent || "",
                groups: Array.from(
                  overlay.querySelectorAll("#warn-groups .warn-group"),
                ).map((g) => ({
                  title: g.querySelector("h4")?.textContent || "",
                  items: Array.from(g.querySelectorAll("li")).map(
                    (li) => li.textContent || "",
                  ),
                  suggestion:
                    g.querySelector(".warn-suggestion")?.textContent || "",
                })),
              };
            }
            if (action === "toast-action") {
              const b = pick("toast-action");
              if (!b || b.hidden) return false;
              b.click();
              return true;
            }
            if (action === "set-route") {
              const route = payload.route === "quick" ? "quick" : "plugin";
              const pop = pick("popover-copy");
              if (!pop.classList.contains("open")) pick("copy-chevron").click();
              const mode = pick(
                route === "quick" ? "mode-quick" : "mode-plugin",
              );
              if (!mode.disabled) mode.click();
              if (pop.classList.contains("open"))
                pick("copy-pop-close").click();
              return {
                label: pick("copy-primary").textContent,
                checked: pick(
                  route === "quick" ? "mode-quick" : "mode-plugin",
                ).getAttribute("aria-checked"),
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
              if (payload.scope === "full") pick("sel-full").click();
              else if (payload.scope === "visible") pick("sel-visible").click();
              if (typeof payload.allowFrame === "boolean") {
                const frame = pick("allow-frame");
                if (frame.checked !== payload.allowFrame) {
                  frame.checked = payload.allowFrame;
                  frame.dispatchEvent(new Event("change", { bubbles: true }));
                }
              }
              return {
                copy: pick("copy-primary").textContent,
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

  /** Set the Copy panel route through its real controls. */
  async function setRoute(route) {
    return await ui("set-route", { route });
  }

  async function confirmCopyPopup() {
    const popup = ctx.pages().find((candidate) =>
      candidate.url().startsWith("chrome-extension://") &&
      candidate.url().includes("/copy.html#"),
    );
    if (!popup) return;
    await popup.bringToFront();
    const closed = popup.waitForEvent("close", { timeout: 20000 });
    await popup.locator("button:enabled").click({ timeout: 20000 });
    await closed;
    await page.bringToFront();
  }

  /** Click the picker's copy control and wait until the bundle reaches the clipboard. */
  async function captureViaUi(options = {}) {
    if (options.route !== "keep") await setRoute(options.route ?? "advanced");
    await ui("clear-status");
    const before = await ui("panel");
    await page.bringToFront();
    await page.mouse.click(before.point.x, before.point.y);
    // Only a settled result counts. The picker writes selection hints into the
    // same status line, so "status is not empty" returns before the job starts,
    // and the pre-click label does not begin with "Capturing" either. Wait for a
    // terminal phrase while nothing reports progress.
    let info = before;
    for (let i = 0; i < 900; i++) {
      await confirmCopyPopup();
      info = await ui("panel");
      const busy =
        /^Capturing|^Retrying/i.test(info.copy) ||
        /^Capturing|^Retrying/i.test(info.progress);
      const settled =
        /Copied|Captured \d|Ready to save|Saved|Nothing left|Nothing was captured|fail/i.test(
          info.status,
        );
      if (!busy && settled) return info;
      await page.waitForTimeout(100);
    }
    return info;
  }

  /** Copy the bundle that is already in hand, without starting a new capture. */
  async function copyExisting(options = {}) {
    if (options.route !== "keep") await setRoute(options.route ?? "advanced");
    await ui("clear-status");
    const before = await ui("panel");
    await page.bringToFront();
    await page.mouse.click(before.point.x, before.point.y);
    let info = before;
    for (let i = 0; i < 300; i++) {
      await confirmCopyPopup();
      info = await ui("panel");
      if (/Copied/.test(info.status)) return info;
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
    setRoute,
    captureViaUi,
    confirmCopyPopup,
    copyExisting,
  };
}

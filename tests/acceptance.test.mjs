import {activate,dir,args,pair} from "./toolbar.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { chromium } from "playwright";
import { startAcceptanceApp } from "../scripts/acceptance.mjs";
import { plugin } from "./contract.mjs";

function allLayers(node) {
  return [node, ...node.children.flatMap(allLayers)];
}

test("localhost acceptance app: desktop, tablet, mobile, dark theme, scrollables, SVG, and offline persistence", async (t) => {
  const app = await startAcceptanceApp("127.0.0.1", 0);
  let stopped = false;
  t.after(async () => {
    if (!stopped) await app.stop();
  });

  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 800 },
    args,
  });
  t.after(() => ctx.close());
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 20000 }));

  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(app.url.replace("127.0.0.1", "localhost"));
  await page.evaluate(() =>
    Promise.all(Array.from(document.images, (img) => img.decode())),
  );

  async function injectAndSelectFull(label) {
    const tabId=await activate(ctx,worker,page);
  await worker.evaluate(async (id) => {
      await chrome.scripting.executeScript({
        target: { tabId: id },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(
            document.querySelector("[data-to-figma-overlay]"),
          );
          root.querySelector("#copy-chevron").click();
          root.querySelector("#mode-plugin").click();
          root.querySelector("#copy-pop-close").click();
          root.querySelector("#sel-full").click();
        },
      });
    }, tabId);
    const getState = () =>
      worker.evaluate(async (id) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId: id },
          func: () => {
            const root = chrome.dom.openOrClosedShadowRoot(
              document.querySelector("[data-to-figma-overlay]"),
            );
            const copy = root.querySelector("#copy-primary");
            const r = copy.getBoundingClientRect();
            const toastMsg = root.querySelector("#toast-msg");
            return {
              ready: !copy.disabled,
              status: toastMsg?.title || toastMsg?.textContent || "",
              x: r.left + r.width / 2,
              y: r.top + r.height / 2,
            };
          },
        });
        return out.result;
      }, tabId);
    let st = await getState();
    for (let i = 0; i < 300 && !st.ready; i++) {
      await page.waitForTimeout(50);
      st = await getState();
    }
    assert.ok(st.ready, `${label}: ${st.status}`);
    await page.mouse.click(st.x, st.y);
    for (let i = 0; i < 600; i++) {
      // Under load the capture can outlive the click's user activation. The
      // extension then opens its copy.html confirmation window; finish that
      // real user step before checking the clipboard/status.
      const popup = ctx.pages().find((candidate) =>
        candidate.url().startsWith("chrome-extension://") &&
        candidate.url().includes("/copy.html#"),
      );
      if (popup) {
        await popup.bringToFront();
        const closed = popup.waitForEvent("close", { timeout: 20000 });
        await popup.locator("button:enabled").click({ timeout: 20000 });
        await closed;
        await page.bringToFront();
      }
      st = await getState();
      if (
        /^(?:partial capture\. )?Copied/.test(st.status) ||
        /failed|Nothing was captured/i.test(st.status)
      )
        break;
      await page.waitForTimeout(100);
    }
    assert.match(st.status, /^(?:partial capture\. )?Copied/, label);
    await page.keyboard.press("Escape");

    const reader = await ctx.newPage();
    await reader.setContent("<textarea></textarea>");
    await reader.bringToFront();
    await reader.focus("textarea");
    await reader.keyboard.press(
      process.platform === "darwin" ? "Meta+v" : "Control+v",
    );
    const raw = await reader.locator("textarea").inputValue();
    await reader.close();
    await page.bringToFront();
    return raw;
  }

  // 1. Desktop (1280px) full-page capture + component card geometry
  const desktopRaw = await injectAndSelectFull("desktop");
  const desktopData = JSON.parse(desktopRaw.slice("TO-FIGMA/1 ".length));
  console.log("Acceptance desktop", desktopData.root.box, desktopData.meta);
  console.log("Acceptance desktop assertions...");
  assert.equal(desktopData.meta.viewport.width, 1280);
  assert.deepEqual(desktopData.meta.breakpoints, [640, 900]);
  const dNodes = allLayers(desktopData.root);
  assert.ok(dNodes.some((n) => n.name === "Sidebar" && n.box.w === 220));
  assert.ok(dNodes.some((n) => n.kind === "svg" && n.name === "Studio vector mark"));
  assert.ok(dNodes.some((n) => n.scroll?.vertical && n.scroll.height > 176));
  assert.ok(dNodes.some((n) => n.scroll?.horizontal && n.scroll.width > 1000));
  assert.ok(dNodes.some((n) => n.text?.value === "Action Button"));
  console.log("Acceptance desktop passed, starting tablet...");

  // 2. Tablet (768px) responsive check (sidebar narrows to 168px)
  await page.setViewportSize({ width: 768, height: 900 });
  const tabletRaw = await injectAndSelectFull("tablet");
  const tabletData = JSON.parse(tabletRaw.slice("TO-FIGMA/1 ".length));
  console.log("Acceptance tablet", tabletData.root.box, tabletData.meta);
  assert.equal(tabletData.meta.viewport.width, 768);
  assert.ok(
    allLayers(tabletData.root).some((n) => n.name === "Sidebar" && n.box.w === 168),
  );

  // 3. Mobile (390px) + Dark theme toggle + stop server before plugin import
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#theme").click();
  const requestsBefore = app.requests;
  const mobileRaw = await injectAndSelectFull("mobile-dark");
  console.log("Acceptance mobile-dark", JSON.parse(mobileRaw.slice("TO-FIGMA/1 ".length)).meta);
  assert.equal(app.requests, requestsBefore);

  await app.stop();
  stopped = true;
  await assert.rejects(fetch(app.url, { signal: AbortSignal.timeout(1500) }));

  const mobileData = JSON.parse(mobileRaw.slice("TO-FIGMA/1 ".length));
  const mNodes = allLayers(mobileData.root);
  assert.equal(mobileData.meta.viewport.width, 390);
  assert.ok(mNodes.some((n) => n.name === "Sidebar" && n.box.w === 390));
  assert.ok(mNodes.some((n) => n.text?.value === "Light theme"));
  assert.equal(mobileData.assets.length, 1);

  for (const [label, raw] of [
    ["desktop", desktopRaw],
    ["tablet", tabletRaw],
    ["mobile-dark", mobileRaw],
  ]) {
    const p = plugin();
    await p.send({ type: "import", raw, mode: "smart" });
    const res = p.messages.at(-1);
    assert.ok(res.done, `${label}: ${res.status}`);
    assert.equal(p.images.length, 1);
    assert.equal(res.report.vectors, 4);
    assert.ok(res.report.scrolls.length >= 2);
  }
  await page.close();
});

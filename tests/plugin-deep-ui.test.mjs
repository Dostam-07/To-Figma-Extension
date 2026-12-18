import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

test("plugin Clipboard tab shows captured interaction states and sends deep-capture reconstruction options", async (t) => {
  const ui = await readFile("dist/plugin/ui.html", "utf8");
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(ui);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections?.();
  });
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 460, height: 820 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/ui.html`);
  await page.evaluate(() => {
    window.__posted = [];
    const orig = window.postMessage.bind(window);
    window.postMessage = (msg, target) => {
      if (msg?.pluginMessage) window.__posted.push(msg.pluginMessage);
      return orig(msg, target);
    };
  });

  assert.equal(await page.locator("#opt-prototype").isChecked(), true);
  assert.equal(await page.locator("#opt-preserve-scroll").isChecked(), true);

  const root = {
    kind: "frame",
    name: "Accordion",
    box: { x: 0, y: 0, w: 320, h: 160 },
    padding: [0, 0, 0, 0],
    flow: "free",
    opacity: 1,
    paint: { r: 255, g: 255, b: 255, a: 1 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    children: [],
  };
  const raw =
    "TO-FIGMA/1 " +
    JSON.stringify({
      version: 1,
      root,
      assets: [],
      warnings: [],
      meta: {
        captureId: "cap-deep-ui",
        sourceUrl: "https://example.com/",
        viewport: { width: 320, height: 160 },
        scope: "selection",
        options: {
          depth: "deep",
          deepCapture: true,
          generatePrototype: true,
          preserveScroll: false,
        },
      },
      variants: [
        {
          label: "Default",
          viewport: { width: 320, height: 160 },
          root,
          kind: "viewport",
          baseVariant: 0,
        },
        {
          label: "Expanded · Details",
          viewport: { width: 320, height: 160 },
          root,
          kind: "interaction",
          baseVariant: 0,
          state: "expanded",
          observed: true,
        },
      ],
      interactions: [
        {
          variant: 1,
          fromVariant: 0,
          layerPath: [],
          trigger: "ON_CLICK",
          action: "NAVIGATE",
          label: "Open details",
          observed: true,
        },
      ],
    });

  const quickRaw =
    "TO-FIGMA/1 " +
    JSON.stringify({
      version: 1,
      root,
      assets: [],
      warnings: [],
      meta: {
        captureId: "cap-quick-ui",
        sourceUrl: "https://example.com/",
        viewport: { width: 320, height: 160 },
        scope: "full",
        options: { depth: "quick", includeScrollable: false, generatePrototype: false },
      },
    });
  await page.evaluate((bundle) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", bundle);
    document.querySelector("#paste-box").dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, quickRaw);
  assert.match(await page.locator("#clip-summary").textContent(), /Capture depth: Quick Copy \(visual state\)/);
  assert.match(await page.locator("#clip-summary").textContent(), /Current visual state only/);
  assert.equal(await page.locator("#opt-prototype").isChecked(), false);
  assert.match(await page.locator('p[role="status"]').textContent(), /Capture ready \(1 viewport\)/);

  await page.evaluate((bundle) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", bundle);
    document.querySelector("#paste-box").dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, raw);

  assert.equal(await page.evaluate(() => window.__posted.length), 0, "paste does not auto-import");
  assert.equal(await page.locator("#clip-state-pill").textContent(), "Capture ready");
  const summary = await page.locator("#clip-summary").textContent();
  assert.match(summary, /Capture depth: Deep capture/);
  assert.match(summary, /Interaction states: 1 state: Expanded · Details/);
  const vpLabels = await page.locator("#clip-vp-list label").allTextContents();
  assert.equal(vpLabels.length, 1, "observed state variants are not listed as capture viewports");
  assert.match(vpLabels[0], /Current viewport|Default/);
  assert.match(await page.locator('p[role="status"]').textContent(), /1 viewport, 1 observed state/);
  assert.equal(await page.locator("#opt-prototype").isChecked(), true);
  assert.equal(await page.locator("#opt-preserve-scroll").isChecked(), false);
  assert.equal(await page.locator("#clip-import").isDisabled(), false);

  await page.locator("#clip-import").click();
  const sent = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(sent.type, "import");
  assert.equal(sent.preserveScroll, false);
  assert.equal(sent.generatePrototype, true);
  assert.deepEqual(sent.selectedViewportIndices, [0]);
});

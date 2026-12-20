import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { plugin } from "./contract.mjs";

const frame = (name, box, paint, children = []) => ({
  kind: "frame",
  name,
  box,
  padding: [0, 0, 0, 0],
  flow: "free",
  opacity: 1,
  paint,
  radii: [0, 0, 0, 0],
  stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
  shadows: [],
  clip: false,
  floating: false,
  grow: false,
  children,
});

// Labeled synthetic regression input: a root-only bundle with no variants.
const root = frame("Root", { x: 0, y: 0, w: 320, h: 180 }, { r: 1, g: 1, b: 1, a: 1 }, [
  frame("Card", { x: 16, y: 16, w: 288, h: 148 }, { r: 0.1, g: 0.2, b: 0.3, a: 1 }),
]);
const singleRaw =
  "TO-FIGMA/1 " +
  JSON.stringify({
    version: 1,
    root,
    assets: [],
    warnings: [],
    meta: {
      captureId: "cap-root-only-ds",
      sourceUrl: "https://example.com/",
      viewport: { width: 320, height: 180 },
      scope: "full",
    },
  });

function assertRootOnlyBundle() {
  const parsed = JSON.parse(singleRaw.slice("TO-FIGMA/1 ".length));
  assert.equal(parsed.variants, undefined, "fixture must have no variants array");
  assert.equal(parsed.root.kind, "frame");
}

async function startUi(t) {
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
  return page;
}

test("Design System Only on a root-only single-viewport bundle styles child layers and removes scaffolding", async () => {
  assertRootOnlyBundle();
  const p = plugin({ availableFonts: ["Inter"] });
  await p.send({
    type: "import-ds",
    requestId: "req-root-ds",
    raw: singleRaw,
    options: { designSystem: true, components: false },
  });
  const res = p.messages.at(-1);
  assert.equal(res.done, true, res.status);
  assert.equal(res.jobState, "completed");
  assert.ok(
    res.report.stylesCreated >= 2,
    `Expected root and child styles, got ${res.report.stylesCreated}`,
  );
  assert.ok(p.paintStyles.length >= 2, "root and child paint styles must be created");
  assert.equal(
    p.figma.currentPage.children.length,
    0,
    "temporary layout frames must be removed after Design System Only",
  );
});

test("Design System tab accepts a root-only single-viewport bundle and sends import-ds", async (t) => {
  assertRootOnlyBundle();
  const page = await startUi(t);
  await page.locator("#tab-ds").click();
  await page.evaluate((raw) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", raw);
    document.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, singleRaw);
  assert.equal(await page.locator("#conn").textContent(), "Design system bundle ready");
  assert.equal(await page.locator("#import-ds").isDisabled(), false);
  await page.locator("#import-ds").click();
  const sent = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(sent.type, "import-ds");
  assert.equal(sent.raw, singleRaw);
  assert.equal(sent.options.designSystem, true);
  assert.equal(sent.options.components, false);
});

test("reconProgress plugin messages update the progress bar without ending the reconstruction", async (t) => {
  const page = await startUi(t);
  await page.locator("#tab-img").click();
  await page.locator("#img-file").setInputFiles("fixtures/tide.png");
  await page.waitForFunction(() => window.__posted.at(-1)?.type === "import-image");
  const imgSent = await page.evaluate(() => window.__posted.at(-1));
  await page.evaluate(
    ({ channel, requestId }) => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            pluginMessage: {
              channel,
              requestId,
              done: true,
              jobState: "completed",
              status: "Imported raster image reference",
            },
          },
        }),
      );
    },
    { channel: imgSent.channel, requestId: imgSent.requestId },
  );
  await page.waitForFunction(() => !document.querySelector("#reconstruct-btn").disabled);

  await page.locator("#reconstruct-btn").click();
  await page.waitForFunction(
    () => window.__posted.at(-1)?.type === "reconstruct-image",
    null,
    { timeout: 10000 },
  );
  const reconSent = await page.evaluate(() => window.__posted.at(-1));

  await page.evaluate(
    ({ channel, requestId }) => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            pluginMessage: {
              type: "reconProgress",
              channel,
              requestId,
              reconProgress: { stage: "building", percent: 75 },
            },
          },
        }),
      );
    },
    { channel: reconSent.channel, requestId: reconSent.requestId },
  );

  assert.equal(await page.locator("#recon-progress").isHidden(), false);
  assert.equal(await page.locator("#recon-progress-text").textContent(), "75%");
  assert.equal(await page.locator("#recon-progress-stage").textContent(), "building");
  assert.equal(
    await page.locator("#recon-progress-bar div").evaluate((el) => el.style.width),
    "75%",
  );
  assert.notEqual(
    await page.locator("#conn").textContent(),
    "Import failed",
    "a progress message must not be treated as a failed import",
  );
  assert.equal(await page.locator("#reconstruct-cancel").isHidden(), false);

  await page.locator("#reconstruct-cancel").click();
  const cancelMsg = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(cancelMsg.type, "cancel");
  assert.equal(cancelMsg.requestId, reconSent.requestId);
});

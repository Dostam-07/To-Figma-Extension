import {activate,dir,args,pair} from "./toolbar.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "esbuild";
import { startAcceptanceApp } from "../scripts/acceptance.mjs";
import { startBridge } from "../scripts/bridge.mjs";
import { plugin } from "./contract.mjs";

function allLayers(node) {
  return [node, ...node.children.flatMap(allLayers)];
}

test("real keyboard URL paste, strict queue validation, true responsive captures, and bridge import", async (t) => {
  const ui = await readFile("dist/plugin/ui.html", "utf8");
  const tidePng = await readFile("fixtures/tide.png");
  const app = await startAcceptanceApp("127.0.0.1", 0);
  const bridge = await startBridge({ port: 0 });
  t.after(async () => {
    await app.stop();
    await bridge.stop();
  });

  // 1. Security checks on loopback bridge.
  const unauthRes = await fetch(`${bridge.url}/api/health`);
  assert.equal(unauthRes.status, 401);
  const badOriginRes = await fetch(`${bridge.url}/api/health`, {
    headers: {
      Origin: "https://evil.example",
      "X-To-Figma-Token": bridge.token,
    },
  });
  assert.equal(badOriginRes.status, 403);

  // 2. Capture real responsive DOM at 1440px, 768px, and 390px from localhost acceptance app.
  const injected = (
    await build({
      stdin: {
        contents: 'export { capture } from "./extension/capture";',
        resolveDir: process.cwd(),
      },
      write: false,
      format: "iife",
      bundle: true,
      globalName: "cap",
    })
  ).outputFiles[0].text;

  const browser = await chromium.launch({ channel: "chromium", headless: true });
  t.after(() => browser.close());
  const capPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const appUrl = app.url.replace("127.0.0.1", "localhost");
  await capPage.goto(appUrl);
  await capPage.evaluate(() =>
    Promise.all(Array.from(document.images, (i) => i.decode())),
  );
  await capPage.addScriptTag({ content: injected });

  const captureAt = async (w, h) => {
    await capPage.setViewportSize({ width: w, height: h });
    await capPage.waitForTimeout(80);
    return capPage.evaluate(async () => {
      return await cap.capture(
        document.body,
        new AbortController().signal,
        () => {},
      );
    });
  };

  const desktopCap = await captureAt(1920, 1080);
  const tabletCap = await captureAt(768, 1024);
  const mobileCap = await captureAt(390, 844);

  // Assert genuinely differing responsive layouts & accurate identity metadata.
  assert.equal(desktopCap.meta.viewport.width, 1920);
  assert.equal(tabletCap.meta.viewport.width, 768);
  assert.equal(mobileCap.meta.viewport.width, 390);
  assert.equal(desktopCap.meta.sourceUrl, appUrl);
  assert.notEqual(desktopCap.meta.captureId, mobileCap.meta.captureId);
  assert.equal(
    allLayers(desktopCap.root).find((n) => n.name === "Sidebar")?.box.w,
    220,
  );
  assert.equal(
    allLayers(tabletCap.root).find((n) => n.name === "Sidebar")?.box.w,
    168,
  );
  assert.equal(
    allLayers(mobileCap.root).find((n) => n.name === "Sidebar")?.box.w,
    390,
  );

  const desktopRaw = "TO-FIGMA/1 " + JSON.stringify(desktopCap);
  const mobileRaw = "TO-FIGMA/1 " + JSON.stringify(mobileCap);
  const wrongSiteCap = {
    ...mobileCap,
    meta: {
      ...mobileCap.meta,
      captureId: "wrong-site-1",
      sourceUrl: "https://other-site.example/dashboard",
    },
  };
  const wrongSiteRaw = "TO-FIGMA/1 " + JSON.stringify(wrongSiteCap);

  // 3. Test real keyboard URL pasting into #url-input & strict queue validation in plugin UI.
  const uiServer = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(ui);
  });
  await new Promise((r) => uiServer.listen(0, "127.0.0.1", r));
  t.after(() => {
    uiServer.close();
    uiServer.closeAllConnections();
  });
  const uiOrigin = `http://127.0.0.1:${uiServer.address().port}`;
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: uiOrigin,
  });
  await page.goto(`${uiOrigin}/ui.html`);
  await page.evaluate(() => {
    window.__posted = [];
    const orig = window.postMessage.bind(window);
    window.postMessage = (msg, target) => {
      if (msg?.pluginMessage) window.__posted.push(msg.pluginMessage);
      return orig(msg, target);
    };
  });

  // Switch to URL to Figma tab (Clipboard is the default primary tab), then paste URL.
  await page.locator("#tab-url").click();
  await page.evaluate(async (u) => navigator.clipboard.writeText(u), appUrl);
  await page.locator("#url-input").focus();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
  assert.equal(await page.locator("#url-input").inputValue(), appUrl);
  assert.equal(await page.locator("#conn").textContent(), "Browser extension not detected");

  // Arm Desktop (1920) + Mobile (390) queue.
  await page.locator('input[value="Current"]').uncheck();
  await page.locator('input[value="Desktop:1920:1080"]').check();
  await page.locator('input[value="Mobile:390:844"]').check();
  await page.locator("#import-url").click();
  assert.equal(await page.locator("#conn").textContent(), "Waiting for browser capture");

  const pasteIntoBox = async (text) => {
    await page.locator("#paste-box").focus();
    await page.evaluate((raw) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", raw);
      document
        .querySelector("#paste-box")
        .dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          }),
        );
    }, text);
  };

  // Reject wrong website capture cleanly WITHOUT advancing queue or clobbering #url-input.
  await pasteIntoBox(wrongSiteRaw);
  assert.equal(await page.locator("#conn").textContent(), "Import failed");
  assert.match(await page.locator('p[role="status"]').textContent(), /Wrong website/);
  assert.equal(await page.locator("#url-input").inputValue(), appUrl);

  // Reject Mobile capture submitted while expecting Desktop (1440).
  await pasteIntoBox(mobileRaw);
  assert.equal(await page.locator("#conn").textContent(), "Import failed");
  assert.match(await page.locator('p[role="status"]').textContent(), /Wrong viewport/);

  // Accept valid Desktop capture -> advances only after sandbox confirms done.
  await pasteIntoBox(desktopRaw);
  const sent1 = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(sent1.type, "import");
  assert.equal(sent1.placeAfter, false);

  // Duplicate captureId MUST be rejected even before/after completion.
  await page.evaluate((ch) => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          pluginMessage: {
            channel: ch,
            requestId: window.__posted.at(-1).requestId,
            done: true,
            jobState: "completed",
            status: "Imported Desktop",
          },
        },
      }),
    );
  }, sent1.channel);

  await pasteIntoBox(desktopRaw);
  assert.equal(await page.locator("#conn").textContent(), "Import failed");
  assert.match(await page.locator('p[role="status"]').textContent(), /Duplicate capture rejected/);

  // Accept valid Mobile capture -> completes queue cleanly.
  await pasteIntoBox(mobileRaw);
  const sent2 = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(sent2.placeAfter, true);
  await page.evaluate((ch) => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          pluginMessage: {
            channel: ch,
            requestId: window.__posted.at(-1).requestId,
            done: true,
            jobState: "completed",
            status: "Imported Mobile",
          },
        },
      }),
    );
  }, sent2.channel);
  assert.equal(await page.locator("#conn").textContent(), "Import completed");
  assert.equal(await page.locator("#url-guide").isHidden(), true);

  // 4. Switch to Image Reference tab, stage file, select Image Only, and verify raster import message.
  await page.locator("#tab-img").click();
  await page.locator("#img-file").setInputFiles("fixtures/tide.png");
  await page.waitForFunction(() => !document.querySelector("#reconstruct-btn").disabled);
  assert.equal(
    await page.evaluate(() => window.__posted.some((m) => m.type === "import-image")),
    false,
  );
  await page.locator('input[name="recon-mode"][value="image-only"]').check();
  await page.locator("#reconstruct-btn").click();
  await page.waitForFunction(() => window.__posted.at(-1)?.type === "import-image");
  const imgSent = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(imgSent.width, 744);
  assert.equal(imgSent.height, 420);
  await page.evaluate((ch) => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          pluginMessage: {
            channel: ch,
            requestId: window.__posted.at(-1).requestId,
            done: true,
            jobState: "completed",
            status: "Imported raster image reference",
          },
        },
      }),
    );
  }, imgSent.channel);
  await page.waitForFunction(() => /completed|Imported/i.test(document.querySelector("#conn").textContent));

  // 5. End-to-end automated loopback bridge + extension multi-viewport capture + Figma VM import.
  const extCtx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 800 },
    args,
  });
  t.after(() => extCtx.close());
  const sw =
    extCtx.serviceWorkers()[0] ||
    (await extCtx.waitForEvent("serviceworker", { timeout: 12000 }));
  const extTab = await extCtx.newPage();
  await extTab.goto(appUrl);
  await extTab.evaluate(() =>
    Promise.all(Array.from(document.images, (i) => i.decode())),
  );
  await extTab.bringToFront();

  const original=await sw.evaluate(()=>chrome.windows.getLastFocused())
  console.log("window",original)
  await pair(extCtx,sw,extTab,bridge)
 const client=crypto.randomUUID()
  // Wait until bridge sees connected extension.
  for (let i = 0; i < 30; i++) {
    const h = await fetch(`${bridge.url}/api/health`, {
      headers: { "X-To-Figma-Token": bridge.token },
    }).then((r) => r.json());
    if (h.extensionConnected) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  // Create bridge job for Desktop + Tablet + Mobile via HTTP API and wait for completion.
  const jobRes = await fetch(`${bridge.url}/api/jobs`, {
    method: "POST",
    headers: {
      "Content-Type":"application/json", "X-Client-Id":client,
      "X-To-Figma-Token": bridge.token,
    },
    body: JSON.stringify({
      url: appUrl,
      viewports: [
        { label: "Desktop", width: 1920, height: 1080 },
        { label: "Tablet", width: 768, height: 1024 },
        { label: "Mobile", width: 390, height: 844 },
      ],
      options: {allowFrame:true, fullPage: true, includeScrollable: true },
    }),
  }).then((r) => r.json());

  let finalJob;
  for (let i = 0; i < 80; i++) {
    finalJob = await fetch(`${bridge.url}/api/jobs/${jobRes.requestId}`, {
      headers: { "X-To-Figma-Token": bridge.token,"X-Client-Id":client },
    }).then((r) => r.json());
    if (["completed","partial","expired"].includes(finalJob.status) || finalJob.status === "failed") break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(["completed","partial"].includes(finalJob.status),JSON.stringify(finalJob))
 assert.deepEqual(finalJob.failedViewports,[])
 finalJob.raw=""
 for(let i=0;i<finalJob.chunks;i++) finalJob.raw+=(await fetch(bridge.url+"/api/jobs/"+jobRes.requestId+"/chunk/"+i,{headers:{"X-Client-Id":client,"X-To-Figma-Token":bridge.token}}).then(r=>r.json())).data
 const variants=JSON.parse(finalJob.raw.slice(11)).variants
 assert.deepEqual(variants.map(v=>[v.viewport.width,v.viewport.height]),[[1920,1080],[768,1024],[390,844]])
 assert.deepEqual(variants.map(v=>allLayers(v.root).find(n=>n.name==="Sidebar")?.box.w),[220,168,390])
 console.log("Measured",variants.map(v=>[v.meta.captureType,v.viewport]),finalJob.restoration)
  assert.ok(finalJob.raw.startsWith("TO-FIGMA/1 "));

  assert.equal(finalJob.restoration,"")

  // A saved bundle is imported from a file, not from the clipboard. It must keep
  // its three viewports and not be treated as a duplicate queue paste.
  const beforeFile = await page.evaluate(() => window.__posted.length);
  await page.setInputFiles("#bundle-file", {
    name: "to-figma-bundle.json",
    mimeType: "application/json",
    buffer: Buffer.from(finalJob.raw, "utf8"),
  });
  await page.locator('#clip-vp-list input').nth(2).waitFor();
  assert.equal(await page.locator('#clip-viewports').isVisible(),true);
  assert.equal(await page.evaluate(()=>window.__posted.length),beforeFile);
  await page.locator('#clip-vp-list input').nth(1).uncheck();
  await page.locator('#clip-import').click();
  await page.waitForFunction(
    (n) => window.__posted.length > n,
    beforeFile,
    { timeout: 15000 },
  );
  const fromFile = await page.evaluate(() => window.__posted.at(-1));
  assert.equal(fromFile.type, "import");
  assert.equal(fromFile.raw, finalJob.raw, "The file is imported unchanged");
  assert.deepEqual(fromFile.selectedViewportIndices,[0,2]);
  assert.match(
    await page.locator("#bundle-name").textContent(),
    /to-figma-bundle\.json/,
  );
  assert.deepEqual(await sw.evaluate(()=>chrome.windows.getLastFocused()),original)
  const p = plugin();
  await p.send({
    type: "import",
    requestId: jobRes.requestId,
    raw: finalJob.raw,
    mode: "smart",
    designSystem: true,
    components: false,
  });
  const pm = p.messages.at(-1);
  assert.ok(pm.done, pm.status);
  assert.equal(pm.jobState, "completed");
  assert.deepEqual([...pm.report.succeededViewports], [
    "1920×1080",
    "768×1024",
    "390×844",
  ]);
  const roots = p.figma.currentPage.selection;
  assert.equal(roots.length, 3);
  assert.ok(roots.every((r) => r.name.includes("×")));
 const jobUrl=bridge.url+"/api/jobs/"+jobRes.requestId
 const headers={"X-Client-Id":client,"X-To-Figma-Token":bridge.token}
 assert.ok(finalJob.chunks>1)
 assert.equal((await fetch(jobUrl+"/ack",{method:"POST",headers})).status,200)
 assert.equal((await fetch(jobUrl,{headers})).status,404)

});

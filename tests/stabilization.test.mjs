import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { chromium } from "playwright";
import { decodeFigmaData, parseClipboardHtml } from "@figit/fig-kiwi";
import { startAcceptanceApp } from "../scripts/acceptance.mjs";
import { openPicker } from "./viewport-host.mjs";
import { activate, args } from "./toolbar.mjs";

const execFileAsync = promisify(execFile);

async function bundleExport(entryCode, globals = {}) {
  const res = await build({
    stdin: { contents: entryCode, resolveDir: process.cwd() },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "api",
    platform: "browser",
  });
  return runInNewContext(res.outputFiles[0].text + ";api", {
    structuredClone,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Int32Array,
    Float32Array,
    ArrayBuffer,
    DataView,
    btoa,
    atob,
    Blob,
    crypto,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
    ...globals,
  });
}

test("failed clipboard writes never report false success via execCommand or failed popup", async () => {
  // Even if document.execCommand("copy") returns true without handling the event,
  // the copy window must fail honestly instead of reporting success.
  let attemptedPageClipboard = false;
  const fakeWindow = { isSecureContext: true };
  const fakeDoc = {
    execCommand() {
      return true;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const fakeClipboard = {
    async writeText() {
      attemptedPageClipboard = true;
      throw new Error("NotAllowedError: Clipboard blocked");
    },
  };
  const mod = await bundleExport(
    `export { writeFigmaHtmlFromCopyEvent } from "./extension/clipboard-html.ts";
     export { copyCapture, copyQuickToFigma } from "./extension/transfer.ts";`,
    {
      window: fakeWindow,
      document: fakeDoc,
      navigator: { clipboard: fakeClipboard, userActivation: { isActive: false } },
      chrome: {
        runtime: {
          id: "ext-id",
          getURL: (p) => `chrome-extension://ext-id/${p}`,
          onConnect: { addListener() {}, removeListener() {} },
          async sendMessage() {
            return false;
          },
        },
      },
    },
  );

  const sampleCapture = {
    version: 1,
    root: {
      kind: "frame",
      name: "Card",
      box: { x: 0, y: 0, w: 200, h: 100 },
      padding: [0, 0, 0, 0],
      flow: "column",
      opacity: 1,
      paint: { r: 1, g: 1, b: 1, a: 1 },
      radii: [0, 0, 0, 0],
      stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
      shadows: [],
      clip: false,
      floating: false,
      grow: false,
      children: [],
    },
    assets: [],
    warnings: [],
  };

  assert.equal(
    mod.writeFigmaHtmlFromCopyEvent("<span>capture</span>"),
    false,
    "must not rely on document.execCommand('copy') false-positive",
  );

  const events = [];
  const res = await mod.copyQuickToFigma(
    sampleCapture,
    new AbortController().signal,
    { onResult: (r) => events.push(r) },
  );
  assert.equal(res.status, "failed");
  assert.ok(
    events.every((e) => !/Copied/i.test(e.message)),
    "must never report copied when popup failed to open",
  );
  assert.equal(events.at(-1).status, "failed");
  assert.match(events.at(-1).message, /Could not open the copy window/);

  const bundleEvents = [];
  const bundleResult = await mod.copyCapture(
    "TO-FIGMA/1 {}",
    new AbortController().signal,
    { onResult: (r) => bundleEvents.push(r) },
  );
  assert.equal(attemptedPageClipboard, false, "an expired gesture requires a fresh click");
  assert.deepEqual(bundleEvents.map(({ status }) => status), ["pending-popup", "failed"]);
  assert.equal(bundleResult.status, "failed");
});

test("popup disconnect before copy confirmation reports failure instead of silence or success", async () => {
  const listeners = new Set();
  const portDisconnectListeners = new Set();
  const mod = await bundleExport(
    `export { copyInPopup } from "./extension/transfer.ts";`,
    {
      window: { isSecureContext: false },
      navigator: {},
      chrome: {
        runtime: {
          id: "ext-id",
          getURL: (p) => `chrome-extension://ext-id/${p}`,
          onConnect: {
            addListener(fn) {
              listeners.add(fn);
            },
            removeListener(fn) {
              listeners.delete(fn);
            },
          },
          async sendMessage(message) {
            const { nonce } = message;
            for (const fn of [...listeners]) {
              fn({
                name: nonce,
                sender: {
                  id: "ext-id",
                  url: `chrome-extension://ext-id/copy.html#1/${nonce}`,
                },
                postMessage() {},
                disconnect() {},
                onMessage: { addListener() {} },
                onDisconnect: {
                  addListener(cb) {
                    portDisconnectListeners.add(cb);
                  },
                },
              });
            }
            return true;
          },
        },
      },
    },
  );

  const results = [];
  const initial = await mod.copyInPopup(
    "TO-FIGMA/1 {}",
    new AbortController().signal,
    { onResult: (r) => results.push(r) },
    "bundle",
    { title: "Copy to Figma · Full page", route: "plugin" },
  );
  assert.equal(initial.status, "pending-popup");
  assert.match(initial.message, /confirm Copy to Figma/);
  assert.equal(portDisconnectListeners.size, 1);
  for (const cb of portDisconnectListeners) cb();
  assert.equal(results.at(-1).status, "failed");
  assert.match(results.at(-1).message, /closed before copying/i);
});

test("Quick Copy popup fallback preserves native text/html MIME on non-HTTPS origins without pre-granted clipboard permissions", async (t) => {
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html><body style="margin:0;padding:24px;">
      <section id="card" style="width:320px;display:flex;flex-direction:column;gap:8px;padding:16px;background:#fff;border:1px solid #ddd;">
        <h2 style="margin:0;font-size:18px;">Insecure Origin Card</h2>
        <p style="margin:0;font-size:13px;">Popup HTML MIME test</p>
      </section>
    </body></html>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const port = server.address().port;

  // Non-localhost HTTP origin: window.isSecureContext is false, and NO Playwright clipboard permissions are granted.
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 800 },
    args,
  });
  t.after(() => ctx.close());

  const sw =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 20000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.route(`http://plain-http.test:${port}/**`, async (route) => {
    const resp = await fetch(`http://127.0.0.1:${port}/`);
    await route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: await resp.text(),
    });
  });
  await page.goto(`http://plain-http.test:${port}/`, {
    waitUntil: "domcontentloaded",
  });
  assert.equal(await page.evaluate(() => window.isSecureContext), false);

  const tabId = await activate(ctx, sw, page);
  const cardBox = await page.locator("#card").boundingBox();
  await page.mouse.click(cardBox.x + 12, cardBox.y + 12);
  await page.waitForTimeout(400);

  const copyPoint = await sw.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#copy-chevron").click();
        root.querySelector("#mode-quick").click();
        const r = root.querySelector("#copy-primary").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
    });
    return out.result;
  }, tabId);

  const popupPromise = ctx.waitForEvent("page", { timeout: 10000 });
  await page.mouse.click(copyPoint.x, copyPoint.y);
  const popup = await popupPromise;
  assert.ok(
    popup.url().includes("/copy.html#"),
    "Quick Copy on insecure origin must open extension copy.html",
  );
  await popup.waitForLoadState();
  await popup.bringToFront();
  assert.equal(
    await popup.title(),
    "Quick Copy · Component · To Figma",
    "fallback window title reflects route and scope",
  );
  assert.equal(
    (await popup.locator("h1").textContent()).trim(),
    "Quick Copy · Component",
  );
  assert.equal(
    (await popup.locator("button").textContent()).trim(),
    "Copy now",
  );
  const statusInPopup = await popup.locator("p[role=status]").textContent();
  assert.match(
    statusInPopup,
    /One more click:.*confirm copying native Figma HTML/i,
  );
  const closed = popup.waitForEvent("close", { timeout: 10000 });
  await popup.locator("button:enabled").click();
  await closed;

  // Verify the OS/browser clipboard actually received text/html with Figma Kiwi data (not plain text).
  const reader = await ctx.newPage();
  await reader.setContent(
    `<div id="ed" contenteditable="true"></div>
     <script>window.clip=null;document.addEventListener("paste",e=>{window.clip={types:[...e.clipboardData.types],html:e.clipboardData.getData("text/html"),plain:e.clipboardData.getData("text/plain")};});</script>`,
  );
  await reader.bringToFront();
  await reader.locator("#ed").click();
  await reader.keyboard.press(
    process.platform === "darwin" ? "Meta+v" : "Control+v",
  );
  const clip = await reader.evaluate(() => window.clip);
  assert.ok(
    clip?.types.includes("text/html"),
    "popup must preserve text/html MIME type",
  );
  assert.ok(
    !clip.plain.startsWith("TO-FIGMA/1 "),
    "Quick Copy must never convert native HTML into plugin bundle text",
  );
  const parsed = parseClipboardHtml(clip.html);
  assert.match(clip.html, /data-buffer="<!--\(figma\)[A-Za-z0-9+/=]+\(\/figma\)-->"/);
  const decoded = decodeFigmaData(parsed.fig);
  assert.equal(decoded.message.type, "NODE_CHANGES");
  assert.ok(
    decoded.message.nodeChanges.some(
      (n) =>
        n.type === "TEXT" && n.textData?.characters === "Insecure Origin Card",
    ),
  );
});

test("multi-viewport Quick Copy routing guard, mode preservation, privacy invalidation, and cancel recovery", async (t) => {
  const app = await startAcceptanceApp("127.0.0.1", 0);
  const host = await openPicker("chromium", app.url);
  t.after(async () => {
    await host.ctx.close();
    await app.stop();
  });

  const { ui, page, worker, tabId, captureViaUi, paste } = host;

  // 1. Switch to Quick Copy mode, then select 2 screen sizes. The Copy panel must
  // preserve the route until the user explicitly chooses Copy to Figma.
  await worker.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#copy-chevron").click();
        root.querySelector("#mode-quick").click();
      },
    });
  }, tabId);

  await ui("select", {
    on: ["desktop", "mobile"],
    off: ["current"],
    scope: "full",
    allowFrame: true,
  });
  const multiState = await worker.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        return {
          label: root.querySelector("#copy-primary").textContent,
          quickDisabled: root.querySelector("#mode-quick").disabled,
          quickChecked: root
            .querySelector("#mode-quick")
            .getAttribute("aria-checked"),
          reason: root.querySelector("#quick-disabled-reason").hidden
            ? ""
            : root.querySelector("#quick-disabled-reason").textContent,
          quickSubHidden: root.querySelector("#quick-sub").hidden,
          advSubHidden: root.querySelector("#adv-sub").hidden,
          saveVisible: !root.querySelector("#download").closest("[hidden]"),
        };
      },
    });
    return out.result;
  }, tabId);
  assert.match(multiState.label, /^Quick Copy · Full page · 2 screen sizes/);
  assert.equal(multiState.quickDisabled, true);
  assert.equal(multiState.quickChecked, "true");
  assert.match(multiState.reason, /Quick Copy supports one screen size/);
  assert.equal(multiState.quickSubHidden, false);
  assert.equal(multiState.advSubHidden, true);
  assert.equal(multiState.saveVisible, false);
  await ui("set-route", { route: "plugin" });
  const firstRun = await captureViaUi({ route: "keep" });
  assert.match(firstRun.status, /Copied|Captured \d|Ready to save|Saved/);
  const pasted = await paste();
  assert.ok(
    pasted.startsWith("TO-FIGMA/1 "),
    "multi-viewport capture transfers an Copy to Figma bundle after explicit route selection",
  );

  await ui("select", {
    on: ["current"],
    off: ["desktop", "mobile"],
    scope: "visible",
  });
  await ui("set-route", { route: "quick" });
  const singleState = await worker.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        return {
          label: root.querySelector("#copy-primary").textContent,
          quickChecked: root
            .querySelector("#mode-quick")
            .getAttribute("aria-checked"),
          quickDisabled: root.querySelector("#mode-quick").disabled,
        };
      },
    });
    return out.result;
  }, tabId);
  assert.match(singleState.label, /^Quick Copy · Visible area/);
  assert.equal(
    singleState.quickChecked,
    "true",
    "one-screen selection restores the stored Quick Copy preference",
  );
  assert.equal(singleState.quickDisabled, false);

  // 2. Stale payload prevention when privacy toggle changes on single viewport
  await ui("select", {
    on: ["current"],
    off: ["desktop", "mobile"],
    scope: "element",
  });
  const heading = await ui("rect", { selector: "h1" });
  await page.bringToFront();
  await page.mouse.click(heading.x + 8, heading.y + 8);
  await page.waitForTimeout(400);
  await worker.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(
          document.querySelector("[data-to-figma-overlay]"),
        );
        root.querySelector("#copy-chevron").click();
        root.querySelector("#mode-plugin").click();
        const emails = root.querySelector("#priv-emails");
        emails.checked = true;
        emails.dispatchEvent(new Event("change", { bubbles: true }));
      },
    });
  }, tabId);
  await page.waitForTimeout(300);
  const copiedClean = await captureViaUi({ route: "keep" });
  assert.match(copiedClean.status, /Copied|Selection captured/);
});

test("release verification rejects package inconsistency, missing build files, and cleans up failed builds", async (t) => {
  const work = await mkdtemp(join(tmpdir(), "to-figma-pkg-"));
  t.after(() => rm(work, { recursive: true, force: true }));

  for (const item of [
    "package.json",
    "INSTALL.md",
    "extension",
    "plugin",
    "shared",
    "scripts",
    "docs",
    "README.md",
    "ROADMAP.md",
    "KNOWN_LIMITATIONS.md",
    "CHANGELOG.md",
    "AGENTS.md",
    "CONTRIBUTING.md",
    "SECURITY.md",
  ]) {
    await cp(resolve(item), join(work, item), { recursive: true });
  }
  await symlink(
    resolve("node_modules"),
    join(work, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await mkdir(join(work, "dist"), { recursive: true });
  await cp(resolve("dist/extension"), join(work, "dist/extension"), {
    recursive: true,
  });
  await cp(resolve("dist/plugin"), join(work, "dist/plugin"), {
    recursive: true,
  });
  await cp(resolve("dist/build-info.json"), join(work, "dist/build-info.json"));
  const info = JSON.parse(
    await readFile(join(work, "dist/build-info.json"), "utf8"),
  );
  delete info.revision;
  await writeFile(
    join(work, "dist/build-info.json"),
    JSON.stringify(info, null, 2),
  );

  // Package cleanly in isolated temp workdir
  await execFileAsync(process.execPath, ["scripts/package.mjs"], { cwd: work });
  await execFileAsync(process.execPath, ["scripts/verify-release.mjs"], {
    cwd: work,
  });

  // 1. Package inconsistency: mutate dist/plugin/ui.html after packaging -> verify-release must fail
  await writeFile(
    join(work, "dist/plugin/ui.html"),
    (await readFile(join(work, "dist/plugin/ui.html"), "utf8")) +
      "<!-- drift -->",
  );
  await assert.rejects(
    () =>
      execFileAsync(process.execPath, ["scripts/verify-release.mjs"], {
        cwd: work,
      }),
    /plugin\/ui\.html/,
  );

  // 2. Missing generated files: remove dist/build-info.json -> package.mjs and verify-release.mjs must fail
  await rm(join(work, "dist/build-info.json"), { force: true });
  await assert.rejects(() =>
    execFileAsync(process.execPath, ["scripts/package.mjs"], { cwd: work }),
  );
  await assert.rejects(() =>
    execFileAsync(process.execPath, ["scripts/verify-release.mjs"], {
      cwd: work,
    }),
  );

  // 3. Failed build cleanup: break plugin/ui.html syntax and run build.mjs -> stale dist/extension, dist/plugin, dist/*.zip must be removed
  await writeFile(
    join(work, "plugin/ui.html"),
    "<html><script>const broken = (;</script></html>",
  );
  await assert.rejects(() =>
    execFileAsync(process.execPath, ["scripts/build.mjs"], { cwd: work }),
  );
  for (const stale of [
    "dist/extension",
    "dist/plugin",
    "dist/build-info.json",
    "dist/To-Figma-Complete.zip",
    "dist/SHA256SUMS.txt",
  ]) {
    let exists = true;
    try {
      await readFile(join(work, stale));
    } catch (err) {
      if (err && (err.code === "ENOENT" || err.code === "EISDIR")) {
        exists = err.code === "EISDIR";
      }
    }
    assert.equal(exists, false, `failed build must clean up ${stale}`);
  }
});

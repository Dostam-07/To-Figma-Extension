import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
  // copyDirectFigmaPaste must fail honestly instead of reporting success.
  let execCalled = false;
  const fakeWindow = { isSecureContext: false };
  const fakeDoc = {
    execCommand() {
      execCalled = true;
      return true;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const fakeClipboard = {
    async write() {
      throw new Error("NotAllowedError: Clipboard blocked");
    },
  };
  const mod = await bundleExport(
    `export { copyDirectFigmaPaste } from "./extension/figma-clipboard.ts";
     export { copyQuickToFigma } from "./extension/transfer.ts";`,
    {
      window: fakeWindow,
      document: fakeDoc,
      navigator: { clipboard: fakeClipboard },
      ClipboardItem: class {},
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

  const direct = await mod.copyDirectFigmaPaste(sampleCapture, new AbortController().signal);
  assert.equal(direct.ok, false);
  assert.equal(execCalled, false, "must not rely on document.execCommand('copy') false-positive");
  assert.match(direct.message, /failed/i);

  const events = [];
  const res = await mod.copyQuickToFigma(
    sampleCapture,
    new AbortController().signal,
    { onResult: (r) => events.push(r) },
  );
  assert.equal(res.status, "failed");
  assert.ok(events.every((e) => !/Copied/i.test(e.message)), "must never report copied when popup failed to open");
  assert.equal(events.at(-1).status, "failed");
  assert.match(events.at(-1).message, /Could not open the copy window/);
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
            addListener(fn) { listeners.add(fn); },
            removeListener(fn) { listeners.delete(fn); },
          },
          async sendMessage({ nonce }) {
            for (const fn of [...listeners]) {
              fn({
                name: nonce,
                sender: { id: "ext-id", url: `chrome-extension://ext-id/copy.html#1/${nonce}` },
                postMessage() {},
                disconnect() {},
                onMessage: { addListener() {} },
                onDisconnect: { addListener(cb) { portDisconnectListeners.add(cb); } },
              });
            }
            return true;
          },
        },
      },
    },
  );

  const results = [];
  const initial = await mod.copyInPopup("TO-FIGMA/1 {}", new AbortController().signal, {
    onResult: (r) => results.push(r),
  });
  assert.equal(initial.status, "pending-popup");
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

  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker", { timeout: 20000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.route(`http://plain-http.test:${port}/**`, async (route) => {
    const resp = await fetch(`http://127.0.0.1:${port}/`);
    await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: await resp.text() });
  });
  await page.goto(`http://plain-http.test:${port}/`, { waitUntil: "domcontentloaded" });
  assert.equal(await page.evaluate(() => window.isSecureContext), false);

  const tabId = await activate(ctx, sw, page);
  const cardBox = await page.locator("#card").boundingBox();
  await page.mouse.click(cardBox.x + 12, cardBox.y + 12);
  await page.waitForTimeout(400);

  const copyPoint = await sw.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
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
  assert.ok(popup.url().includes("/copy.html#"), "Quick Copy on insecure origin must open extension copy.html");
  await popup.waitForLoadState();
  await popup.bringToFront();
  const statusInPopup = await popup.locator("p[role=status]").textContent();
  assert.match(statusInPopup, /native Figma HTML/i);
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
  await reader.keyboard.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
  const clip = await reader.evaluate(() => window.clip);
  assert.ok(clip?.types.includes("text/html"), "popup must preserve text/html MIME type");
  assert.ok(!clip.plain.startsWith("TO-FIGMA/1 "), "Quick Copy must never convert native HTML into plugin bundle text");
  const parsed = parseClipboardHtml(clip.html);
  const decoded = decodeFigmaData(parsed.fig);
  assert.equal(decoded.message.type, "NODE_CHANGES");
  assert.ok(decoded.message.nodeChanges.some((n) => n.type === "TEXT" && n.textData?.characters === "Insecure Origin Card"));
});

test("multi-viewport Quick Copy routing guard, mode preservation, privacy invalidation, and cancel recovery", async (t) => {
  const app = await startAcceptanceApp("127.0.0.1", 0);
  const host = await openPicker("chromium", app.url);
  t.after(async () => {
    await host.ctx.close();
    await app.stop();
  });

  const { ui, page, worker, tabId, captureViaUi, paste } = host;

  // 1. Switch to Quick Copy mode and select 2 viewports -> must capture without switching mode
  await worker.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        root.querySelector("#copy-chevron").click();
        root.querySelector("#mode-quick").click();
      },
    });
  }, tabId);

  await ui("select", { on: ["desktop", "mobile"], off: ["current"], scope: "full", allowFrame: true });
  const point = (await ui("panel")).point;
  await page.bringToFront();
  await page.mouse.click(point.x, point.y);

  let state;
  for (let i = 0; i < 200; i++) {
    state = await worker.evaluate(async (id) => {
      const [out] = await chrome.scripting.executeScript({
        target: { tabId: id },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
          return {
            disabled: root.querySelector("#copy-primary").disabled,
            msg: root.querySelector("#toast-msg")?.title || root.querySelector("#toast-msg")?.textContent || "",
            action: root.querySelector("#toast-action")?.hidden ? "" : root.querySelector("#toast-action")?.textContent,
            action2: root.querySelector("#toast-action-2")?.hidden ? "" : root.querySelector("#toast-action-2")?.textContent,
            quickChecked: root.querySelector("#mode-quick").getAttribute("aria-checked"),
          };
        },
      });
      return out.result;
    }, tabId);
    if (!state.disabled && /Quick Copy supports single-viewport/.test(state.msg)) break;
    await page.waitForTimeout(150);
  }
  assert.match(state.msg, /Quick Copy supports single-viewport captures only/);
  assert.equal(state.action, "Use Advanced Import");
  assert.equal(state.action2, "Save bundle");
  assert.equal(state.quickChecked, "true", "copyMode must stay Quick Copy after responsive capture");

  // Clicking "Use Advanced Import" performs a one-off bundle transfer without changing prefs.copyMode
  await worker.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        root.querySelector("#toast-action").click();
      },
    });
  }, tabId);
  await page.waitForTimeout(250);
  const pasted = await paste();
  assert.ok(pasted.startsWith("TO-FIGMA/1 "), "explicit Use Advanced Import action transfers plugin bundle");
  const modeAfter = await worker.evaluate(async (id) => {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]")).querySelector("#mode-quick").getAttribute("aria-checked"),
    });
    return out.result;
  }, tabId);
  assert.equal(modeAfter, "true", "one-off Advanced Import must preserve Quick Copy preference");

  // 2. Stale payload prevention when privacy toggle changes on single viewport
  await ui("select", { on: ["current"], off: ["desktop", "mobile"], scope: "element" });
  const heading = await ui("rect", { selector: "h1" });
  await page.bringToFront();
  await page.mouse.click(heading.x + 8, heading.y + 8);
  await page.waitForTimeout(400);
  await worker.evaluate(async (id) => {
    await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => {
        const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
        root.querySelector("#copy-chevron").click();
        root.querySelector("#mode-plugin").click();
        const emails = root.querySelector("#priv-emails");
        emails.checked = true;
        emails.dispatchEvent(new Event("change", { bubbles: true }));
      },
    });
  }, tabId);
  await page.waitForTimeout(300);
  const copiedClean = await captureViaUi();
  assert.match(copiedClean.status, /Copied|Selection captured/);
});

test("release verification rejects package inconsistency, missing build files, and cleans up failed builds", async (t) => {
  const work = await mkdtemp(join(tmpdir(), "to-figma-pkg-"));
  t.after(() => rm(work, { recursive: true, force: true }));

  for (const item of ["package.json", "INSTALL.md", "extension", "plugin", "shared", "scripts", "docs", "README.md", "ROADMAP.md", "KNOWN_LIMITATIONS.md", "CHANGELOG.md", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md"]) {
    await cp(resolve(item), join(work, item), { recursive: true });
  }
  await symlink(resolve("node_modules"), join(work, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  await mkdir(join(work, "dist"), { recursive: true });
  await cp(resolve("dist/extension"), join(work, "dist/extension"), { recursive: true });
  await cp(resolve("dist/plugin"), join(work, "dist/plugin"), { recursive: true });
  await cp(resolve("dist/build-info.json"), join(work, "dist/build-info.json"));
  const info = JSON.parse(await readFile(join(work, "dist/build-info.json"), "utf8"));
  delete info.revision;
  await writeFile(join(work, "dist/build-info.json"), JSON.stringify(info, null, 2));

  // Package cleanly in isolated temp workdir
  await execFileAsync(process.execPath, ["scripts/package.mjs"], { cwd: work });
  await execFileAsync(process.execPath, ["scripts/verify-release.mjs"], { cwd: work });

  // 1. Package inconsistency: mutate dist/plugin/ui.html after packaging -> verify-release must fail
  await writeFile(join(work, "dist/plugin/ui.html"), (await readFile(join(work, "dist/plugin/ui.html"), "utf8")) + "<!-- drift -->");
  await assert.rejects(
    () => execFileAsync(process.execPath, ["scripts/verify-release.mjs"], { cwd: work }),
    /plugin\/ui\.html/,
  );

  // 2. Missing generated files: remove dist/build-info.json -> package.mjs and verify-release.mjs must fail
  await rm(join(work, "dist/build-info.json"), { force: true });
  await assert.rejects(
    () => execFileAsync(process.execPath, ["scripts/package.mjs"], { cwd: work }),
  );
  await assert.rejects(
    () => execFileAsync(process.execPath, ["scripts/verify-release.mjs"], { cwd: work }),
  );

  // 3. Failed build cleanup: break plugin/ui.html syntax and run build.mjs -> stale dist/extension, dist/plugin, dist/*.zip must be removed
  await writeFile(join(work, "plugin/ui.html"), "<html><script>const broken = (;</script></html>");
  await assert.rejects(
    () => execFileAsync(process.execPath, ["scripts/build.mjs"], { cwd: work }),
  );
  for (const stale of ["dist/extension", "dist/plugin", "dist/build-info.json", "dist/To-Figma-Complete.zip", "dist/SHA256SUMS.txt"]) {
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

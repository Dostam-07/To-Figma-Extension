import {activate,dir,args,pair} from "./toolbar.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { dashboard, resources, standalone } from "./dashboard-fixture.mjs";
import { plugin } from "./contract.mjs";

const base = "artifacts/local/";
const desktop = process.env.DASHBOARD_DESKTOP === "1";
function layers(d) {
  return [d, ...d.children.flatMap(layers)];
}

async function verify(raw, variant) {
  assert.ok(
    raw.startsWith("TO-FIGMA/1 "),
    "The clipboard should contain the captured design",
  );
  const data = JSON.parse(raw.slice("TO-FIGMA/1 ".length));
  const nodes = layers(data.root);
  console.log(
    variant,
    data.root.box,
    data.assets.length,
    "unique assets",
    nodes.length,
    "layers",
    data.warnings,
  );
  assert.equal(data.root.name, "Scroll and asset fixture");
  assert.equal(
    nodes.filter(
      (n) => n.name.startsWith("Row ") && /^Row [0-9]+$/.test(n.name),
    ).length,
    14,
  );
  assert.ok(nodes.some((n) => n.text?.value === "Cell A14"));
  assert.ok(nodes.some((n) => n.text?.value === "Media 6"));
  const scrolls = nodes.filter((n) => n.scroll);
  assert.ok(scrolls.some((n) => n.scroll.height === 672 && n.scroll.vertical));
  assert.ok(
    scrolls.some((n) => n.scroll.width === 1400 && n.scroll.horizontal),
  );
  assert.ok(
    nodes.filter((n) => n.text).every((n) => n.text.family === "Inter"),
  );
  assert.equal(data.assets.length, 6);
  assert.ok(nodes.find((n) => n.name === "Media 2 artwork").background);
  // The local SVG image is captured as vector markup, not as a raster asset.
  const vector = nodes.find((n) => n.name === "Local SVG");
  assert.equal(vector?.kind, "svg");
  assert.match(vector.svg, /<svg/);
  assert.ok(vector.svg.includes('viewBox="0 0 80 80"'));
  const bodyWithoutSourceUrl = JSON.stringify({
    ...data,
    meta: { ...data.meta, sourceUrl: undefined },
  });
  // A vector asset carries the W3C namespace, which is not a source address.
  const withoutNamespaces = bodyWithoutSourceUrl.replace(
    /http:\\?\/\\?\/www\.w3\.org\\?\/[^"\\]*/gi,
    "",
  );
  assert.ok(
    !/(?:https?:|file:|blob:|data:image|LOCAL_PRIVATE_VALUE|LOCAL_HIDDEN_TEXT)/i.test(
      withoutNamespaces,
    ),
  );
  if (data.meta?.sourceUrl) {
    assert.ok(!/[?#]|SECRET_SESSION_TOKEN|LOCAL_PRIVATE_VALUE/i.test(data.meta.sourceUrl));
  }
  const p = plugin();
  await p.send({ type: "import", raw, mode: "smart" });
  const m = p.messages.at(-1);
  assert.ok(m.done, m.status);
  assert.equal(p.images.length, 6);
  assert.equal(
    p.nodes.filter((n) => n.fills?.some((f) => f.type === "IMAGE")).length,
    6,
  );
  assert.ok(
    p.nodes.some((n) => n.name === "Local SVG" && /<svg/.test(n.svg ?? "")),
    "the SVG image reaches Figma through createNodeFromSvg",
  );
  assert.equal(
    p.nodes.filter((n) => n.type === "TEXT").length,
    nodes.filter((n) => n.kind === "text").length,
  );
  assert.ok(p.nodes.filter((n) => n.layoutMode !== "NONE").length > 10);
  for (const scroll of scrolls) {
    const parent = p.nodes.find((n) => n.name === scroll.name);
    assert.ok(parent.clipsContent);
    assert.equal(parent.children[0].width, scroll.scroll.width);
    assert.equal(parent.children[0].height, scroll.scroll.height);
  }
  console.log("Recorder", m.status.split("\n").slice(0, 2));
  return nodes;
}
test("active-tab local regression fixture", async (t) => {
  const files = await resources();
  await standalone(files);
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: !desktop,
    viewport: { width: 1152, height: 960 },
    deviceScaleFactor: 1,
    args:["--force-device-scale-factor=1",...args],
  });
  t.after(() => ctx.close());
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 15000 }));
  async function fixture(url, width = 1152, html) {
    const page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    await page.setViewportSize({ width, height: 960 });
    if (html)
      await page.route(new URL(url).origin + "/**", (route) =>
        route.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
      );
    await page.goto(url);
    await page.waitForSelector("#workspace[data-ready=true]");
    await page.evaluate(async () => {
      await document.fonts.ready;
      if (!document.fonts.check("600 16px Inter"))
        throw Error("Inter unavailable");
      const trap = document.createElement("div");
      trap.innerHTML =
        "<input type=password value=LOCAL_PRIVATE_VALUE><span data-private>LOCAL_HIDDEN_TEXT</span>";
      for (const el of trap.children)
        el.style.cssText = "position:absolute;top:0;left:-500px";
      document.querySelector("#workspace").append(...trap.children);
    });
    await page.bringToFront();
    return page;
  }
  async function select(page, variant) {
    const root = page.locator("#workspace");
    await page.mouse.move(0, 0);
    await root.screenshot({
      path: base + variant + ".png",
      animations: "disabled",
    });
    const tabId=await activate(ctx,worker,page);
    await worker.evaluate(async (tabId) => {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
          root.querySelector("#copy-chevron").click();
          root.querySelector("#mode-plugin").click();
          root.querySelector("#copy-pop-close").click();
        },
      });
    }, tabId);
    if (variant === "studio.test") {
      const presets = await worker.evaluate(async (tabId) => {
        const [measurement] = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => {
            const overlay = document.querySelector("[data-to-figma-overlay]");
            const panel = chrome.dom.openOrClosedShadowRoot(overlay);
            panel.querySelector("#tool-responsive").click();
            const list = [...panel.querySelectorAll("#vp-grid .vp-row")]
              .filter((row) => row.getBoundingClientRect().width > 0)
              .map((row) => row.querySelector(".name").textContent);
            panel.querySelector("#vp-pop-close").click();
            return list;
          },
        });
        return measurement.result;
      }, tabId);
      assert.deepEqual(presets, [
        "Desktop / Web",
        "Tablet portrait",
        "Mobile",
        "Current viewport",
      ]);
    }
  if(variant==="file-relative"){
 const [x,y]=await worker.evaluate(async tabId=>(await chrome.scripting.executeScript({target:{tabId},func:()=>{
 const root=chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"))
 root.querySelector("#more-btn").click()
 const r=root.querySelector("#files").getBoundingClientRect()
 return [r.x+8,r.y+8]
 }}))[0].result,tabId)
 const cdp=await ctx.newCDPSession(page)
 await cdp.send("Page.enable")
 await cdp.send("Page.setInterceptFileChooserDialog",{enabled:true})
 await page.mouse.click(x,y)
 const doc=await cdp.send("DOM.getDocument",{depth:-1,pierce:true})
 function find(n){if(n.attributes?.includes("file-list"))return n;for(const c of [...(n.children||[]),...(n.shadowRoots||[])]){const f=find(c);if(f)return f}}
 const node=find(doc.root)
 assert.ok(node)
 await cdp.send("DOM.setFileInputFiles",{backendNodeId:node.backendNodeId,files:["fixtures/dashboard/orbit.svg","fixtures/tide.png"].map(f=>resolve(f))})
 await cdp.detach()
 }
    const pos = await root.boundingBox();
    // Select the top bar, then move up to include the whole active workspace.
    await page.mouse.click(pos.x + 5, pos.y + 10);
    await page.keyboard.press("ArrowUp");
    const state = () =>
      worker.evaluate(async (tabId) => {
        const [out] = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => {
            const overlay = chrome.dom.openOrClosedShadowRoot(
              document.querySelector("[data-to-figma-overlay]"),
            );
            const b = overlay.querySelector("#copy-primary"),
              r = b.getBoundingClientRect();
            const toastMsg = overlay.querySelector("#toast-msg");
            return {
              name: overlay.querySelector("#sel-name").textContent,
              status: toastMsg?.title || toastMsg?.textContent || "",
              x: r.left + r.width / 2,
              y: r.top + r.height / 2,
              ready: !b.disabled,
            };
          },
        });
        return out.result;
      }, tabId);
    let info = await state();
    for (let i = 0; i < 100 && !info.ready; i++) {
      await page.waitForTimeout(60);
      info = await state();
    }
    assert.ok(info.ready, info.status);
    assert.match(info.name, /· \d+ × \d+$/, info.name);
    const secure = await page.evaluate(() => window.isSecureContext);
    await page.mouse.click(info.x, info.y);
    let confirmed = false;
    for (let i = 0; i < 240; i++) {
      const popup = ctx.pages().find((candidate) =>
        candidate.url().startsWith("chrome-extension://") &&
        candidate.url().includes("/copy.html#"),
      );
      if (popup) {
        await popup.bringToFront();
        const closed = popup.waitForEvent("close", { timeout: 7000 });
        await popup.locator("button:enabled").click({ timeout: 7000 });
        await closed;
        confirmed = true;
        await page.bringToFront();
      }
      info = await state();
      if (/^(?:partial capture\. )?Copied/.test(info.status)) break;
      await page.waitForTimeout(50);
    }
    if (!secure) assert.ok(confirmed, "Insecure origins use the real confirmation window");
    assert.match(info.status, /^(?:partial capture\. )?Copied/);
    await page.keyboard.press("Escape");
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
  if (!desktop) {
    await t.test("IPv4 loopback · responsive mobile · dark modal", async () => {
      const app = await dashboard("127.0.0.1", 0, files);
      try {
        const page = await fixture(app.url, 390);
        await page.locator("#theme").click();
        await page.locator("#new").click();
        await select(page, "mobile");
        const nodes = await verify(await paste(), "mobile");
        assert.equal(nodes[0].box.w, 390);
        assert.ok(nodes.some((n) => n.name === "Test dialog" && n.box.w > 300));
        assert.ok(nodes.some((n) => n.text?.value === "Light mode"));
        await page.close();
      } finally {
        await app.stop();
      }
    });
    await t.test(
      "IPv6 loopback · retained scrolled offsets and offscreen content",
      async () => {
        const app = await dashboard("::1", 0, files);
        try {
          const page = await fixture(app.url);
          await page.evaluate(() => {
            document.querySelector("#rows").scrollTop = 144;
            document.querySelector("#rail").scrollLeft = 200;
          });
          await select(page, "ipv6");
          const nodes = await verify(await paste(), "ipv6");
          assert.ok(nodes.some((n) => n.scroll?.x === 200));
          assert.ok(nodes.some((n) => n.scroll?.y === 144));
          assert.deepEqual(
            await page.evaluate(() => [
              document.querySelector("#rows").scrollTop,
              document.querySelector("#rail").scrollLeft,
            ]),
            [144, 200],
          );
          await page.close();
        } finally {
          await app.stop();
        }
      },
    );
    await t.test(
      "file URL subject to the browser's access switch",
      async (t) => {
        const allowed = await worker.evaluate(() =>
          chrome.extension.isAllowedFileSchemeAccess(),
        );
        if (!allowed) return t.skip("Browser has file access disabled");
        const page = await fixture(
          pathToFileURL(resolve(base + "dashboard.html")).href,
        );
        await select(page, "file");
        await verify(await paste(), "file");
        await page.close();
      },
    );
    await t.test(
      "file URL with explicitly supplied relative PNG, SVG, and CSS background assets",
      async (t) => {
        const allowed = await worker.evaluate(() =>
          chrome.extension.isAllowedFileSchemeAccess(),
        );
        if (!allowed) return t.skip("Browser has file access disabled");
        const relHtml = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
#workspace{width:420px;display:flex;flex-direction:column;gap:12px;background:#fff}
.head{padding:16px 16px 0;display:flex;gap:10px;align-items:center}
.body{padding:0 16px 16px;display:flex;flex-direction:column;gap:12px}
.bg{width:120px;height:60px;background:url("../../fixtures/tide.png") center/cover no-repeat}
</style><div id="workspace" aria-label="Relative file card" data-ready="true">
<div class="head">
  <img src="../../fixtures/dashboard/orbit.svg" width="32" height="32" aria-label="Local SVG">
  <b>Relative assets</b>
</div>
<div class="body">
  <img src="../../fixtures/tide.png" width="240" height="120" aria-label="Relative PNG">
  <div class="bg" aria-label="Relative background"></div>
</div>
</div>`;
        await writeFile(base + "file-relative.html", relHtml);
        const page = await ctx.newPage();
        try {
          page.setDefaultTimeout(9000);
          await page.goto(
            pathToFileURL(resolve(base + "file-relative.html")).href,
          );
          await page.waitForSelector("#workspace[data-ready=true]");
          await page.evaluate(() =>
            Promise.all(Array.from(document.images, (i) => i.decode())),
          );
          await page.bringToFront();
          await select(page, "file-relative");
          const raw = await paste();
          const data = JSON.parse(raw.slice("TO-FIGMA/1 ".length));
          assert.equal(data.root.name, "Relative file card");
          assert.equal(data.assets.length, 2);
          const all = layers(data.root);
          assert.equal(all.find((n) => n.name === "Local SVG")?.asset, 0);
          assert.equal(all.find((n) => n.name === "Relative PNG")?.asset, 1);
          assert.equal(
            all.find((n) => n.name === "Relative background")?.background
              ?.asset,
            1,
          );
          assert.equal(data.meta?.sourceUrl, "file://local-file/file-relative.html");
          const scrubbedFile = JSON.stringify({
            ...data,
            meta: { ...data.meta, sourceUrl: undefined },
          });
          assert.ok(!/(?:file:|artifacts\/|fixtures\/)/i.test(scrubbedFile));
          const p = plugin();
          await p.send({ type: "import", raw, mode: "smart" });
          assert.ok(p.messages.at(-1).done, p.messages.at(-1).status);
          assert.equal(p.images.length, 2);
        } finally {
          await page.close();
        }
      },
    );
    await t.test(
      "authenticated session, expanded accordions, and display:contents wrappers",
      async () => {
        const { createServer } = await import("node:http");
        const tide = files.get("/tide.png");
        const echo = files.get("/dashboard/echo.png");
        const font400 = files.get("/dashboard/Inter-400.woff2");
        const font600 = files.get("/dashboard/Inter-600.woff2");
        let authedAssets = 0;
        const server = createServer((req, res) => {
          const cookie = req.headers.cookie || "";
          const authed = cookie.includes("session=SECRET_SESSION_TOKEN");
          if (req.url === "/login") {
            res
              .writeHead(200, {
                "Content-Type": "text/html; charset=utf-8",
                "Set-Cookie": "session=SECRET_SESSION_TOKEN; HttpOnly; Path=/",
              })
              .end(`<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Inter;font-weight:400;src:url(/Inter-400.woff2) format("woff2")}
@font-face{font-family:Inter;font-weight:600;src:url(/Inter-600.woff2) format("woff2")}
*{box-sizing:border-box;margin:0}
#workspace{width:520px;display:flex;flex-direction:column;gap:12px;background:#fff;font:400 14px/20px Inter,sans-serif}
.wrap{display:contents}
.portal-body{padding:0 20px 20px;display:flex;flex-direction:column;gap:12px}
.auth-bg{width:180px;height:70px;background:url(/private-bg.png) center/cover no-repeat}
</style><div id="workspace" aria-label="Authenticated portal" data-ready="true">
<div class="wrap"><header aria-label="Portal bar" style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px"><b>Private Workspace</b><span>Signed in</span></header></div>
<div class="portal-body">
  <img src="/private.png" width="200" height="90" aria-label="Session asset">
  <div class="auth-bg" aria-label="Session background"></div>
  <details open aria-label="Expanded accordion"><summary>Billing details</summary><p>Visible expanded row</p></details>
  <details aria-label="Collapsed accordion"><summary>Security keys</summary><div>Hidden collapsed row</div></details>
</div>
</div>`);
            return;
          }
          if (!authed) {
            res.writeHead(401).end("Unauthorized");
            return;
          }
          if (req.url === "/private.png" || req.url === "/private-bg.png") {
            authedAssets++;
            res
              .writeHead(200, {
                "Content-Type": "image/png",
                "Cache-Control": "private,max-age=3600",
              })
              .end(req.url === "/private.png" ? tide : echo);
            return;
          }
          if (req.url === "/Inter-400.woff2" || req.url === "/Inter-600.woff2") {
            res
              .writeHead(200, {
                "Content-Type": "font/woff2",
                "Cache-Control": "private,max-age=3600",
              })
              .end(req.url.includes("400") ? font400 : font600);
            return;
          }
          res.writeHead(404).end();
        });
        await new Promise((r) => server.listen(0, "127.0.0.1", r));
        let closed = false;
        let page;
        try {
          const { port } = server.address();
          page = await fixture(`http://127.0.0.1:${port}/login`, 1152);
          const countBefore = authedAssets;
          await select(page, "auth");
          assert.equal(authedAssets, countBefore);
          await new Promise((r) => {
            server.close(r);
            server.closeAllConnections();
          });
          closed = true;
          const raw = await paste();
          assert.ok(!/SECRET_SESSION_TOKEN|cookie/i.test(raw));
          const authWithoutUrl = JSON.stringify({
            ...JSON.parse(raw.slice("TO-FIGMA/1 ".length)),
            meta: {
              ...JSON.parse(raw.slice("TO-FIGMA/1 ".length)).meta,
              sourceUrl: undefined,
            },
          });
          assert.ok(!/127\.0\.0\.1/.test(authWithoutUrl));
          const data = JSON.parse(raw.slice("TO-FIGMA/1 ".length));
          const all = layers(data.root);
          assert.equal(data.assets.length, 2);
          assert.ok(all.some((n) => n.name === "Portal bar"));
          assert.ok(all.some((n) => n.text?.value === "Visible expanded row"));
          assert.ok(!all.some((n) => n.text?.value === "Hidden collapsed row"));
          assert.ok(
            !data.warnings.some((w) => w.includes("Zero-size wrapper")),
            data.warnings.join("; "),
          );
          const p = plugin();
          await p.send({ type: "import", raw, mode: "smart" });
          assert.ok(p.messages.at(-1).done, p.messages.at(-1).status);
          assert.equal(p.images.length, 2);
        } finally {
          await page?.close();
          if (!closed) {
            server.close();
            server.closeAllConnections();
          }
        }
      },
    );
    for (const origin of [
      "http://studio.test:4097",
      "http://192.168.50.20:8200",
      "https://preview.test",
    ]) {
      await t.test("isolated simulated origin " + origin, async () => {
        // No LAN or external request: fulfill the entire test origin in memory.
        const html = await readFile(base + "dashboard.html");
        const page = await fixture(origin + "/app", 1152, html);
        await select(page, new URL(origin).hostname);
        await verify(await paste(), origin);
        await page.close();
      });
    }
  }
  await t.test(
    "localhost · no reload · offline copy · close server before import",
    async () => {
      const app = await dashboard("127.0.0.1", 0, files);
      let stopped = false;
      try {
        const page = await fixture(app.url.replace("127.0.0.1", "localhost"));
        await page.locator("#filter").click();
        await page.locator("#options").waitFor();
        const requests = app.requests;
        const time = await page.evaluate(() => performance.timeOrigin);
        await ctx.setOffline(true);
        await select(page, desktop ? "desktop" : "localhost");
        assert.equal(await page.evaluate(() => performance.timeOrigin), time);
        assert.equal(app.requests, requests);
        await app.stop();
        stopped = true;
        await assert.rejects(
          fetch(app.url, { signal: AbortSignal.timeout(1500) }),
        );
        console.log("Server closed on", app.port);
        const raw = await paste();
        const nodes = await verify(raw, "localhost");
        assert.ok(nodes.some((n) => n.name === "Status menu" && n.floating));
        await writeFile(base + (desktop ? "desktop.txt" : "capture.txt"), raw);
        const report = {
          port: app.port,
          stopped,
          offline: true,
          bytes: Buffer.byteLength(raw),
          layers: nodes.length,
          text: nodes.filter((n) => n.kind === "text").length,
          assets: JSON.parse(raw.slice(11)).assets.length,
          scrolls: nodes.filter((n) => n.scroll).map((n) => [n.name, n.scroll]),
        };
        await writeFile(
          base + (desktop ? "desktop.json" : "browser.json"),
          JSON.stringify(report, null, 2),
        );
      } finally {
        if (!stopped) await app.stop();
        await ctx.setOffline(false);
      }
    },
  );
});

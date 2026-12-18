import {activate,dir,args,pair} from "./toolbar.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "esbuild";
import { serve } from "../scripts/fixture.mjs";
import { plugin } from "./contract.mjs";

const bundle = async (source) =>
  (
    await build({
      stdin: { contents: source, resolveDir: process.cwd() },
      write: false,
      format: "iife",
      bundle: true,
      globalName: "api",
    })
  ).outputFiles[0].text;
test("component handoff and conversion", async (t) => {
  const { server, url } = await serve();
  t.after(() => server.close());
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args,
    viewport: { width: 900, height: 720 },
  });
  t.after(() => ctx.close());
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 12000 }));
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.setDefaultTimeout(5000);
  await page.goto(url);
  const ref = page.locator("article");
  await ref.screenshot({
    path: "artifacts/reference.png",
    omitBackground: true,
  });
  const ui = await readFile("dist/plugin/ui.html", "utf8");
  const injected = await bundle(
    'export {capture} from "./extension/capture"; export {inferStack} from "./shared/layout"',
  );
  let raw, doc;
  await t.test(
    "unpacked picker, trusted click, clipboard, plugin paste event",
    async () => {
      const tabId = await activate(ctx,worker,page)
      await worker.evaluate(async (id) => {
        await chrome.scripting.executeScript({
          target: { tabId: id },
          func: () => {
            const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("[data-to-figma-overlay]"));
            root.querySelector("#copy-chevron").click();
            root.querySelector("#mode-plugin").click();
            root.querySelector("#copy-pop-close").click();
          },
        });
      }, tabId);
      await page.locator("h1").click({ force: true });
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowUp");
      const button = async () =>
        worker.evaluate(async (url) => {
          const [tab] = await chrome.tabs.query({ url: url + "*" });
          const [out] = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
              const root = chrome.dom.openOrClosedShadowRoot(
                document.querySelector("[data-to-figma-overlay]"),
              );
              const b = root.querySelector("#copy-primary"),
                r = b.getBoundingClientRect();
              const toastMsg = root.querySelector("#toast-msg");
              return {
                label: root.querySelector("#sel-name").textContent,
                disabled: b.disabled,
                status: toastMsg?.title || toastMsg?.textContent || "",
                x: r.x + 25,
                y: r.y + 15,
              };
            },
          });
          return out.result;
        }, url);
      let state = await button();
      assert.match(state.label, /Evening tide print/);
      assert.equal(state.disabled, false, state.status);
      await page.screenshot({ path: "artifacts/selection.png" });
      await page.mouse.click(state.x, state.y);
      for (let i = 0; i < 15; i++) {
        state = await button();
        if (state.status.startsWith("Copied")) break;
        await page.waitForTimeout(50);
      }
      assert.match(state.status, /Copied/);
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("[data-to-figma-overlay]").count(), 0);
      await page.evaluate((ui) => {
        const frame = document.createElement("iframe");
        frame.srcdoc = ui;
        window.addEventListener("message", (e) => {
          if (e.source === frame.contentWindow)
            window.msg = e.data.pluginMessage;
        });
        document.body.append(frame);
      }, ui);
      const frame = page.frameLocator("iframe");
      await frame.locator("#tab-clip").click();
      assert.equal(await frame.locator("#clip-import").isDisabled(), true);
      await frame.locator("#paste-box").click();
      await page.keyboard.press(
        process.platform === "darwin" ? "Meta+v" : "Control+v",
      );
      await frame.locator("#clip-import:not([disabled])").waitFor();
      assert.equal(await page.evaluate(() => window.msg), undefined);
      await frame.locator("#clip-import").click();
      await page.waitForFunction(() => window.msg);
      const message = await page.evaluate(() => window.msg);
      assert.equal(message.mode, "smart");
      assert.ok(message.channel);
      // In Desktop the message source can be a host bridge, not window.parent.
      await page
        .frameLocator("iframe")
        .locator("textarea")
        .evaluate((el) => {
          const ui = el.ownerDocument.defaultView;
          ui.dispatchEvent(
            new ui.MessageEvent("message", {
              data: {
                pluginMessage: { channel: "stale", status: "Incorrect reply" },
              },
            }),
          );
        });
      assert.notEqual(
        await page.frameLocator("iframe").getByRole("status").textContent(),
        "Incorrect reply",
      );
      await page
        .frameLocator("iframe")
        .locator("textarea")
        .evaluate((el, channel) => {
          const ui = el.ownerDocument.defaultView;
          ui.dispatchEvent(
            new ui.MessageEvent("message", {
              data: { pluginMessage: { channel, status: "Import result" } },
            }),
          );
        }, message.channel);
      assert.equal(
        await page.frameLocator("iframe").getByRole("status").textContent(),
        "Import result",
      );
      raw = message.raw;
      assert.ok(raw.startsWith("TO-FIGMA/1 "));
      doc = JSON.parse(raw.slice("TO-FIGMA/1 ".length));
      assert.deepEqual(doc.warnings, []);
      assert.equal(doc.root.box.w, 412);
      assert.equal(doc.root.children[1].box.y, 56);
      assert.equal(doc.root.children[1].box.w, 372);
      assert.equal(doc.assets.length, 1);
      await writeFile("artifacts/fixture.txt", raw);
      await writeFile(
        "artifacts/tree.json",
        JSON.stringify(
          { ...doc, assets: doc.assets.map((a) => a.length) },
          null,
          2,
        ),
      );
      console.log("Capture", doc.root.box, raw.length, "characters");
    },
  );
  await t.test(
    "plugin bundle emits native calls and editable text",
    async () => {
      assert.ok(raw);
      const p = plugin();
      await p.send({ type: "import", raw, mode: "smart" });
      const m = p.messages.at(-1);
      assert.ok(m.done, m.status);
      console.log("API recorder only", m.status);
      const root = p.nodes[0];
      assert.equal(root.layoutMode, "VERTICAL");
      assert.equal(root.layoutSizingHorizontal, "FIXED");
      assert.equal(root.layoutSizingVertical, "HUG");
      const [, image, body, footer] = root.children;
      assert.equal(body.layoutSizingHorizontal, "FILL");
      assert.equal(body.layoutSizingVertical, "HUG");
      assert.equal(body.children[1].textAutoResize, "HEIGHT");
      assert.equal(body.children[1].layoutSizingHorizontal, "FILL");
      assert.equal(image.layoutSizingHorizontal, "FILL");
      assert.equal(image.layoutSizingVertical, "FIXED");
      assert.equal(footer.children[1].layoutSizingHorizontal, "HUG");
      assert.equal(
        footer.children[1].children[0].textAutoResize,
        "WIDTH_AND_HEIGHT",
      );
      assert.equal(root.itemSpacing, 20);
      assert.equal(root.paddingTop, 20);
      assert.equal(root.strokeWeight, 1);
      assert.equal(root.topLeftRadius, 20);
      assert.equal(root.effects[0].radius, 36);
      assert.equal(root.children[0].layoutMode, "HORIZONTAL");
      assert.equal(root.children[0].primaryAxisAlignItems, "SPACE_BETWEEN");
      assert.equal(root.children[2].itemSpacing, 6);
      assert.equal(root.children[1].fills[0].type, "IMAGE");
      assert.ok(p.images[0].subarray(1, 4).equals(Buffer.from("PNG")));
      assert.equal(root.children[1].width, 372);
      assert.equal(root.children[1].height, 210);
      const labels = p.nodes.filter((n) => n.type === "TEXT");
      assert.equal(labels.length, 6);
      assert.deepEqual(
        labels.map((n) => n.characters),
        [
          "COASTAL STUDIES",
          "03 / 12",
          "Evening tide",
          "Archival pigment print · 40 × 30 cm",
          "$84",
          "Add to bag",
        ],
      );
      assert.equal(labels[2].characters, "Evening tide");
      assert.equal(labels[2].fontSize, 30);
      assert.equal(labels[2].fontName.family, "Inter");
      assert.match(m.status, /Arial/);
      const fallback = plugin({ drift: true });
      await fallback.send({ type: "import", raw });
      assert.match(fallback.messages.at(-1).status, /px after sizing/);
      assert.equal(fallback.nodes[0].layoutMode, "VERTICAL");
      assert.equal(fallback.nodes[0].children[0].x, 24);
      const fixed = plugin();
      await fixed.send({ type: "import", raw, mode: "fixed" });
      assert.ok(fixed.nodes.every((n) => n.layoutMode === "NONE"));
    },
  );
  await t.test(
    "bad data and font failure do not leave partial layers",
    async () => {
      const p = plugin({ rejectFonts: true });
      for (const value of [
        "hello",
        "TO-FIGMA/1 {",
        raw.replace('"version":1', '"version":2'),
        "TO-FIGMA/1 " + JSON.stringify({ ...doc, assets: [] }),
      ]) {
        await p.send({ type: "import", raw: value });
        assert.equal(p.nodes.length, 0);
      }
      await p.send({ type: "import", raw });
      assert.match(p.messages.at(-1).status, /No usable font/);
      assert.equal(p.nodes.length, 0, "Font preflight must fail before creating native layers");
    },
  );
  await page.goto(url);
  await page.addScriptTag({ content: injected });
  await t.test(
    "responsive card and privacy exclusions, duplicate and absent assets",
    async () => {
      await page.setViewportSize({ width: 390, height: 720 });
      const d = await page.evaluate(async () => {
        const root = document.querySelector("article");
        root.append(root.querySelector("img").cloneNode());
        root.insertAdjacentHTML(
          "beforeend",
          '<input type="password" value="PRIVATE"><textarea>PRIVATE</textarea><span contenteditable>PRIVATE</span><div data-private>PRIVATE</div><img width=50 height=30>',
        );
        await root.querySelectorAll("img")[1].decode();
        return api.capture(root, new AbortController().signal, () => {});
      });
      assert.equal(d.root.box.w, 358);
      assert.equal(d.root.children[1].box.h, 168);
      assert.equal(d.assets.length, 1);
      assert.ok(!JSON.stringify(d.root).includes("PRIVATE"));
      assert.match(d.warnings.join(" "), /Unreadable/);
    },
  );
  await t.test(
    "nested offscreen children retain content coordinates and original offsets",
    async () => {
      const result = await page.evaluate(async () => {
        document.body.innerHTML =
          '<main style="overflow:auto;width:240px;height:100px"><div style="height:140px"></div><section style="overflow:auto;width:180px;height:60px"><div style="width:520px;flex:none;height:40px">offscreen</div></section></main>';
        const outer = document.querySelector("main"),
          inner = document.querySelector("section");
        outer.scrollTop = 80;
        inner.scrollLeft = 120;
        const d = await api.capture(
          outer,
          new AbortController().signal,
          () => {},
        );
        return { root: d.root, offsets: [outer.scrollTop, inner.scrollLeft] };
      });
      assert.deepEqual(result.offsets, [80, 120]);
      assert.equal(result.root.scroll.vertical, true);
      const inner = result.root.children[1];
      assert.equal(inner.box.y, 140);
      assert.equal(inner.scroll.width, 520);
      assert.equal(inner.children[0].box.x, 0);
      const p = plugin();
      await p.send({
        type: "import",
        raw:
          "TO-FIGMA/1 " +
          JSON.stringify({
            version: 1,
            root: result.root,
            assets: [],
            warnings: [],
          }),
      });
      assert.ok(p.messages.at(-1).done, p.messages.at(-1).status);
      const viewport = p.nodes[0];
      assert.equal(viewport.clipsContent, true);
      assert.equal(viewport.overflowDirection, "VERTICAL");
      assert.equal(viewport.children[0].height, 200);
      const carousel = viewport.children[0].children[1];
      assert.equal(carousel.overflowDirection, "HORIZONTAL");
      assert.equal(carousel.children[0].width, 520);
      assert.equal(carousel.children[0].children[0].x, 0);
    },
  );
  await t.test(
    "infer equal gaps, reject overlap and irregular gaps, retain floating child",
    async () => {
      const results = await page.evaluate(() => {
        function infer(xs) {
          const node = {
            box: { w: 120, h: 20 },
            padding: [0, 0, 0, 0],
            flow: "infer",
            children: xs.map((x) => ({
              box: { x, y: 0, w: 20, h: 20 },
              floating: x === -1,
            })),
          };
          return api.inferStack(node);
        }
        return [infer([0, 30, 60, -1]), infer([0, 5]), infer([0, 30, 80])];
      });
      assert.equal(results[0].gap, 10);
      assert.equal(results[1], null);
      assert.equal(results[2], null);
    },
  );
  await t.test(
    "cancel a large walk, keep overlay geometry, and classify a missing image",
    async () => {
      const result = await page.evaluate(async () => {
        document.body.innerHTML =
          '<div style="display:flex;gap:10px;position:relative"><div>first</div><div>second</div><b style="position:absolute;left:2px">badge</b><img width=20 height=20></div>';
        const root = document.body.firstChild;
        const c = new AbortController();
        const data = await api.capture(root, c.signal, () => {});
        const plan = api.inferStack(data.root);
        root.innerHTML = "<div>row</div>".repeat(210);
        let aborted = false;
        try {
          await api.capture(root, c.signal, () => c.abort());
        } catch (e) {
          aborted = e.name === "AbortError";
        }
        return {
          aborted,
          float: data.root.children[2].floating,
          asset: data.root.children[3].asset,
          gap: plan?.gap,
        };
      });
      assert.deepEqual(result, {
        aborted: true,
        float: true,
        asset: null,
        gap: 10,
      });
    },
  );
  await t.test(
    "absolute badges remain outside the editable stack",
    async () => {
      const result = await page.evaluate(async () => {
        document.body.innerHTML =
          '<article style="position:relative"><section>First</section><section>Second</section><b style="position:absolute;top:6px;right:8px">New</b></article>';
        return api.capture(
          document.querySelector("article"),
          new AbortController().signal,
          () => {},
        );
      });
      const p = plugin();
      await p.send({
        type: "import",
        channel: "test",
        raw: "TO-FIGMA/1 " + JSON.stringify(result),
      });
      assert.equal(p.messages.at(-1).channel, "test");
      assert.equal(p.nodes[0].layoutMode, "VERTICAL");
      const badge = p.nodes[0].children.at(-1);
      assert.equal(badge.layoutPositioning, "ABSOLUTE");
      assert.equal(badge.x, result.root.children.at(-1).box.x);
      assert.equal(badge.y, result.root.children.at(-1).box.y);
      assert.equal(badge.y, 6 + result.root.stroke.width);
    },
  );
  await t.test(
    "public image retry is opt-in, credential-free, and still obeys CORS",
    async () => {
      const locationOrigin = new URL(page.url()).origin;
      let hits = [];
      await page.route("https://assets.example.test/**", async (route) => {
        hits.push(await route.request().allHeaders());
        await route.fulfill({
          path: "fixtures/tide.png",
          contentType: "image/png",
          headers: route.request().url().endsWith("allow.png")
            ? { "access-control-allow-origin": "*" }
            : { "access-control-allow-origin": "https://other.example.test" },
        });
      });
      const d = await page.evaluate(async () => {
        const root = document.querySelector("article");
        root.innerHTML =
          '<img src="https://assets.example.test/allow.png"><img src="https://assets.example.test/deny.png"><img src="https://assets.example.test/private.png?auth=excluded">';
        await Promise.all(
          Array.from(root.querySelectorAll("img"), (img) => img.decode()),
        );
        const original = window.fetch,
          options = [];
        window.fetch = (url, config) => {
          const { mode, credentials, referrerPolicy, redirect } = config;
          options.push({ mode, credentials, referrerPolicy, redirect });
          return original(url, config);
        };
        const read = (retry) =>
          api.capture(root, new AbortController().signal, () => {}, retry);
        const initial = await read(false),
          retry = await read(true);
        window.fetch = original;
        return {
          options,
          initial: initial.assets.length,
          after: retry.root.children.map((n) => n.asset),
        };
      });
      assert.deepEqual(d, {
        initial: 0,
        after: [0, null, null],
        options: Array(2).fill({
          mode: "cors",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
        }),
      });
      assert.equal(hits.length, 5);
      for (const h of hits.slice(3)) {
        assert.equal(h.cookie, undefined);
        assert.equal(h.referer, undefined);
        assert.equal(h.origin, locationOrigin);
      }
    },
  );
  await t.test("inline ownership, native hyperlink ranges and unequal document margins", async () => {
    const probe = await chromium.launch({ channel: "chromium" });
    try {
      const page = await probe.newPage();
      await page.setContent(`<!doctype html>
        <style>
          @font-face { font-family: "Capture Alias"; src: local("Arial") }
          section { width: 205px; padding: 2px; font: 16px / 20px Arial }
          p { font-family: "Capture Alias", Arial }
          h2, p { margin: 0 }
          h2 { margin-bottom: 9px }
          p + p { margin-top: 23px }
          aside { width: 200px; height: 60px }
          ul { padding: 0; margin: 0; list-style: none }
          li { float: left; width: 80px }
          #clipped { overflow: clip; height: 0; clear: both }
        </style>
        <section>
          <h2>Heading</h2>
          <p>Start <a href="https://www.iana.org/help/example-domains?private=discard"><span>read this</span></a>
          and <strong style="line-height:26px;text-transform:uppercase">keep editing</strong> the wrapped paragraph.<br>Second line.</p>
          <p>Repeat</p><p>Repeat</p>
        </section>
        <aside><ul><li>Visible float</li><li>Second float</li></ul>
        <ul id="clipped"><li>Clipped float</li></ul></aside>`);
      await page.evaluate(injected + ";window.inlineApi=api");
      const capture = await page.evaluate(() => inlineApi.capture(
        document.querySelector("section"), new AbortController().signal, () => {},
      ));
      const text = capture.root.children[1];
      assert.equal(text.kind, "text");
      assert.equal(text.text.value, "Start read this and keep editing the wrapped paragraph.\nSecond line.");
      assert.deepEqual(text.text.localFonts, ["Arial"]);
      assert.equal(text.box.w, 205);
      assert.ok(text.text.metrics.rects.length > 3);
      assert.equal(capture.root.children.filter(d => d.text?.value === "Repeat").length, 2);
      const link = text.text.runs.find(r => r.href);
      assert.equal(text.text.value.slice(link.start, link.end), " read this".trim());
      assert.equal(link.href, "https://www.iana.org/help/example-domains");
      assert.ok(text.text.runs.some(r => r.weight >= 700));

      const p = plugin({ availableFonts: ["Arial", "Inter"] });
      await p.send({ type: "import", mode: "smart", raw: "TO-FIGMA/1 " + JSON.stringify(capture) });
      const result = p.messages.at(-1);
      assert.ok(result.done, result.status);
      assert.equal(p.nodes[0].layoutMode, "VERTICAL");
      assert.ok(p.nodes.some(n => n.name.endsWith("· Flow spacing") && n.paddingTop === 14));
      const native = p.nodes.find(n => n.characters === text.text.value);
      assert.equal(native.textAutoResize, "HEIGHT");
      assert.equal(native.fontName.family, "Arial");
      assert.equal(native.layoutSizingHorizontal, "FILL");
      assert.equal(native.links[0].link.value, link.href);
      assert.ok(native.rangeLineHeights.some(range => range.height.value === 26));
      assert.ok(native.rangeTextCases.some(range => range.textCase === "UPPER"));
      assert.equal(result.report.integrity.duplicateOwners, 0);

      const invalid = structuredClone(capture);
      invalid.root.children[1].text.runs[1].start = 0;
      const bad = plugin();
      await bad.send({ type: "import", raw: "TO-FIGMA/1 " + JSON.stringify(invalid) });
      assert.match(bad.messages.at(-1).status, /Invalid or incomplete/);
      assert.equal(bad.nodes.length, 0);

      const floats = await page.evaluate(async () => {
        const visible = document.querySelector("aside ul");
        const data = await inlineApi.capture(
          visible.parentElement, new AbortController().signal, () => {},
        );
        return { height: visible.getBoundingClientRect().height, root: data.root };
      });
      assert.equal(floats.height, 0);
      assert.match(JSON.stringify(floats.root), /Visible float/);
      assert.match(JSON.stringify(floats.root), /Second float/);
      assert.doesNotMatch(JSON.stringify(floats.root), /Clipped float/);
    } finally {
      await probe.close();
    }
  });
  await t.test("native wrap, safe reverse ordering, and grid tracks emit supported API calls", async () => {
    const probe = await chromium.launch({ channel: "chromium" });
    try {
      const page = await probe.newPage();
      await page.setContent(`<!doctype html><style>
        section {width:195px;gap:10px 15px}
        #wrapped {display:flex;flex-flow:row-reverse wrap-reverse}
        #grid {display:grid;grid-template:25px 25px / 90px 90px}
        #wrapped b {width:90px;height:24px}
        #grid b:first-child {grid-column:span 2}
      </style>
      <section id="wrapped"><b>A</b><b>B</b><b>C</b><b>D</b></section>
      <section id="grid"><b>E</b><b>F</b><b>G</b></section>`);
      await page.evaluate(injected + ";window.inlineApi=api");
      for (const id of ["wrapped", "grid"]) {
        const capture = await page.evaluate(id => inlineApi.capture(
          document.getElementById(id), new AbortController().signal, () => {},
        ), id);
        const recorder = plugin();
        await recorder.send({ type: "import", mode: "smart", raw: "TO-FIGMA/1 " + JSON.stringify(capture) });
        assert.ok(recorder.messages.at(-1).done, recorder.messages.at(-1).status);
        const root = recorder.nodes[0];
        const text = node => node.characters ?? node.children.map(text).join("");
        if (id === "wrapped") {
          assert.equal(root.layoutMode, "HORIZONTAL");
          assert.equal(root.layoutWrap, "WRAP");
          assert.equal(root.itemSpacing, 15);
          assert.equal(root.counterAxisSpacing, 10);
          assert.deepEqual(root.children.map(text), ["D", "C", "B", "A"]);
          assert.ok(recorder.nodes.every(node => !node.removed));
        } else {
          assert.equal(root.layoutMode, "GRID");
          assert.equal(root.gridColumnCount, 2);
          assert.equal(root.gridRowGap, 10);
          assert.equal(root.children[0].gridColumnSpan, 2);
          assert.deepEqual(root.children.map(text), ["E", "F", "G"]);
        }
      }
    } finally {
      await probe.close();
    }
  });
  if (process.env.PUBLIC_SMOKE === "1")
    await t.test("public read-only page", async () => {
      const response = await page.goto(
        "https://www.iana.org/help/example-domains",
        { timeout: 20000, waitUntil: "domcontentloaded" },
      );
      assert.equal(response.status(), 200);
      await page.locator("h1").first().waitFor();
      await page.evaluate(injected + ";window.publicApi=api");
      const data = await page.evaluate(async () =>
        publicApi.capture(
          document.querySelector("h1").parentElement,
          new AbortController().signal,
          () => {},
        ),
      );
      assert.match(JSON.stringify(data.root), /Example Domain/i);
      console.log(
        "Public selection",
        data.root.name,
        data.root.box,
        data.root.children.length,
        "children",
      );
      const p = plugin();
      await p.send({
        type: "import",
        raw: "TO-FIGMA/1 " + JSON.stringify(data),
      });
      assert.ok(p.messages.at(-1).done, p.messages.at(-1).status);
    });
});

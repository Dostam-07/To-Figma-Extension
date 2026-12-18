import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { openPicker } from "./viewport-host.mjs";

const PAGE = `<!doctype html><html><head><style>
body{margin:0;font-family:Arial,sans-serif;background:#fff;color:#111}
#box{padding:24px}
button{padding:10px 16px;border:1px solid #333;background:#f4f4f4;border-radius:6px}
.menu{display:none;margin-top:10px;padding:12px;border:1px solid #999;background:#eef;width:200px}
.menu.open{display:block}
.hoverwrap{position:relative;display:inline-block;margin-left:24px;padding:8px;border:1px dashed #999}
.hovermenu{display:none;position:absolute;top:40px;left:0;padding:12px;border:1px solid #999;background:#ffe;width:180px}
.hoverwrap:hover .hovermenu{display:block}
#banner{display:none;padding:8px;background:#fee;border:1px solid #c00;margin-top:12px}
#banner.open{display:block}
</style></head><body><div id="box">
<button id="toggle" aria-expanded="false" aria-controls="menu">Open menu</button>
<div id="menu" class="menu">Menu content</div>
<span class="hoverwrap"><span id="hover-target">Hover here</span><div id="hovermenu" class="hovermenu">Hover panel content</div></span>
<button id="delete" style="margin-left:12px">Delete account</button>
<input id="secret" type="password" aria-label="Password" style="margin-left:12px" />
<div id="banner">Action completed</div>
</div><script>
const btn=document.getElementById('toggle'); const menu=document.getElementById('menu');
btn.addEventListener('click',()=>{ const open=menu.classList.toggle('open'); btn.setAttribute('aria-expanded',String(open)); menu.textContent=open?'Menu item one Menu item two':'Menu content'; });
document.getElementById('delete').addEventListener('click',()=>document.getElementById('banner').classList.add('open'));
</script></body></html>`;

const waitFor = async (read, predicate, label, attempts = 80) => {
  let value;
  for (let i = 0; i < attempts; i++) {
    value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`${label}: ${JSON.stringify(value)}`);
};

test("Record interactions captures click and hover states, blocks sensitive actions, and supports review, discard, and Copy to Figma export", async (t) => {
  const server = createServer((req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(PAGE);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections?.();
  });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const host = await openPicker("chromium", url);
  t.after(() => host.ctx.close());
  const { ui, page, paste, captureViaUi } = host;

  await ui("select", { scope: "full" });
  await waitFor(
    () => ui("panel"),
    (info) => /Selection captured|Copied/.test(info.status) && !/^Capturing/.test(info.copy),
    "initial full-page capture",
  );
  await ui("set-route", { route: "advanced" });
  await ui("open-copy");
  const before = await ui("record-info");
  assert.equal(before.recording, false);
  assert.equal(before.startDisabled, false);

  await ui("click-id", { id: "record-start" });
  await waitFor(
    () => ui("record-info"),
    (info) => info.recording && /^Recording interactions/.test(info.barText),
    "recording baseline ready",
  );

  await page.bringToFront();
  await page.click("#toggle");
  await waitFor(
    () => ui("record-info"),
    (info) => info.list.length === 1 && /1 transition/.test(info.barText),
    "expanded state captured",
  );
  let info = await ui("record-info");
  assert.match(info.list[0], /Expanded · Open menu/);

  await page.click("#toggle");
  await waitFor(
    () => ui("record-info"),
    (info) => /2 transitions/.test(info.barText),
    "collapsed transition captured",
  );
  info = await ui("record-info");
  assert.equal(info.list.length, 1, "closing deduplicates back to the default state");

  await page.hover("#hover-target");
  await waitFor(
    () => ui("record-info"),
    (info) => info.list.length === 2 && /Hover/.test(info.list.join(" ")),
    "hover menu state captured",
  );

  // Sensitive fields and destructive actions are never recorded.
  await page.click("#delete");
  await page.click("#secret");
  await page.waitForTimeout(500);
  info = await ui("record-info");
  assert.equal(info.list.length, 2, "blocked actions do not add recorded states");

  await ui("click-id", { id: "record-bar-stop" });
  await waitFor(
    () => ui("record-info"),
    (r) => !r.recording && r.panelOpen,
    "recording stopped and review panel reopened",
  );
  info = await ui("record-info");
  assert.equal(info.list.length, 2);
  assert.match(info.status, /2 states · 3 transitions/);

  // Review: removing a state also removes its transitions and renumbers the rest.
  await ui("record-remove", { index: 0 });
  info = await ui("record-info");
  assert.equal(info.list.length, 1);
  assert.match(info.list[0], /Hover · Hover here/);
  assert.match(info.status, /1 state · 1 transition/);

  const copied = await captureViaUi({ route: "advanced" });
  assert.match(copied.status, /Copied\./);
  const bundle = JSON.parse((await paste()).slice("TO-FIGMA/1 ".length));
  assert.equal(bundle.variants.length, 2);
  assert.equal(bundle.variants[0].kind, "viewport");
  assert.equal(bundle.variants[1].kind, "interaction");
  assert.equal(bundle.variants[1].observed, true);
  assert.equal(bundle.variants[1].state, "hover");
  assert.match(bundle.variants[1].label, /Hover/);
  assert.equal(bundle.meta.options.recordInteractions, true);
  assert.equal(bundle.meta.options.depth, "deep");
  assert.equal(bundle.interactions.length, 1);
  assert.equal(bundle.interactions[0].trigger, "ON_HOVER");
  assert.equal(bundle.interactions[0].observed, true);
  assert.equal(bundle.interactions[0].fromVariant, 0);
  assert.equal(bundle.interactions[0].variant, 1);

  // Discard removes recorded states and exports the deep capture without them.
  await ui("open-copy");
  await ui("click-id", { id: "record-discard" });
  info = await ui("record-info");
  assert.equal(info.list.length, 0);
  const clean = await captureViaUi({ route: "advanced" });
  assert.match(clean.status, /Copied\./);
  const cleanBundle = JSON.parse((await paste()).slice("TO-FIGMA/1 ".length));
  assert.ok(
    !(cleanBundle.interactions ?? []).some((interaction) => interaction.observed),
    "discarded interaction states are absent from the exported bundle",
  );
});

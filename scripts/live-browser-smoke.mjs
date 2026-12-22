import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { openPicker } from "../tests/viewport-host.mjs";

const url = process.argv[2];
if (!url || !/^https?:\/\//.test(url)) throw Error("Supply an authorized HTTP(S) page.");
const channel = process.argv[3] || "chromium";
const currentOnly = process.argv[4] === "current";
const host = await openPicker(channel, url, { realWindow: true });
try {
  const { page, ui, captureViaUi, paste } = host;
  const before = (await ui("panel")).window;
  const original = await page.evaluate(() => performance.timeOrigin);
  const panel = await ui("panel");
  assert.match(JSON.stringify(panel), /desktop/i);
  await ui("select", currentOnly
    ? { on: ["current"], scope: "full" }
    : { on: ["desktop", "tablet-portrait", "mobile"], off: ["current"], scope: "full" });
  const result = await captureViaUi();
  assert.match(result.status, currentOnly ? /Copied/ : /Captured 3 screen sizes/);
  assert.deepEqual(result.window, before);
  assert.equal(await page.evaluate(() => performance.timeOrigin), original);
  const raw = await paste();
  assert.ok(raw.startsWith("TO-FIGMA/1 "));
  const design = JSON.parse(raw.slice(11));
  const variants = design.variants ?? [{ viewport: design.meta.viewport, meta: design.meta }];
  assert.deepEqual(
    variants.map(v => [v.viewport.width, v.viewport.height]),
    currentOnly ? [before] : [[1920,1080],[768,1024],[390,844]],
  );
  await mkdir("artifacts/live", { recursive: true });
  await writeFile("artifacts/live/" + channel + (currentOnly ? "-current" : "") + "-bundle.json", raw);
  console.log(JSON.stringify({
    channel,
    source: design.meta.sourceUrl,
    versions: variants.map(v => ({ viewport: v.viewport, method: v.meta.captureType })),
    assets: design.assets.length,
    restored: before,
  }, null, 2));
} finally {
  await host.ctx.close();
}

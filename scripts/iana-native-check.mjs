import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openPicker } from "../tests/viewport-host.mjs";

const source = "https://www.iana.org/help/example-domains";
const channel = process.argv[2] ?? "msedge";
const output = process.argv[3] ?? "artifacts/iana-native";
const compiled = await build({
  stdin: {
    contents: 'export { bundleCaptures } from "./shared/bundle"; export { unpack } from "./shared/schema";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { bundleCaptures, unpack } = await import("data:text/javascript;base64," +
  Buffer.from(compiled.outputFiles[0].text).toString("base64"));
const cases = [
  ["Desktop", 1440, 900],
  ["Tablet", 768, 1024],
  ["Mobile", 390, 844],
];
const captures = [];
await mkdir(output, { recursive: true });
for (const [label, width, height] of cases) {
  const { ctx, page, ui, captureViaUi, paste } = await openPicker(channel, source, {
    viewport: { width, height },
  });
  try {
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    assert.deepEqual((await ui("panel")).window, [width, height]);
    const content = await page.locator("main").evaluate(main => ({
      paragraphs: Array.from(main.querySelectorAll("p"), p => p.innerText.replace(/[\t\n\f\r ]+/g, " ").trim()),
      references: Array.from(main.querySelectorAll("li"), li => li.innerText.replace(/[\t\n\f\r ]+/g, " ").trim()),
      links: Array.from(main.querySelectorAll("a"), a => [a.innerText.trim(), a.href]),
      navigation: Array.from(document.querySelectorAll("header ul a, footer ul a"))
        .filter(a => a.getClientRects().length && getComputedStyle(a).visibility === "visible")
        .map(a => a.innerText.trim()),
    }));
    await ui("select", { on: ["current"], scope: "full" });
    assert.match((await captureViaUi()).status, /Copied/);
    const raw = await paste();
    const capture = unpack(raw);
    assert.deepEqual(capture.meta.viewport, { width, height });
    assert.equal(capture.meta.captureType, "live-tab");
    const walk = layer => [layer, ...layer.children.flatMap(walk)];
    const texts = walk(capture.root).filter(x => x.kind === "text");
    const counts = content.paragraphs.map(p => texts.filter(x => x.text.value === p).length);
    assert.deepEqual(counts, content.paragraphs.map(() => 1));
    const reading = content.references.filter(p => /Reserved Domains|Special-Use Domain Names|DNS Names/.test(p));
    assert.ok(reading.length >= 3);
    for (const entry of reading) {
      const matched = texts.find(x => x.text.value === entry);
      assert.ok(matched, `Missing linked reading entry ${entry}`);
      const [anchor, href] = content.links.find(([a]) => entry.startsWith(a));
      assert.ok(matched.text.runs.some(r => r.href === href &&
        matched.text.value.slice(r.start, r.end).trim() === anchor));
    }
    assert.ok(content.navigation.length > 10);
    for (const label of content.navigation) {
      assert.ok(texts.some(x => x.text.value === label ||
        x.text.runs?.some(r => x.text.value.slice(r.start, r.end).trim() === label)),
        `Visible navigation entry omitted: ${label}`);
    }
    await page.bringToFront();
    await page.keyboard.press("Escape");
    await page.locator("body").screenshot({ path: join(output, label + "-browser.png") });
    await writeFile(join(output, label + "-bundle.json"), raw);
    captures.push({ label, capture });
    console.log(JSON.stringify({ label, width, height, paragraphs: counts.length,
      linkedEntries: reading.length, navigation: content.navigation.length,
      textLayers: texts.length, assets: capture.assets.length,
      warnings: capture.warnings.length }));
  } finally {
    await ctx.close();
  }
}
const bundle = bundleCaptures(captures);
assert.equal(unpack(bundle).variants.length, cases.length);
await writeFile(join(output, "responsive-bundle.json"), bundle);

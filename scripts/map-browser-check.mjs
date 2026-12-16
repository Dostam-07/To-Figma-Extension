import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { openPicker } from "../tests/viewport-host.mjs";

const [url, locator, output, channel = "chromium"] = process.argv.slice(2);
if (
  !/^https?:\/\//.test(url || "") ||
  !locator ||
  !/^artifacts[\\/]/.test(output || "")
) {
  throw Error(
    "Supply an authorized HTTP(S) URL, a map selector and an artifacts directory.",
  );
}
const dir = resolve(output);
await mkdir(dir, { recursive: true });
const host = await openPicker(channel, url);
try {
  const { page, ui, captureViaUi, paste } = host;
  const map = page.locator(locator).first();
  await map.waitFor({ state: "visible", timeout: 20000 });
  await map.scrollIntoViewIfNeeded();
  // Network-backed tiles animate in after the host document has loaded.
  await page.waitForTimeout(2400);
  const picker = page.locator("[data-to-figma-overlay]").first();
  await picker.evaluate((el) => el.style.setProperty("display", "none", "important"));
  try {
    await map.screenshot({ path: dir + "/browser-map.png", timeout: 12000 });
  } finally {
    await picker.evaluate((el) => el.style.removeProperty("display"));
  }
  const box = await map.boundingBox();
  await ui("select", { on: ["current"], scope: "full" });
  let result = await captureViaUi();
  for (let i = 0; i < 3 && !/Copied\./.test(result.status); i++) {
    // A graphical surface first asks for a viewport capture; the next click
    // starts the viewport job, and a final click copies the finished bundle.
    result = await captureViaUi();
    if (/Captured \d/.test(result.status)) {
      await page.waitForTimeout(400);
      result = await ui("panel");
      if (!/Copied\./.test(result.status)) result = await host.copyExisting();
    }
  }
  assert.match(result.status, /Copied\./);
  const raw = await paste();
  assert.ok(raw.startsWith("TO-FIGMA/1 "));
  const capture = JSON.parse(raw.slice(11));
  const layers = (n) => [n, ...n.children.flatMap(layers)];
  const all = layers(capture.root);
  await writeFile(dir + "/browser-bundle.json", raw);
  console.log(
    JSON.stringify(
      {
        origin: new URL(page.url()).origin,
        viewport: capture.meta?.viewport,
        map: box,
        assets: capture.assets.length,
        imageLayers: all.filter((n) => n.kind === "image" && n.asset != null)
          .length,
        text: all.filter((n) => n.kind === "text").length,
        svg: all.filter((n) => n.kind === "svg").length,
        warnings: capture.warnings,
      },
      null,
      2,
    ),
  );
} finally {
  await host.ctx.close();
}

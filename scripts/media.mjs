import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { openPicker } from "../tests/viewport-host.mjs";

/**
 * Regenerates the product screenshots README.md uses, from the real extension
 * and a real public website. Nothing is staged or drawn by hand: the picker is
 * injected by the browser's toolbar action, the page is fetched over the
 * network, and each frame is a screenshot of that session.
 *
 * Run: node scripts/media.mjs [url]
 *
 * Note on responsive shots: this script's openPicker path resizes a real browser
 * window and on this machine's smaller display cannot complete a three-viewport
 * run. A three-viewport live capture does complete when driven with an explicit
 * 1440x900 Playwright viewport (see docs/progress.md and
 * artifacts/media-work/capture-0315-3vp.mjs); this script still screenshots the
 * responsive *selection* state and a genuine single-viewport capture, and never
 * presents a failed run as a success.
 */

const url = process.argv[2] ?? "https://www.iana.org/help/example-domains";
if (!/^https?:\/\//.test(url)) throw Error("Supply an authorized HTTP(S) page.");

await mkdir("docs/media", { recursive: true });

/** PNG in, WebP out, through a real canvas encoder. */
async function toWebp(pngPath, outPath, width, quality = 0.9) {
  const png = await readFile(pngPath);
  const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
  const encoder = await chromium.launch({ channel: "chromium" });
  try {
    const canvas = await encoder.newPage();
    const webp = await canvas.evaluate(
      async ([src, maxWidth, q]) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const scale = Math.min(1, maxWidth / image.naturalWidth);
        const width = Math.round(image.naturalWidth * scale);
        const height = Math.round(image.naturalHeight * scale);
        const surface = document.createElement("canvas");
        surface.width = width;
        surface.height = height;
        const ctx = surface.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, 0, 0, width, height);
        return surface.toDataURL("image/webp", q).split(",")[1];
      },
      [dataUrl, width, quality],
    );
    await writeFile(outPath, Buffer.from(webp, "base64"));
  } finally {
    await encoder.close();
  }
}

async function withPicker(run) {
  const host = await openPicker("chromium", url);
  try {
    return await run(host);
  } finally {
    await host.ctx.close();
  }
}

async function shot(page, name, { maxWidth = 1200, clip } = {}) {
  const png = `artifacts/media-${name}.png`;
  await page.screenshot({ path: png, ...(clip ? { clip } : {}) });
  const out = `docs/media/${name}.webp`;
  await toWebp(png, out, maxWidth);
  const size = (await readFile(out)).length;
  console.log(`${out} ${(size / 1024).toFixed(0)} KB`);
}

// 1. Element selection on the live page.
await withPicker(async ({ page, ui }) => {
  const heading = await page.locator("h1").first().boundingBox();
  await page.mouse.click(heading.x + heading.width / 2, heading.y + heading.height / 2);
  await page.waitForTimeout(400);
  const panel = await ui("panel");
  console.log("selection status:", JSON.stringify(panel.status.split("\n")[0]));
  await shot(page, "picker-element-selection");
});

// 2. Responsive viewport selection in the real panel.
await withPicker(async ({ page, ui }) => {
  await ui("clear-status");
  await ui("open-responsive");
  const chosen = await ui("select", {
    on: ["desktop", "tablet-portrait", "mobile"],
    off: ["current"],
    scope: "full",
  });
  await ui("clear-status");
  if (!/3 selected/.test(chosen.summary))
    throw Error(`viewport selection did not take: ${chosen.summary}`);
  await page.waitForTimeout(250);
  await shot(page, "picker-responsive-viewports");
});

// 3. A genuine completed capture and clipboard copy at the browser's own size.
await withPicker(async ({ page, ui }) => {
  await ui("clear-status");
  const heading = await page.locator("h1").first().boundingBox();
  await page.mouse.click(heading.x + heading.width / 2, heading.y + heading.height / 2);
  await page.waitForTimeout(300);
  // Clear first: a stored preference must not leak a second viewport into the frame.
  await ui("select", { off: ["desktop", "tablet-portrait", "mobile", "current"] });
  await ui("select", { on: ["current"] });
  const panel = await ui("panel");
  if (!/1 selected/.test(panel.summary) && !/^$/.test(panel.summary))
    console.log("note: viewport summary is", JSON.stringify(panel.summary));
  await page.mouse.click(panel.point.x, panel.point.y);
  let done = panel;
  for (let i = 0; i < 120; i++) {
    done = await ui("panel");
    if (/Captured \d|Copied/i.test(done.status)) break;
    await page.waitForTimeout(100);
  }
  console.log("capture status:", JSON.stringify(done.status.split("\n")[0]));
  if (!/Copied/i.test(done.status))
    throw Error(`the capture did not complete: ${done.status}`);
  await shot(page, "picker-copy-confirmation");
});

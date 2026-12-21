import { chromium } from "playwright";
import { PNG } from "pngjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

/**
 * Rebuilds the extension icons, README artwork and docs logo from one source
 * logo. SVG sources render directly with their transparent background. PNG
 * sources are expected to have a flat light background and wide padding: the
 * script removes the background by flooding in from the edges (so white detail
 * inside the mark survives), then crops to the mark. Both are rendered to the
 * PNG sizes Chrome, Edge, the README and the docs need.
 *
 *   node scripts/icons.mjs "docs/media/logo.svg"
 *   node scripts/icons.mjs "path/to/source-logo.png"
 *
 * It is a manual tool: `npm run icons -- <file>`.
 */
const source = process.argv[2];
if (!source)
  throw Error('Pass the source logo: node scripts/icons.mjs "logo.svg"');

let square;
let mime;
if (source.toLowerCase().endsWith(".svg")) {
  square = readFileSync(source);
  mime = "image/svg+xml";
} else {
  const raw = PNG.sync.read(readFileSync(source));
  const { width, height, data } = raw;

  // Colour tolerance when deciding "this is the flat background".
  const tolerance = 14;
  const bg = [data[0], data[1], data[2]];
  const near = (i) =>
    Math.abs(data[i] - bg[0]) <= tolerance &&
    Math.abs(data[i + 1] - bg[1]) <= tolerance &&
    Math.abs(data[i + 2] - bg[2]) <= tolerance &&
    data[i + 3] > 0;

  // Flood fill from every border pixel: interior white stays opaque.
  const outside = new Uint8Array(width * height);
  const stack = [];
  for (let x = 0; x < width; x++) {
    stack.push(x, (height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    stack.push(y * width, y * width + width - 1);
  }
  while (stack.length) {
    const index = stack.pop();
    if (outside[index]) continue;
    if (!near(index * 4)) continue;
    outside[index] = 1;
    const x = index % width;
    const y = (index - x) / width;
    if (x > 0) stack.push(index - 1);
    if (x < width - 1) stack.push(index + 1);
    if (y > 0) stack.push(index - width);
    if (y < height - 1) stack.push(index + width);
  }

  // Clear the background and find the artwork bounds.
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (outside[index]) {
        data[index * 4 + 3] = 0;
        continue;
      }
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) throw Error("The source image is entirely background.");

  // Square crop with a small breathing margin so the mark is not edge to edge.
  const artwork = Math.max(maxX - minX + 1, maxY - minY + 1);
  const margin = Math.round(artwork * 0.06);
  const side = artwork + margin * 2;
  const cropped = new PNG({ width: side, height: side });
  cropped.data.fill(0);
  const offsetX = Math.round((side - (maxX - minX + 1)) / 2);
  const offsetY = Math.round((side - (maxY - minY + 1)) / 2);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const from = (y * width + x) * 4;
      const to = ((y - minY + offsetY) * side + (x - minX + offsetX)) * 4;
      cropped.data[to] = data[from];
      cropped.data[to + 1] = data[from + 1];
      cropped.data[to + 2] = data[from + 2];
      cropped.data[to + 3] = data[from + 3];
    }
  }
  square = PNG.sync.write(cropped);
  mime = "image/png";
  writeFileSync("artifacts/logo-square.png", square);
  console.log(`cropped ${side}×${side} saved to artifacts/logo-square.png`);
}

// Render the sizes in a real browser canvas so the scaling matches what the
// operating system and GitHub will show.
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage();
const sizes = [
  [16, "extension/icons/16.png"],
  [32, "extension/icons/32.png"],
  [48, "extension/icons/48.png"],
  [128, "extension/icons/128.png"],
  [256, "docs/media/logo.png"],
];
for (const [size, target] of sizes) {
  const png = await page.evaluate(
    async ([dataUrl, px]) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = px;
      canvas.height = px;
      const context = canvas.getContext("2d");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, px, px);
      return canvas.toDataURL("image/png");
    },
    ["data:" + mime + ";base64," + square.toString("base64"), size],
  );
  mkdirSync(target.substring(0, target.lastIndexOf("/")), { recursive: true });
  writeFileSync(target, Buffer.from(png.split(",")[1], "base64"));
  console.log(`${String(size).padStart(4)}×${size} -> ${target}`);
}
await browser.close();

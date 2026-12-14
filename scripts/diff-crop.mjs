import { PNG } from "pngjs";
import { readFileSync, writeFileSync } from "node:fs";
import pixelmatch from "pixelmatch";

// Writes a single side-by-side strip (reference, Figma, change mask) for one
// region, so a difference can be inspected instead of guessed at.
const [a, b, out, ...bounds] = process.argv.slice(2);
if (!a || !b || !out || bounds.length !== 4)
  throw Error("Usage: diff-crop.mjs <ref.png> <figma.png> <out.png> x y w h");
const [x, y, w, h] = bounds.map(Number);

const read = (p) => PNG.sync.read(readFileSync(p));
const ref = read(a);
const actual = read(b);
if (actual.width !== ref.width || actual.height !== ref.height)
  throw Error("Size mismatch");

const mask = new PNG({ width: ref.width, height: ref.height });
const changed = pixelmatch(
  ref.data,
  actual.data,
  mask.data,
  ref.width,
  ref.height,
  {
    threshold: 0.1,
    includeAA: true,
    diffMask: true,
  },
);

const pad = 8;
const strip = new PNG({ width: w * 3 + pad * 2, height: h });
strip.data.fill(255);
const blit = (source, offset) => {
  for (let row = 0; row < h; row++)
    for (let column = 0; column < w; column++) {
      const from = ((y + row) * ref.width + (x + column)) * 4;
      const to = (row * strip.width + offset + column) * 4;
      const alpha = source === mask ? (mask.data[from + 3] ? 1 : 0) : 1;
      if (source === mask && !alpha) {
        strip.data[to] = 255;
        strip.data[to + 1] = 255;
        strip.data[to + 2] = 255;
        strip.data[to + 3] = 255;
        continue;
      }
      if (source === mask) {
        strip.data[to] = mask.data[from];
        strip.data[to + 1] = mask.data[from + 1];
        strip.data[to + 2] = mask.data[from + 2];
        strip.data[to + 3] = 255;
        continue;
      }
      strip.data[to] = source.data[from];
      strip.data[to + 1] = source.data[from + 1];
      strip.data[to + 2] = source.data[from + 2];
      strip.data[to + 3] = 255;
    }
};
blit(ref, 0);
blit(actual, w + pad);
blit(mask, (w + pad) * 2);
writeFileSync(out, PNG.sync.write(strip));
console.log(JSON.stringify({ out, changed: changed, region: [x, y, w, h] }));

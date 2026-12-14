import { PNG } from "pngjs";
import { readFileSync } from "node:fs";
import pixelmatch from "pixelmatch";

// Diagnostic companion to scripts/diff.mjs. It does not change the gate: it
// only explains where the changed pixels sit, so renderer work can be aimed.
const [a, b, limit = "24"] = process.argv.slice(2);
if (!a || !b) throw Error("Pass a reference PNG and a Figma PNG");

const read = (p) => PNG.sync.read(readFileSync(p));
const ref = read(a);
const actual = read(b);
const { width, height } = ref;
if (actual.width !== width || actual.height !== height)
  throw Error(
    `Size mismatch. Expected ${width}×${height}, got ${actual.width}×${actual.height}`,
  );

// diffMask keeps changed pixels opaque and leaves matching pixels fully
// transparent, so the alpha channel is the change mask.
const mask = new PNG({ width, height });
const changed = pixelmatch(ref.data, actual.data, mask.data, width, height, {
  threshold: 0.1,
  includeAA: true,
  diffMask: true,
});

const hit = new Uint8Array(width * height);
for (let i = 0; i < width * height; i++) hit[i] = mask.data[i * 4 + 3] ? 1 : 0;
if (hit.reduce((sum, value) => sum + value, 0) !== changed)
  throw Error("The change mask does not match pixelmatch's count");

// Connected components with an 8-neighbour flood fill, iterative so deep
// horizontal runs cannot overflow the stack.
const seen = new Uint8Array(width * height);
const stack = new Int32Array(width * height);
const clusters = [];
for (let start = 0; start < hit.length; start++) {
  if (!hit[start] || seen[start]) continue;
  let top = 0;
  stack[top++] = start;
  seen[start] = 1;
  let count = 0;
  let x0 = width;
  let y0 = height;
  let x1 = 0;
  let y1 = 0;
  while (top) {
    const index = stack[--top];
    const x = index % width;
    const y = (index - x) / width;
    count++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const next = ny * width + nx;
        if (!hit[next] || seen[next]) continue;
        seen[next] = 1;
        stack[top++] = next;
      }
    }
  }
  clusters.push({ count, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
}
clusters.sort((l, r) => r.count - l.count);

const bands = 10;
const rows = Array.from({ length: bands }, () => 0);
const cols = Array.from({ length: bands }, () => 0);
for (let y = 0; y < height; y++) {
  const band = Math.min(bands - 1, Math.floor((y * bands) / height));
  for (let x = 0; x < width; x++) {
    if (!hit[y * width + x]) continue;
    rows[band]++;
    cols[Math.min(bands - 1, Math.floor((x * bands) / width))]++;
  }
}
const share = (value) => Number(((100 * value) / (width * height)).toFixed(4));

console.log(
  JSON.stringify(
    {
      size: `${width}×${height}`,
      changed,
      percent: share(changed),
      clusters: clusters.length,
      top: clusters.slice(0, Number(limit)),
      rows: rows.map((value, index) => ({
        band: `${Math.round((index * height) / bands)}-${Math.round(((index + 1) * height) / bands)}`,
        changed: value,
        percent: share(value),
      })),
      cols: cols.map((value, index) => ({
        band: `${Math.round((index * width) / bands)}-${Math.round(((index + 1) * width) / bands)}`,
        changed: value,
        percent: share(value),
      })),
    },
    null,
    1,
  ),
);

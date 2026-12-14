import { PNG } from "pngjs";
import { readFileSync, writeFileSync } from "node:fs";
import pixelmatch from "pixelmatch";

// Explains a pixel difference the way scripts/diff.mjs counts it, without
// changing the gate. It answers three questions:
//   1. Would any whole-pixel or half-pixel shift reduce the difference? A
//      parabola with its minimum at (0, 0) means positions already agree.
//   2. How much of the difference sits on or beside dark "ink" (glyph, icon and
//      rule edges) and how much sits on flat colour? Ink-adjacent differences
//      are rasteriser antialiasing; flat-colour differences are real.
//   3. Which flat-colour differences exist, as clustered bounding boxes, so
//      they can be inspected with scripts/diff-crop.mjs.
const [a, b, out] = process.argv.slice(2);
if (!a || !b) throw Error("Pass a reference PNG and a Figma PNG");

const read = (p) => PNG.sync.read(readFileSync(p));
const ref = read(a);
const actual = read(b);
const { width: W, height: H } = ref;
const N = W * H;
if (actual.width !== W || actual.height !== H)
  throw Error(
    `Size mismatch. Expected ${W}×${H}, got ${actual.width}×${actual.height}`,
  );

const percent = (value) => Number(((100 * value) / N).toFixed(4));

const mask = new PNG({ width: W, height: H });
const changed = pixelmatch(ref.data, actual.data, mask.data, W, H, {
  threshold: 0.1,
  includeAA: true,
  diffMask: true,
});

// 1. Position search, bilinear sampled so sub-pixel offsets are included.
const sample = (x, y, channel) => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (px, py) =>
    px < 0 || py < 0 || px >= W || py >= H
      ? 255
      : actual.data[(py * W + px) * 4 + channel];
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + bottom * fy;
};
const shift = (dx, dy) => {
  const moved = Buffer.alloc(actual.data.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const to = (y * W + x) * 4;
      for (let channel = 0; channel < 3; channel++)
        moved[to + channel] = sample(x - dx, y - dy, channel);
      moved[to + 3] = 255;
    }
  const delta = new PNG({ width: W, height: H });
  return pixelmatch(ref.data, moved, delta.data, W, H, {
    threshold: 0.1,
    includeAA: true,
  });
};
const shifts = [{ dx: 0, dy: 0, changed }];
for (const [dx, dy] of [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.5, 0],
  [-0.5, 0],
  [0, 0.5],
  [0, -0.5],
  [0.25, 0.25],
  [-0.25, 0.25],
])
  shifts.push({ dx, dy, changed: shift(dx, dy) });
shifts.sort((l, r) => l.changed - r.changed);

// 2. Ink adjacency. Dark pixels in the reference, dilated by two pixels, are
// the band in which any rasteriser is free to disagree about antialiasing.
const luma = (index) =>
  0.2126 * ref.data[index * 4] +
  0.7152 * ref.data[index * 4 + 1] +
  0.0722 * ref.data[index * 4 + 2];
const ink = new Uint8Array(N);
let inkCount = 0;
for (let i = 0; i < N; i++)
  if (luma(i) < 200) {
    ink[i] = 1;
    inkCount++;
  }
const near = new Uint8Array(N);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    if (!ink[y * W + x]) continue;
    for (let dy = -2; dy <= 2; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= W) continue;
        near[ny * W + nx] = 1;
      }
    }
  }
let besideInk = 0;
let onFlatColour = 0;
const flat = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  if (!mask.data[i * 4 + 3]) continue;
  if (near[i]) besideInk++;
  else {
    onFlatColour++;
    flat[i] = 1;
  }
}

// 3. Flat-colour clusters, so each real difference can be named.
const seen = new Uint8Array(N);
const stack = new Int32Array(N);
const clusters = [];
for (let start = 0; start < N; start++) {
  if (!flat[start] || seen[start]) continue;
  let top = 0;
  stack[top++] = start;
  seen[start] = 1;
  let count = 0;
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  while (top) {
    const index = stack[--top];
    const x = index % W;
    const y = (index - x) / W;
    count++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= W) continue;
        const next = ny * W + nx;
        if (!flat[next] || seen[next]) continue;
        seen[next] = 1;
        stack[top++] = next;
      }
    }
  }
  clusters.push({ count, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
}
clusters.sort((l, r) => r.count - l.count);

const report = {
  reference: a,
  figma: b,
  size: `${W}×${H}`,
  gate: {
    changed,
    percent: percent(changed),
    limit: 2,
    pass: percent(changed) <= 2,
  },
  positions: shifts.slice(0, 4).map((s) => ({
    ...s,
    percent: percent(s.changed),
  })),
  attribution: {
    inkPixels: inkCount,
    inkShare: percent(inkCount),
    besideInk,
    besideInkPercent: percent(besideInk),
    onFlatColour,
    onFlatColourPercent: percent(onFlatColour),
    shareBesideInk: Number(
      ((100 * besideInk) / Math.max(1, changed)).toFixed(2),
    ),
  },
  flatColourClusters: clusters.length,
  top: clusters.slice(0, 12),
};
if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
console.log(JSON.stringify(report, null, 1));

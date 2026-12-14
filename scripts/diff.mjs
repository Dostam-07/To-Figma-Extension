import { PNG } from "pngjs";
import { readFileSync, writeFileSync } from "node:fs";
import pixelmatch from "pixelmatch";
const [a, b, out = "artifacts/diff.png"] = process.argv.slice(2);
if (!a || !b) throw Error("Pass a reference PNG and a Figma PNG");
const read = (p) => PNG.sync.read(readFileSync(p));
const ref = read(a),
  actual = read(b);
const { width, height } = ref;
if (actual.width !== width || actual.height !== height)
  throw Error(
    `Size mismatch. Expected ${width}×${height}, got ${actual.width}×${actual.height}`,
  );
const delta = new PNG({ width, height });
const changed = pixelmatch(ref.data, actual.data, delta.data, width, height, {
  threshold: 0.1,
  includeAA: true,
});
writeFileSync(out, PNG.sync.write(delta));
const percent = (100 * changed) / (width * height);
console.log(JSON.stringify({ width, height, changed, percent, out }));
if (percent > 2) process.exitCode = 1;

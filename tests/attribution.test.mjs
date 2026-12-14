import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { PNG } from "pngjs";
import { mkdirSync, writeFileSync } from "node:fs";

// The attribution report explains a difference rather than gating it, so the
// test pins the two properties the argument depends on: an exact pair must
// attribute nothing, and a flat-colour change must not be blamed on glyph
// antialiasing.
test("difference attribution separates glyph edges from flat colour", () => {
  mkdirSync("artifacts", { recursive: true });
  const write = (name, paint) => {
    const png = new PNG({ width: 40, height: 20 });
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 40; x++) {
        const index = (y * 40 + x) * 4;
        const [r, g, b] = paint(x, y);
        png.data[index] = r;
        png.data[index + 1] = g;
        png.data[index + 2] = b;
        png.data[index + 3] = 255;
      }
    const path = "artifacts/" + name + ".png";
    writeFileSync(path, PNG.sync.write(png));
    return path;
  };
  const glyph = (x, y) =>
    x > 4 && x < 8 && y > 4 && y < 16 ? [0, 0, 0] : [255, 255, 255];
  const reference = write("attribute-reference", glyph);

  const report = (actual) => {
    const run = spawnSync(
      process.execPath,
      ["scripts/diff-attribution.mjs", reference, actual],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  };

  const exact = report(reference);
  assert.equal(exact.gate.changed, 0);
  assert.equal(exact.attribution.onFlatColour, 0);
  assert.equal(exact.positions[0].dx, 0);
  assert.equal(exact.positions[0].dy, 0);

  // A one-pixel shift of the glyph must be explained as ink-adjacent, not flat.
  const drifted = write("attribute-drifted", (x, y) => glyph(x - 1, y));
  const shifted = report(drifted);
  assert.ok(shifted.gate.changed > 0);
  assert.equal(shifted.attribution.onFlatColour, 0);

  // A changed block far from any ink must be reported as flat-colour change,
  // with a cluster covering it.
  const block = write("attribute-block", (x, y) =>
    x > 28 && x < 36 && y > 4 && y < 8 ? [0, 0, 0] : glyph(x, y),
  );
  const painted = report(block);
  assert.equal(painted.attribution.onFlatColour, 21, painted.attribution);
  assert.equal(painted.attribution.besideInk, 0);
  assert.deepEqual(
    {
      x: painted.top[0].x,
      y: painted.top[0].y,
      w: painted.top[0].w,
      h: painted.top[0].h,
    },
    { x: 29, y: 5, w: 7, h: 3 },
  );
});

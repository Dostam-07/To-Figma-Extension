import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { PNG } from "pngjs";
import { mkdirSync, writeFileSync } from "node:fs";

test("PNG comparison reports exact, divergent, and incompatible frames", () => {
  mkdirSync("artifacts", { recursive: true });
  const make = (name, width, color) => {
    const png = new PNG({ width, height: 10 });
    png.data.fill(color);
    const path = "artifacts/" + name + ".png";
    writeFileSync(path, PNG.sync.write(png));
    return path;
  };
  const white = make("white", 10, 255),
    black = make("black", 10, 0);
  // Draw an opaque black patch rather than comparing transparent white.
  const patch = new PNG({ width: 10, height: 10 });
  for (let i = 3; i < patch.data.length; i += 4) patch.data[i] = 255;
  writeFileSync(black, PNG.sync.write(patch));
  const compare = (b) =>
    spawnSync(
      process.execPath,
      ["scripts/diff.mjs", white, b, "artifacts/test-diff.png"],
      { encoding: "utf8" },
    );
  const exact = compare(white);
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(JSON.parse(exact.stdout).changed, 0);
  const different = compare(black);
  assert.equal(different.status, 1);
  assert.equal(JSON.parse(different.stdout).changed, 100);
  assert.match(compare(make("wider", 12, 255)).stderr, /Size mismatch/);
});

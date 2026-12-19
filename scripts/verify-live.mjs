// Public release gate. Store only reviewed aggregate measurements in git.
// Clipboard contents, exports and screenshots stay on the acceptance machine.
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { sites, sizes, cases } from "./live-matrix.mjs";

const hash = createHash("sha256");
const files = execFileSync(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    "extension",
    "shared",
    "plugin",
    "package*.json",
    "scripts/build.mjs",
    "scripts/package.mjs",
    "scripts/live-matrix.mjs",
  ],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean)
  .sort();
for (const path of files) {
  const bytes = readFileSync(path);
  hash
    .update(path + "\0")
    .update(
      bytes.includes(0) ? bytes : bytes.toString("utf8").replace(/\r\n/g, "\n"),
    )
    .update("\0");
}
const digest = hash.digest("hex");
console.log("Acceptance source SHA-256", digest);
const path = "docs/audits/live-acceptance.json";
if (!existsSync(path))
  throw Error(
    "Release blocked. Missing reviewed live browser and Figma Desktop measurements.",
  );
const evidence = JSON.parse(readFileSync(path, "utf8"));
assert.equal(
  evidence.source,
  digest,
  "Desktop evidence must match this source tree",
);
const requests = new Set();
for (const url of sites)
  for (const [width, height] of sizes)
    for (const mode of cases) {
      const id = [url, width, height, mode].join(" ");
      const row = evidence.results.find((r) => r.id === id);
      assert.ok(
        row && row.document && row.request && !requests.has(row.request),
        id,
      );
      requests.add(row.request);
      assert.ok(
        Date.parse(row.capturedAt) > 0 &&
          Date.parse(row.importedAt) >= Date.parse(row.capturedAt),
        id,
      );
      assert.equal(row.completeness, "complete", id);
      assert.equal(
        row.mime,
        mode.startsWith("quick") ? "text/html" : "text/plain",
        id,
      );
      assert.ok(
        row.bytes > 0 &&
          row.figmaVersion &&
          row.nativeLayers > 0 &&
          row.visualReview &&
          row.editVerified,
        id,
      );
      if (mode.startsWith("plugin"))
        assert.equal(row.fileImportVerified, true, id);
      if (mode === "plugin-full")
        assert.equal(row.presentScrollVerified, true, id);
      for (const key of [
        "browserSha256",
        "treeSha256",
        "figmaExportSha256",
        "clipboardSha256",
      ])
        assert.match(row[key], /^[a-f0-9]{64}$/, id);
      for (const key of ["nativeText", "autoLayouts"])
        assert.ok(Number.isInteger(row[key]) && row[key] >= 0, id);
      for (const key of [
        "missingText",
        "missingImages",
        "emptyRegions",
        "overlaps",
        "overflow",
        "rootMismatch",
        "scrollMismatch",
      ])
        assert.equal(row[key], 0, id + " " + key);
    }
console.log(requests.size, "reviewed browser and Desktop comparisons");

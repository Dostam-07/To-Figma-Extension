import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assertFigmaCompatibleBundle } from "../scripts/plugin-bundle.mjs";

test("the shipped plugin bundle is accepted by Figma's SES censorship", async () => {
  const result = await assertFigmaCompatibleBundle("dist/plugin/main.js");
  assert.ok(result.bytes > 0);
});

test("the gate rejects the defect that shipped in 0.3.1", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "figma-bundle-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  // Zod's JSDoc line, the exact text that made Figma refuse to start the plugin.
  const commented = join(dir, "comment.js");
  await writeFile(
    commented,
    [
      '"use strict";',
      "(() => {",
      "  // annotated so the .d.cts emits an indexed access rather than an inline `import()` of an ESM path",
      "  var ok = 1;",
      "})();",
      "",
    ].join("\n"),
  );
  await assert.rejects(
    () => assertFigmaCompatibleBundle(commented),
    /SES rejects it anywhere, comments included/,
  );

  // The same false positive from ordinary prose: "import." reads as a property
  // access on the import keyword to the SES scan.
  const prose = join(dir, "prose.js");
  await writeFile(
    prose,
    '"use strict";\nthrow Error("Page changed during import.");\n',
  );
  await assert.rejects(
    () => assertFigmaCompatibleBundle(prose),
    /SES_IMPORT_REJECTED|import expression rejected/i,
  );

  // A genuine dynamic import must be reported as executable syntax too.
  const dynamic = join(dir, "dynamic.js");
  await writeFile(dynamic, '"use strict";\nconst m = import("./x.js");\n');
  await assert.rejects(
    () => assertFigmaCompatibleBundle(dynamic),
    /dynamic import\(\)/,
  );
});

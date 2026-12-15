import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { plugin } from "../tests/contract.mjs";

/**
 * Runs the real plugin renderer against a capture of a real website and prints
 * the native reconstruction report. This is the conversion half of
 * scripts/iana-native-check.mjs: that script proves what was captured, this one
 * shows what Figma nodes the capture turns into.
 *
 * Usage: node scripts/native-diagnose.mjs artifacts/real-iana/Desktop-bundle.json
 * Nothing here contacts Figma: tests/contract.mjs records the plugin API.
 */
const files = process.argv.slice(2);
if (!files.length) throw Error("Pass one or more capture JSON files.");

const compile = async (source) => {
  const result = await build({
    stdin: { contents: source, resolveDir: process.cwd() },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  return import(
    "data:text/javascript;base64," +
      Buffer.from(result.outputFiles[0].text).toString("base64")
  );
};

const { unpack } = await compile('export { unpack } from "./shared/schema";');
const recorder = plugin();
globalThis.figma = recorder.figma;
const { render } = await compile('export { render } from "./plugin/render";');

for (const file of files) {
  const capture = unpack(await readFile(file, "utf8"));
  const started = Date.now();
  const result = await render(capture, true, () => {});
  const ms = Date.now() - started;
  const r = result.report;
  const walk = (node) => [node, ...(node.children ?? []).flatMap(walk)];
  const crafted = walk(result.root);
  const texts = crafted.filter((n) => n.type === "TEXT");
  const autoLayout = crafted.filter((n) => n.layoutMode && n.layoutMode !== "NONE");
  const hug = crafted.filter(
    (n) => n.layoutSizingHorizontal === "HUG" || n.layoutSizingVertical === "HUG",
  );
  const fill = crafted.filter(
    (n) => n.layoutSizingHorizontal === "FILL" || n.layoutSizingVertical === "FILL",
  );
  const overlaps = r.integrity.overlaps;
  console.log(
    JSON.stringify(
      {
        file: basename(file),
        viewport: r.viewports,
        ms,
        layers: r.layers,
        texts: r.texts,
        autoLayout: autoLayout.length,
        hug: hug.length,
        fill: fill.length,
        maxError: r.maxError,
        integrity: {
          overlaps,
          textOverlappingText: r.integrity.textOverlappingText,
          textOverlappingImage: r.integrity.textOverlappingImage,
          overflow: r.integrity.overflow,
          duplicateOwners: r.integrity.duplicateOwners,
          measuredBlocks: r.integrity.measuredBlocks,
          missingLayouts: r.integrity.missingLayouts,
          invalidSizing: r.integrity.invalidSizing,
          ancestorOverflow: r.integrity.ancestorOverflow,
          parentChildMismatch: r.integrity.parentChildMismatch,
          circularSizing: r.integrity.circularSizing,
          destroyedNodes: r.integrity.destroyedNodes,
          outOfOrder: r.integrity.outOfOrder,
          incomplete: r.integrity.incomplete,
        },
        repairedLayouts: r.repairedLayouts,
        status: r.layoutStatus,
        warnings: r.warnings.length,
      },
      null,
      1,
    ),
  );
}

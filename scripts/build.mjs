import { build } from "esbuild";
import {
  access,
  copyFile,
  cp,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { assertFigmaCompatibleBundle } from "./plugin-bundle.mjs";
import { validateAllManifests } from "./manifest-validator.mjs";
import { lockBuild, invalidateArchives } from "./build-lock.mjs";
import { execFileSync } from "node:child_process";

function readRevision() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

async function readUtf8Json(path) {
  const raw = await readFile(path, "utf8");
  if (raw.startsWith("\uFEFF")) {
    throw Error(`${path} contains a UTF-8 BOM; save as UTF-8 without BOM.`);
  }
  return JSON.parse(raw);
}

async function assertExists(dir, rel, context) {
  const full = resolve(dir, rel);
  try {
    await access(full);
  } catch {
    throw Error(`Missing referenced file "${rel}" in ${dir} (required by ${context}).`);
  }
}

async function swapDir(stageDir, finalDir) {
  await rm(finalDir, { recursive: true, force: true });
  await mkdir(resolve(finalDir, ".."), { recursive: true });
  await rename(stageDir, finalDir);
}

const pkg = await readUtf8Json("package.json");
const unlockBuild = await lockBuild();
await invalidateArchives();
await rm("dist/bridge", { recursive: true, force: true });
const stageExt = "dist/.stage-extension";
const stagePlugin = "dist/.stage-plugin";
await rm(stageExt, { recursive: true, force: true });
await rm(stagePlugin, { recursive: true, force: true });
await mkdir(stageExt, { recursive: true });
await mkdir(stagePlugin, { recursive: true });

try {
  await copyFile("extension/manifest.json", `${stageExt}/manifest.json`);
  await cp("extension/icons", `${stageExt}/icons`, { recursive: true });
  await copyFile("extension/copy.html", `${stageExt}/copy.html`);

  const pluginManifest = await readUtf8Json("plugin/manifest.json");
  await writeFile(`${stagePlugin}/manifest.json`, JSON.stringify(pluginManifest, null, 2) + "\n");
const ids=await build({entryPoints:["shared/identity.ts"],write:false,bundle:true,format:"iife",globalName:"Identity"})
const imgAna=await build({entryPoints:["shared/image-analysis.ts"],write:false,bundle:true,format:"iife",globalName:"ImageAnalysis"})
  const revision = readRevision();
  const shortRevision = revision === "unknown" ? "unknown" : revision.slice(0, 7);
  const buildMetaScript = `const __TO_FIGMA_BUILD__ = ${JSON.stringify({ version: pkg.version, revision: shortRevision })};\n`;
  const pluginUi = (await readFile("plugin/ui.html", "utf8"))
    .replace("<script>", () => "<script>" + buildMetaScript + ids.outputFiles[0].text + "\n" + imgAna.outputFiles[0].text + "\n");
  for (const [, inlineScript] of pluginUi.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    new Script(inlineScript, { filename: "plugin/ui.html" });
  }
  await writeFile(stagePlugin + "/ui.html", pluginUi);
  await copyFile("extension/pair.html",stageExt+"/pair.html")
  await copyFile("node_modules/zod/LICENSE",stageExt+"/ZOD-LICENSE.txt")
  await copyFile("node_modules/@figit/fig-kiwi/LICENSE",stageExt+"/FIG-KIWI-LICENSE.txt")
  await copyFile("node_modules/fflate/LICENSE",stageExt+"/FFLATE-LICENSE.txt")
  await copyFile("node_modules/zod/LICENSE", `${stagePlugin}/ZOD-LICENSE.txt`);

  for(const dir of [stageExt,stagePlugin])await copyFile("node_modules/@noble/hashes/LICENSE",dir+"/HASHES-LICENSE.txt")
  const bundles = [
    ["extension/pair.ts",stageExt+"/pair.js"],["extension/copy.ts", `${stageExt}/copy.js`],
    ["extension/worker.ts", `${stageExt}/worker.js`],
    ["extension/picker.ts", `${stageExt}/picker.js`],
  ];
  for (const [entry, outfile] of bundles) {
    await build({
      entryPoints: [entry],
      bundle: true,
      format: "iife",
      target: "es2017",
      outfile,
      legalComments: "inline",
      define: {
        __BUILD_VERSION__: JSON.stringify(pkg.version),
      },
    });
  }

  // The Figma sandbox runs plugin code through the SES shim, which rejects the
  // literal text "import(" anywhere in the file, comments and strings included
  // (see SES_IMPORT_REJECTED). Bundled Zod ships a JSDoc line containing
  // `import()`, so keeping legal comments inline made Figma refuse to start the
  // plugin. Licences travel beside the bundle as ZOD-LICENSE.txt and
  // HASHES-LICENSE.txt, so nothing has to stay inline.
  await build({
    entryPoints: ["plugin/main.ts"],
    outfile: `${stagePlugin}/main.js`,
    bundle: true,
    format: "iife",
    target: "es2017",
    splitting: false,
    minify: true,
    legalComments: "none",
    define: {
      __BUILD_VERSION__: JSON.stringify(pkg.version),
    },
  });
  await assertFigmaCompatibleBundle(`${stagePlugin}/main.js`);

  // Validate extension manifest and all referenced files.
  const extManifest = await readUtf8Json(`${stageExt}/manifest.json`);
  if (extManifest.manifest_version !== 3) {
    throw Error("extension/manifest.json must declare manifest_version: 3.");
  }
  if (extManifest.version !== pkg.version) {
    throw Error(
      `extension/manifest.json version (${extManifest.version}) must match package.json (${pkg.version}).`,
    );
  }
  if (
    !Array.isArray(extManifest.permissions) ||
    extManifest.permissions.length !== 4 || !extManifest.permissions.includes('storage')|| !extManifest.permissions.includes('alarms') ||
    !extManifest.permissions.includes("activeTab") ||
    !extManifest.permissions.includes("scripting")
  ) {
    throw Error(
      `extension/manifest.json must stay on minimal activeTab, scripting, storage and alarms permissions; got ${JSON.stringify(extManifest.permissions)}.`,
    );
  }
  if (extManifest.optional_permissions) {
    throw Error("The distributed extension does not request optional API permissions.");
  }
  if (extManifest.host_permissions || extManifest.optional_host_permissions) {
    throw Error("Shipping extension/manifest.json must not declare host permissions.");
  }
  const extRefs = [
    [extManifest.background?.service_worker, "background.service_worker"],
    ...Object.entries(extManifest.icons ?? {}).map(([k, v]) => [v, `icons.${k}`]),
    ...Object.entries(extManifest.action?.default_icon ?? {}).map(([k, v]) => [
      v,
      `action.default_icon.${k}`,
    ]),
    ["picker.js", "action execution target"],
    ["copy.html", "HTTP clipboard fallback"],
    ["copy.js", "copy.html script"],
    ["pair.html","Bridge pairing document"],
    ["pair.js","Bridge pairing script"],
  ];
  for (const [rel, ctx] of extRefs) {
    if (typeof rel !== "string" || !rel) {
      throw Error(`Invalid path for ${ctx} in extension/manifest.json.`);
    }
    await assertExists(stageExt, rel, ctx);
  }
  const copyHtml = await readFile(`${stageExt}/copy.html`, "utf8");
  if (!copyHtml.includes('src="copy.js"')) {
    throw Error('extension/copy.html must reference src="copy.js".');
  }

  // Validate plugin manifest and all referenced files.
  for(const domain of pluginManifest.networkAccess.devAllowedDomains){
    const address=new URL(domain)
    if(address.hostname!=="localhost"||address.protocol!=="http:"||!["4179","4180"].includes(address.port))throw Error("Unexpected development bridge address")
  }
  if (typeof pluginManifest.main !== "string" || !pluginManifest.main) {
    throw Error("plugin/manifest.json missing main entry.");
  }
  if (typeof pluginManifest.ui !== "string" || !pluginManifest.ui) {
    throw Error("plugin/manifest.json missing ui entry.");
  }
  if (pluginManifest.documentAccess !== "dynamic-page") {
    throw Error('plugin/manifest.json must specify documentAccess: "dynamic-page".');
  }
  await assertExists(stagePlugin, pluginManifest.main, "plugin manifest main");
  await assertExists(stagePlugin, pluginManifest.ui, "plugin manifest ui");
  await assertExists(stagePlugin, "ZOD-LICENSE.txt", "third-party license");

  // Run manifest validators on staged manifests before committing to dist
  await validateAllManifests();

  await swapDir(stageExt, "dist/extension");
  await swapDir(stagePlugin, "dist/plugin");
  await writeFile(
    "dist/build-info.json",
    JSON.stringify(
      {
        version: pkg.version,
        revision: readRevision(),
        builtAt: new Date().toISOString(),
        extensionDir: "dist/extension",
        pluginManifest: "dist/plugin/manifest.json",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Built to-figma-local v${pkg.version} -> dist/extension & dist/plugin/manifest.json`,
  );
} catch (err) {
  await invalidateArchives();
  for (const name of ["extension", "plugin", "bridge", "build-info.json"])
    await rm(resolve("dist", name), { recursive: true, force: true });
  // Keep the stage on failure so the offending bundle can be inspected.
  if (!process.env.KEEP_STAGE) {
    await rm(stageExt, { recursive: true, force: true });
    await rm(stagePlugin, { recursive: true, force: true });
  }
  console.error("Build failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  await unlockBuild();
}

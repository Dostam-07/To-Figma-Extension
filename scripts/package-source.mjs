#!/usr/bin/env node
/**
 * Builds the developer source archive, To-Figma-Source.zip.
 *
 * By default every file comes out of the committed git tree at HEAD (git cat-file), never
 * out of the working directory, so a local edit can never leak into a source
 * download. The working tree has to be clean for the tracked files unless
 * --allow-dirty is passed, and the commit id and package version are recorded
 * inside the archive as SOURCE-REVISION.
 *
 * The portable archive contains only build inputs. Use a full checkout for
 * the regression suite. --workspace explicitly includes tracked local changes
 * and new production sources, and labels the source revision accordingly.
 *
 * Run: npm run package:source
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, lstatSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { crc32, deflateRawSync } from "node:zlib";

const allowDirty = process.argv.includes("--allow-dirty");
const workspace = process.argv.includes("--workspace");
const production =
  /^(?:(?:extension|shared|plugin)\/[\w./-]+\.(?:ts|html|css|png|json|svg)|scripts\/(?:build|build-lock|package|bridge|manifest-validator|plugin-bundle|verify-plugin-bundle)\.mjs|package(?:-lock)?\.json|tsconfig\.json|LICENSE|INSTALL\.md)$/;

const EXCLUDED = [
  /(^|\/)(?:node_modules|artifacts|dist|\.codex|\.agents|\.claude|\.git|\.idea|\.vscode)(?:\/|$)/,
  /(?:bundle|payload|trace)\.(?:json|zip|txt)$/i,
  /^\.git\//,
  /^\.claude\//,
  /^\.vscode\//,
  /^\.idea\//,
  /^\.browser\//,
  /^\.cache\//,
  /^artifacts\//,
  /^dist\//,
  /^coverage\//,
  /^.*\.local\.json$/,
  /^.*\.log$/,
  /^.*\.zip$/,
  /^\.env/,
  /^\.DS_Store$/,
  /^Thumbs\.db$/,
];

const git = (args, options = {}) =>
  execFileSync("git", args, { encoding: "utf8", ...options });

const revision = git(["rev-parse", "HEAD"]).trim();
const dirty = git(["status", "--porcelain", "--untracked-files=no"]).trim();
if (dirty && !allowDirty && !workspace) {
  console.error(dirty);
  throw Error(
    "Working tree has uncommitted changes to tracked files. Commit them first, " +
      "or pass --allow-dirty to package the committed HEAD contents anyway.",
  );
}

const tracked = git(
  workspace
    ? ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]
    : ["ls-tree", "-r", "-z", "--name-only", "HEAD"],
)
  .split("\0")
  .filter(Boolean);
const files = tracked.filter(
  (file) =>
    production.test(file) && !EXCLUDED.some((pattern) => pattern.test(file)),
);
const skipped = tracked.length - files.length;

const entries = files.map((file) => ({
  name: file,
  data: workspace
    ? readSource(file)
    : execFileSync("git", ["cat-file", "blob", `${revision}:${file}`], {
        maxBuffer: 64 * 1024 * 1024,
      }),
}));
function readSource(file) {
  if (!lstatSync(file).isFile())
    throw Error("Not a regular source file: " + file);
  return readFileSync(file);
}
const version = JSON.parse(
  entries.find((e) => e.name === "package.json").data.toString(),
).version;
entries.push({
  name: "SOURCE-REVISION",
  data: Buffer.from(
    `${workspace ? "workspace based on" : "commit"} ${revision}\nversion ${version}\n`,
    "utf8",
  ),
});

const parts = [];
const headers = [];
let offset = 0;
for (const { name: file, data: input } of entries) {
  const data = deflateRawSync(input, { level: 9 });
  const name = Buffer.from(file);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x800, 6);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(33, 12);
  local.writeUInt32LE(crc32(input), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(input.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(0x314, 4);
  local.copy(central, 6, 4);
  central.writeUInt32LE(0o100644 * 65536, 38);
  central.writeUInt32LE(offset, 42);
  parts.push(local, name, data);
  headers.push(central, name);
  offset += local.length + name.length + data.length;
}
const index = Buffer.concat(headers);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50);
end.writeUInt16LE(entries.length, 8);
end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(index.length, 12);
end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...parts, index, end]);

await mkdir("dist", { recursive: true });
await writeFile("dist/To-Figma-Source.zip", zip);
const sum = createHash("sha256").update(zip).digest("hex");
await writeFile("dist/To-Figma-Source.sha256", `${sum}  To-Figma-Source.zip\n`);
console.log(
  `To-Figma-Source.zip ${entries.length} files (${skipped} excluded), ${zip.length} bytes, ${workspace ? "workspace based on" : "commit"} ${revision.slice(0, 7)}${dirty && allowDirty ? " (dirty tree allowed)" : ""}`,
);

// A source download must never carry any of these paths.
const forbidden = entries.filter(
  ({ name }) =>
    /^node_modules\//.test(name) ||
    /^\.git\//.test(name) ||
    /^\.claude\//.test(name) ||
    /^artifacts\//.test(name) ||
    /^dist\//.test(name) ||
    /\.local\.json$/.test(name),
);
if (forbidden.length)
  throw Error(
    `Source archive contains excluded paths: ${forbidden.map((f) => f.name).join(", ")}`,
  );

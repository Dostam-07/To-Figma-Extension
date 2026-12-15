#!/usr/bin/env node
/**
 * Builds To-Figma-Source.zip from the committed file list, not from the working
 * directory. Only tracked files enter the archive, and anything generated,
 * private or local is excluded by path, so node_modules, .git, .claude, caches,
 * artifacts and local captures can never leak into a source download.
 *
 * Run: npm run package:source
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { crc32, deflateRawSync } from "node:zlib";

const EXCLUDED = [
  /^node_modules\//,
  /^\.git\//,
  /^\.claude\//,
  /^\.vscode\//,
  /^\.idea\//,
  /^\.browser\//,
  /^\.cache\//,
  /^artifacts\//,
  /^dist\//,
  /^coverage\//,
  /^fixtures\//, // regression inputs stay in the repository, not in a download
  /^.*\.local\.json$/,
  /^.*\.log$/,
  /^.*\.zip$/,
  /^\.env/,
  /^\.DS_Store$/,
  /^Thumbs\.db$/,
];

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const files = tracked.filter(
  (file) => !EXCLUDED.some((pattern) => pattern.test(file)),
);
const skipped = tracked.length - files.length;

const parts = [];
const headers = [];
let offset = 0;
for (const file of files) {
  const input = await readFile(file);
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
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(index.length, 12);
end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...parts, index, end]);

await mkdir("dist", { recursive: true });
await writeFile("dist/To-Figma-Source.zip", zip);
const sum = createHash("sha256").update(zip).digest("hex");
await writeFile("dist/To-Figma-Source.sha256", `${sum}  To-Figma-Source.zip\n`);
console.log(
  `To-Figma-Source.zip ${files.length} files (${skipped} excluded), ${zip.length} bytes`,
);

// A source download must never carry any of these paths.
const forbidden = files.filter(
  (file) =>
    /^node_modules\//.test(file) ||
    /^\.git\//.test(file) ||
    /^\.claude\//.test(file) ||
    /^artifacts\//.test(file) ||
    /^dist\//.test(file) ||
    /\.local\.json$/.test(file),
);
if (forbidden.length)
  throw Error(`Source archive contains excluded paths: ${forbidden.join(", ")}`);

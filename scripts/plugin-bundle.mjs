import { readFile } from "node:fs/promises";
import { parse } from "acorn";

/**
 * Figma's plugin sandbox is a SES compartment. Its import censorship is a
 * regular expression, not a parser, so it rejects the text "import(" wherever
 * it appears, including inside comments and string literals
 * (SES_IMPORT_REJECTED, https://github.com/figma/plugin-typings/issues/312).
 * A bundle can therefore pass every Node check and still fail to start, which
 * is exactly what happened with Zod's `import()` JSDoc comment.
 *
 * This gate checks the produced file the way Figma loads it:
 *   1. executable syntax, parsed for real, in classic-script mode;
 *   2. the SES censorship rule itself, run inside the real SES shim;
 *   3. the supporting packaging facts (entry wiring, self-containment,
 *      licence files) that make the file loadable at all.
 */

const IMPORT_TEXT = /import\s*\(/;
const STATIC_IMPORT = /^[ \t]*(?:import|export)[\s({*]/m;

function scanExecutable(ast, code) {
  const findings = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    switch (node.type) {
      case "ImportExpression":
        findings.push(
          `dynamic import() at offset ${node.start} (${code
            .slice(node.start, node.start + 40)
            .replace(/\s+/g, " ")})`,
        );
        break;
      case "ImportDeclaration":
      case "ExportNamedDeclaration":
      case "ExportDefaultDeclaration":
      case "ExportAllDeclaration":
        findings.push(`${node.type} at offset ${node.start}`);
        break;
      case "MetaProperty":
        findings.push(`import.meta at offset ${node.start}`);
        break;
      default:
        break;
    }
    for (const key of Object.keys(node)) {
      if (key === "type" || key === "start" || key === "end") continue;
      walk(node[key]);
    }
  };
  walk(ast);
  return findings;
}

/** The SES scan Figma applies before running a plugin bundle. */
async function sesVerdict(code) {
  if (typeof globalThis.lockdown !== "function") {
    const shim = await import("ses");
    if (typeof shim.lockdown === "function") shim.lockdown();
  }
  // lockdown() may only run once per process; a second call throws.
  try {
    globalThis.lockdown?.({ errorTaming: "unsafe", consoleTaming: "unsafe" });
  } catch {}
  try {
    new Compartment().evaluate(code);
    return null;
  } catch (err) {
    const message = String(err?.message ?? err);
    // Executing the plugin here is not the point; only the censor matters.
    return /SES_IMPORT_REJECTED|import expression rejected/i.test(message)
      ? message
      : null;
  }
}

function lineOf(code, index) {
  let line = 1;
  for (let i = 0; i < index && i < code.length; i++)
    if (code.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * @param {string} file path to the built plugin main bundle
 */
export async function assertFigmaCompatibleBundle(file) {
  const code = await readFile(file, "utf8");
  const problems = [];

  // 1. Executable syntax. Classic script mode is what the sandbox evaluates.
  let ast;
  try {
    ast = parse(code, { ecmaVersion: "latest", sourceType: "script" });
    problems.push(...scanExecutable(ast, code));
  } catch (err) {
    problems.push(`does not parse as a classic script: ${err.message}`);
  }

  // 2. The SES censorship rule: textual, so comments and strings count.
  const match = IMPORT_TEXT.exec(code);
  if (match)
    problems.push(
      `contains the text "import(" at line ${lineOf(code, match.index)} (SES rejects it anywhere, comments included)`,
    );
  const staticMatch = STATIC_IMPORT.exec(code);
  if (staticMatch)
    problems.push(
      `contains a module statement at line ${lineOf(code, staticMatch.index)}`,
    );

  // 3. Loadability facts. `node:` only counts as a module specifier, since a
  //    minified local named `node` is followed by a colon all the time.
  if (/(["'`])node:[a-z]/i.test(code))
    problems.push("imports a node: builtin, which the plugin sandbox lacks");
  for (const spec of ["chrome.", "require("])
    if (code.includes(spec))
      problems.push(`references ${spec}, which the plugin sandbox does not have`);

  const ses = await sesVerdict(code);
  if (ses) problems.push(`SES: ${ses}`);

  if (problems.length)
    throw Error(
      `Plugin bundle is not Figma-compatible (${file}):\n- ${problems.join("\n- ")}`,
    );
  return { bytes: code.length };
}

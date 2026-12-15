import { readFile } from "node:fs/promises";
import { parse } from "acorn";

/**
 * Two separate questions, checked separately, both required before a release:
 *
 *  1. Syntax and censorship. Figma evaluates plugin code in a SES compartment
 *     whose import censorship is a regular expression, so the text "import(" or
 *     "import." is rejected wherever it appears, comments and strings included
 *     (SES_IMPORT_REJECTED, figma/plugin-typings#312). A bundle can pass Node,
 *     TypeScript, esbuild and every test and still refuse to start.
 *
 *  2. Startup. Evaluate the very same file inside the real SES shim with the
 *     plugin API supplied, and require that it reaches figma.showUI with the UI
 *     document. This catches a broken entry point, a startup throw, or a missing
 *     global. It is a simulation of the sandbox, not Figma Desktop.
 */

const IMPORT_TEXT = /import\s*\(/;
const STATIC_IMPORT = /^[ \t]*(?:import|export)[\s({*]/m;

function lineOf(code, index) {
  let line = 1;
  for (let i = 0; i < index && i < code.length; i++)
    if (code.charCodeAt(i) === 10) line++;
  return line;
}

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

async function loadSes() {
  if (typeof globalThis.lockdown !== "function") {
    const shim = await import("ses");
    if (typeof shim.lockdown === "function") shim.lockdown();
  }
  // lockdown() may only run once per process; a second call throws.
  try {
    globalThis.lockdown?.({ errorTaming: "unsafe", consoleTaming: "unsafe" });
  } catch {}
}

/** The SES scan Figma applies before running a plugin bundle. */
async function sesVerdict(code) {
  await loadSes();
  try {
    new Compartment().evaluate(code);
    return null;
  } catch (err) {
    const message = String(err?.message ?? err);
    // Running the plugin here is not the point; only the censor matters.
    return /SES_IMPORT_REJECTED|import expression rejected/i.test(message)
      ? message
      : null;
  }
}

/**
 * Syntax, module and censorship compatibility of the shipped bundle.
 *
 * @param {string} file path to the built plugin main bundle
 */
export async function assertFigmaCompatibleBundle(file) {
  const code = await readFile(file, "utf8");
  const problems = [];

  // 1. Executable syntax. Classic script mode is what the sandbox evaluates.
  try {
    const ast = parse(code, { ecmaVersion: "latest", sourceType: "script" });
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

/**
 * Startup execution: run the shipped bundle in a SES compartment with a stubbed
 * plugin API and require that it initialises the UI.
 *
 * @param {string} file built plugin main bundle
 * @param {string} uiFile built plugin UI document passed as `__html__`
 */
export async function assertPluginStartup(file, uiFile) {
  const code = await readFile(file, "utf8");
  const ui = await readFile(uiFile, "utf8");
  await loadSes();

  const seen = { ui: null, messages: [] };
  const node = (name) => ({
    name,
    children: [],
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    resize() {},
    remove() {},
  });
  const figma = {
    showUI: (html, options) => {
      seen.ui = { html, options };
    },
    ui: {
      postMessage: (message) => seen.messages.push(message),
      onmessage: null,
      resize() {},
      close() {},
    },
    on: () => {},
    currentPage: { id: "0:1", selection: [], children: [] },
    root: { children: [] },
    createFrame: () => node("FRAME"),
    createText: () => ({ ...node("TEXT"), fontName: null, characters: "" }),
    loadFontAsync: async () => {},
    createPage: () => node("PAGE"),
    createNodeFromSvg: () => node("FRAME"),
    createImage: () => ({ hash: "stub" }),
    viewport: { center: { x: 0, y: 0 }, scrollAndZoomIntoView() {} },
    notify: () => {},
    closePlugin: () => {},
    clientStorage: { getAsync: async () => undefined, setAsync: async () => {} },
    mixed: Symbol("mixed"),
  };

  let failure;
  try {
    new Compartment({ figma, __html__: ui }).evaluate(code);
  } catch (err) {
    failure = err;
  }

  if (failure)
    throw Error(
      `Plugin bundle does not start (${file}): ${failure?.message ?? failure}`,
    );
  if (!seen.ui) throw Error(`Plugin bundle never called figma.showUI (${file})`);
  if (!seen.ui.options || typeof seen.ui.options.width !== "number")
    throw Error(`figma.showUI was called without UI dimensions (${file})`);
  if (!seen.ui.html || seen.ui.html.length === 0)
    throw Error(`figma.showUI received an empty UI document (${file})`);
  if (seen.ui.html.includes("__VERSION__"))
    throw Error(`UI document still contains the __VERSION__ placeholder (${file})`);
  if (typeof figma.ui.onmessage !== "function")
    throw Error(`Plugin bundle never wired figma.ui.onmessage (${file})`);

  return { bytes: code.length, width: seen.ui.options.width };
}

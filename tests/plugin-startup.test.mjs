import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

/**
 * Executes the shipped plugin bundle the way the Figma sandbox does: a SES
 * compartment, with the plugin API supplied as a global. This is a startup
 * smoke test, not Figma: it proves the file is not vetoed by import censorship
 * and that it runs to `figma.showUI(...)`. A real Figma Desktop launch is a
 * separate acceptance step and is not claimed here.
 */
test("the shipped plugin bundle starts under SES and calls showUI", async () => {
  const code = await readFile("dist/plugin/main.js", "utf8");
  const ui = await readFile("dist/plugin/ui.html", "utf8");

  const { lockdown } = await import("ses");
  try {
    lockdown({ errorTaming: "unsafe", consoleTaming: "unsafe" });
  } catch {
    // lockdown runs once per process; a prior test may have done it.
  }

  const seen = { showUI: null, messages: [], handlers: [] };
  const node = (name) => ({ name, children: [], appendChild(c) { this.children.push(c); return c; }, resize() {}, remove() {} });
  const figmaStub = {
    showUI: (html, options) => {
      seen.showUI = { html, options };
    },
    ui: {
      postMessage: (m) => seen.messages.push(m),
      onmessage: null,
      resize() {},
      close() {},
    },
    on: (event, handler) => seen.handlers.push({ event, handler }),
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

  let error;
  try {
    // SES endowments are the Compartment's own constructor argument.
    new Compartment({ figma: figmaStub, __html__: ui }).evaluate(code);
  } catch (err) {
    error = err;
  }
  assert.equal(
    error,
    undefined,
    `bundle threw at startup: ${error?.message ?? ""}`,
  );
  assert.ok(seen.showUI, "figma.showUI was never called");
  assert.equal(seen.showUI.options.width, 416);
  assert.ok(
    seen.showUI.html.includes("__VERSION__") === false,
    "the UI html still contains an unsubstituted __VERSION__ placeholder",
  );
  assert.equal(
    typeof figmaStub.ui.onmessage,
    "function",
    "the plugin never wired its UI message handler",
  );
});

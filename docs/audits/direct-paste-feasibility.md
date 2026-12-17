# Phase 2 Feasibility Spike — Direct Native Figma Canvas Paste

## Objective

Enable **Quick Copy** directly from an active browser tab into an open Figma canvas (`Ctrl/Cmd+V`) with **both the companion Figma plugin closed and the localhost bridge stopped**, producing native editable Figma layers and Auto Layout (never whole-page SVG or flattened screenshots).

## Evaluated Wire Format & Adapter Architecture

- **Clipboard MIME & HTML Envelope**: Figma reads `text/html` containing `<span data-metadata="<!--(figmeta)...(/figmeta)-->"></span>` and `<span data-buffer="<!--(figma)...(/figma)-->"></span>`. Using attribute-embedded comment markers avoids WebKit/Chromium stripping top-level HTML comments.
- **Binary Codec**: `@figit/fig-kiwi@0.2.0` (MIT) + `fflate` (MIT) + `@noble/hashes/sha1` (MIT) encode the `fig-kiwi` payload (`"fig-kiwi"` magic, schema version, deflated Figma Kiwi schema, deflated `Message` containing `type: "NODE_CHANGES"`, `nodeChanges`, and binary `blobs`).
- **Adapter Isolation**:
  - `shared/figma-kiwi.ts`: Pure `buildFigmaClipboardPayload(capture)` reusing `prepareDocumentFlow()`, `inferStack()`, and `sizing()` from `shared/layout.ts` and `shared/sizing.ts`. Emits `DOCUMENT` -> `CANVAS` -> `FRAME` / `TEXT` / `RECTANGLE`, `stackMode` (`HORIZONTAL` / `VERTICAL`), `stackSpacing`, per-side stack padding, `stackPrimarySizing` / `stackCounterSizing`, child grow/stretch/absolute positioning, borders, corners, shadows, gradients, scrolling hints, and SHA-1 keyed `IMAGE` fills stored in `blobs[]`.
  - `extension/figma-clipboard.ts`: Browser clipboard writer using `navigator.clipboard.write([ClipboardItem])` with synchronous `execCommand("copy")` HTML event fallback, optional small inline SVG icon rasterization (never frames/text/components), and explicit clipboard size budget protection.

## Spike Verification Results

- **Automated Chromium + Kiwi Round-Trip (`tests/direct-paste.test.mjs`)**: Verified in headless Chromium against a localhost fixture with image asset, nested horizontal/vertical Flexbox Auto Layout, padding, border, shadows, editable text headings/paragraphs, and accent rectangle bar:
  - Live `navigator.clipboard.write()` wrote `text/html` to Chromium clipboard and `navigator.clipboard.read()` recovered the unmodified payload.
  - `parseClipboardHtml()` + `decodeFigmaData()` + `treeOrder()` reconstructed the complete node hierarchy, binary image blob, `FRAME`/`TEXT`/`RECTANGLE` types, `HORIZONTAL` and `VERTICAL` `stackMode`, `stackSpacing: 16`, and `21px` padding (`20px` CSS padding + `1px` inside border).
- **Remaining Native Verification Gap**: Live paste into the desktop/web Figma canvas requires interactive verification in an authenticated Figma editor (`Ctrl/Cmd+V` with To Figma plugin closed and bridge stopped) to confirm visual and editability fidelity across real sites.

## Known Tradeoffs in Quick Copy vs Advanced Import

- Complex inline `<svg>` paths are not serialized into raw Kiwi `VectorNetwork` blobs in v1 of Quick Copy; small inline `<svg>` icons (`<= 256px`) can be rasterized per-icon with an explicit warning, while larger vectors or complex designs should use **Advanced Import** (`TO-FIGMA/1 ` bundle via companion plugin, which runs native `figma.createNodeFromSvg`, Figma Variable collections, multi-viewport batch imports, Component extraction, and Map state variants).

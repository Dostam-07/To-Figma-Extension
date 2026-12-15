# To-Figma Codebase Audit

The [Round 3 audit](round3-audit.md) records changes and current limits for 0.3.1. Findings below describe the earlier baseline unless explicitly updated.

Audit conducted against the repository source files and build outputs. Findings are classified into: **Confirmed bug**, **Reproducible failure**, **Architectural gap**, **Missing feature**, **Performance risk**, **Security risk**, **Documentation discrepancy**, and **Unverified hypothesis**.

---

## Executive Summary

The repository has a working Website → Figma native DOM/CSS capture core (`extension/capture.ts`, `shared/layout.ts`, `shared/sizing.ts`, `plugin/render.ts`) for manual copy/paste captures, plus an interactive Shadow DOM inspector (`extension/picker.ts`). However, direct inspection identified **critical P0 bugs and architectural gaps** in the URL import workflow, paste event handling, WebGL/memory complexity gating, partial-failure/cancellation accounting, transactional rollback, scrollable clipping exclusions, build hygiene, and responsive testing.

---

## P0 Findings (Critical — Must Fix First)

### A1. Global `paste` handler intercepts URL and numeric input pasting
- **Classification**: Confirmed bug · Reproducible failure
- **Severity**: P0
- **Location**: [plugin/ui.html](../../plugin/ui.html#L823-L838)
- **Evidence**:
  `document.addEventListener("paste", ...)` calls `event.preventDefault()` and `submit(text)` for any non-empty clipboard text when `activeTab !== "img"` without checking `event.target`.
- **Reproduction**:
  1. Open the plugin UI on the default `URL to Figma` tab.
  2. Focus `#url-input` (`input[type="url"]`).
  3. Copy `http://localhost:3000` to clipboard and press `Ctrl+V` / `Cmd+V`.
  4. **Actual**: `#url-input` remains empty; UI switches to `Import failed` with `"Paste a To Figma v1 capture."`.
- **Proposed Fix**:
  Allow default browser paste inside editable inputs (`INPUT`, editable `TEXTAREA`, `[contenteditable]`) other than `#paste-box`. Route capture text paste only on `#paste-box` or non-editable areas when on `clip`/`url` tabs, and image paste only in `img` mode (or non-input targets when a valid image is on the clipboard). Never mutate or clear `#url-input` on invalid clipboard text.

---

### A2. Extension build (`scripts/build.mjs`) lacks clean output, manifest verification, and version stamping
- **Classification**: Confirmed bug · Packaging risk
- **Severity**: P0
- **Location**: [scripts/build.mjs](../../scripts/build.mjs), [README.md](../../README.md#L56-L59)
- **Evidence**:
  - `scripts/build.mjs` runs `mkdir` + `copyFile` without removing old files in `dist/extension` or `dist/plugin`, leaving stale build artifacts if files are renamed/removed.
  - `scripts/build.mjs` does not validate UTF-8 no-BOM JSON, MV3 `manifest.json` structure, Figma `manifest.json` structure, or verify that every referenced icon/HTML/script file exists in `dist/` and matches `package.json` version.
  - `README.md` lines 56–59 contain machine-specific absolute Windows paths (`c:\Users\dosta\Downloads\To-Figma\dist\extension`).
  - `tests/extension-manifest.test.mjs` only tests Chromium, not installed Chrome or Microsoft Edge.
- **Proposed Fix**:
  Atomically clean and rebuild `dist/extension` and `dist/plugin`, validate both manifests and referenced assets, assert matching version with `package.json`, emit build info in console/summary without polluting extension/plugin manifests, test loading in Chrome and Edge where installed, and replace machine-specific paths in docs.

---

### A3. Non-functional URL-to-Figma import (`networkAccess: ["none"]`, no capture-job transport)
- **Classification**: Architectural gap · Missing feature
- **Severity**: P0
- **Location**: [plugin/manifest.json](../../plugin/manifest.json#L9), [plugin/ui.html](../../plugin/ui.html#L439-L695), [extension/worker.ts](../../extension/worker.ts)
- **Evidence**:
  - The plugin UI presents a `URL to Figma` tab and primary `Import` button, but `importBtn.onclick` only populates a manual clipboard queue (`queue = { url, viewports, done: 0 }`) and displays `#url-guide`.
  - `plugin/manifest.json` restricts `"networkAccess": { "allowedDomains": ["none"] }`.
  - `extension/worker.ts` has no capture-job communication channel, local bridge registration, or automated capture dispatch.
- **Proposed Fix**:
  - Implement an authenticated, loopback-only local bridge (`scripts/bridge.mjs`, `npm run bridge`, bound to `127.0.0.1`) using unpredictable session tokens, unpredictable per-request `requestId`s, strict origin/Host validation, and zero arbitrary file access.
  - Allow the Figma plugin `devAllowedDomains` (keeping `allowedDomains` minimal/scoped cleanly for local loopback bridge while documenting security model) to submit jobs to the loopback bridge and receive captures automatically when the user activates/pairs the extension on the target browser tab (`activeTab` + `scripting` preserved in `extension/manifest.json`).
  - Preserve **Guided Browser Capture (Clipboard Queue)** as the zero-daemon fallback and label the UI honestly based on live verified bridge/extension state.

---

### A4. Missing capture identity, source URL provenance, and queue validation
- **Classification**: Confirmed bug · Security / Integrity risk
- **Severity**: P0
- **Location**: [shared/schema.ts](../../shared/schema.ts#L88-L108), [extension/capture.ts](../../extension/capture.ts#L756-L802), [plugin/ui.html](../../plugin/ui.html#L746-L888)
- **Evidence**:
  - `shared/schema.ts` `meta` has no `captureId`, `requestId`, sanitized `sourceUrl`, `capturedAt`, `scope`, `options`, `status`, or `truncation`.
  - `plugin/ui.html` advances `queue.done++` for any valid `TO-FIGMA/1 ` payload regardless of whether it came from the requested URL, requested viewport, or was already imported (duplicate paste).
- **Proposed Fix**:
  Add optional version-compatible v1 metadata fields (`captureId`, `requestId`, sanitized `sourceUrl` omitting query/credentials/hash, `viewport`, `capturedAt`, `scope`, `options`, `theme`, `status`, `truncation`). Validate incoming captures in `plugin/ui.html` and `plugin/main.ts` before importing or advancing the queue: reject wrong site, wrong viewport, duplicate `captureId`, mismatched `requestId`, and cancelled/stale jobs.

---

### A5. Lack of automated multi-viewport responsive capture & misleading responsive tests
- **Classification**: Missing feature · Confirmed test gap
- **Severity**: P0
- **Location**: [extension/picker.ts](../../extension/picker.ts#L104-L415), [extension/worker.ts](../../extension/worker.ts), [tests/url-plugin.test.mjs](../../tests/url-plugin.test.mjs#L83-L233)
- **Evidence**:
  - Clicking `+ Viewport` only pushes `lastData` into an array and tells the user to resize their browser manually; clicking `Import` with Desktop/Tablet/Mobile selected does not trigger independent renders at those viewports.
  - `tests/url-plugin.test.mjs` wraps the exact same `220×60` `baseData.root` twice in `variantBundle` and pastes the same `fixtureRaw` twice sequentially, proving queue indexing rather than true responsive DOM/CSS capture.
- **Proposed Fix**:
  - Implement real multi-viewport capture in the extension without requiring `chrome.debugger`: resize the active tab's window via `chrome.windows.update` (saving and restoring original window bounds and scroll offsets in `finally`), and when OS minimum window width/screen limits clamp the viewport (e.g. `390px`/`320px` mobile on desktop Windows), render an isolated hidden same-origin/stylesheet-cloned `<iframe>` at the exact target width and height so real `@media` queries, responsive Flexbox/Grid, container queries, and visibility rules evaluate independently. Report exact partial viewport failures.
  - Upgrade `tests/url-plugin.test.mjs` to render a real responsive localhost app at `1440px`, `768px`, and `390px`, assert differing DOM/geometry and matching metadata, and assert rejection of wrong-viewport, wrong-origin, and duplicate captures.

---

### A6. `includeScrollable: false` still captures hidden offscreen scroll descendants; scroll coverage gaps
- **Classification**: Confirmed bug · Missing feature
- **Severity**: P0
- **Location**: [extension/capture.ts](../../extension/capture.ts#L623-L656)
- **Evidence**:
  - When `includeScrollable` is `false`, lines 641–644 set `node.clip = true` and emit a warning, then lines 649–656 **still traverse and serialize every child inside `el.childNodes`**, bloating node count and failing to exclude offscreen content.
  - Document-level (`body`/`html`) scroll containers inside full-page captures and lazy-loaded `<img loading="lazy">` / dynamically mounted scroll regions are not actively revealed within configurable budgets before restoring scroll offsets.
- **Proposed Fix**:
  When `includeScrollable === false`, test descendant `getBoundingClientRect()` against the scroll container's visible viewport rect and omit completely offscreen descendants while retaining partially visible/sticky items properly. Add bounded opt-in scroll pass (within `maxScrollExtent`, restoring all scroll offsets inside `finally`, deduplicating sticky/fixed elements) for lazy-loaded content and report incomplete/unmounted ranges honestly.

---

### A7. WebGL & memory risk bugs in `shared/complexity.ts` and `plugin/render.ts`
- **Classification**: Confirmed bug · Performance risk
- **Severity**: P0
- **Location**: [shared/complexity.ts](../../shared/complexity.ts#L40-L115), [plugin/render.ts](../../plugin/render.ts#L149-L409)
- **Evidence**:
  1. `estimatePngVram()` checks `if (width > 16384 || height > 16384) return { width, height, vramBytes: 0 }` — returning **zero VRAM** for giant textures!
  2. `estimatePngVram()` does not validate the 8-byte PNG signature (`89 50 4E 47 0D 0A 1A 0A`), `"IHDR"` chunk tag, or `width === 0 || height === 0`.
  3. `maxDepth` is computed in `estimateComplexity()` (line 66) but **never evaluated** in `reasons` or `high` risk.
  4. `svgs > 50` adds a reason string but neither `svgs` count nor SVG character/path complexity contributes to `risk === "high"`.
  5. `schema.ts` `unpack()` has no preflight JSON size or recursion depth limit before `JSON.parse` / `check()`, risking stack overflow or OOM.
  6. `render.ts` does not check `options.cancel?.()` inside `applyDesignSystem()` or `extractComponents()`, does not yield in those loops, and `images` deduplication uses array index rather than asset content hash.
- **Hypothesis on user-reported WebGL crash**:
  The Figma Desktop error *"we're having trouble with WebGL"* can stem from OS/GPU driver or Electron GPU process loss independently of any plugin; **however**, unvalidated huge PNGs bypassing the VRAM estimator, excessive un-resampled images in `import-image`, and unbounded depth/effects/nodes can exacerbate Figma GPU texture exhaustion.
- **Proposed Fix**:
  Fix PNG signature + IHDR validation, eliminate the `0` VRAM bug for `>16384` textures (use `BigInt`/safe product capping and flag `risk = "high"`), enforce `maxDepth`, `assetBytes`, `effects`, and SVG complexity in `estimateComplexity()`, add preflight payload size & depth guards in `unpack()`, hash-deduplicate assets in `render.ts`, add cancellation/yield hooks to design system & component steps, and avoid auto-zooming into corrupted/extreme frame bounds.

---

### A8. Image import fails to resample oversized images and leaks orphaned nodes on failure
- **Classification**: Confirmed bug · Memory risk
- **Severity**: P0
- **Location**: [plugin/main.ts](../../plugin/main.ts#L30-L90), [plugin/ui.html](../../plugin/ui.html#L780-L804)
- **Evidence**:
  - `plugin/main.ts:34-52` clamps `frame`/`rect` dimensions to `4096 px`, then passes full un-resampled `bytes` directly to `figma.createImage(bytes)`.
  - Lines 45–52 call `figma.createFrame()` and `figma.createRectangle()` **before** `figma.createImage(bytes)` with no rollback on error: if `createImage` fails (e.g., corrupted file or WebP in unsupported host), two empty orphaned nodes stay on `figma.currentPage`.
  - No cancellation check or explicit resampling warning for actual pixel downsampling.
- **Proposed Fix**:
  Resample oversized (`>4096 px`) or WebP/AVIF raster images via `<canvas>` in `plugin/ui.html` before transfer, validate dimensions & headers before node creation, check cancellation, warn when resampled, and wrap node creation in transactional cleanup.

---

### A9. Partial failure and cancellation accounting reports unbuilt viewports and removed nodes
- **Classification**: Confirmed bug
- **Severity**: P0
- **Location**: [plugin/render.ts](../../plugin/render.ts#L344-L459), [plugin/main.ts](../../plugin/main.ts#L192-L196)
- **Evidence**:
  - Line 432 emits `report.viewports` from `data.variants.map(...)` even when later variants failed or were cancelled and removed at line 361.
  - Line 442 reports `layers: made.length`, including nodes removed during failed variant cleanup.
  - Line 370 loops over `mappings.values()` including removed nodes from failed viewports, polluting `maxError` and `warnings`.
  - `plugin/main.ts` replies `done: true` even on partial completion or cancellation after viewport 1.
- **Proposed Fix**:
  Track explicit `jobState` (`pending | capturing | processing | importing | completed | partial | cancelled | failed`), record `requestedViewports`, `succeededViewports`, `failedViewports`, `cancelledViewports`, `skippedViewports`, commit nodes/mappings per completed viewport only, filter removed nodes from all metrics, and surface explicit `partial` / `cancelled` UI states.

---

### A10. Non-transactional imports leak Figma Styles, Variables, and orphaned Components on failure
- **Classification**: Confirmed bug
- **Severity**: P0
- **Location**: [plugin/render.ts](../../plugin/render.ts#L394-L463), [plugin/design-system.ts](../../plugin/design-system.ts#L21-L269)
- **Evidence**:
  - `applyDesignSystem()` creates PaintStyles, TextStyles, EffectStyles, Variables, and VariableCollections without registering them for rollback.
  - `extractComponents()` mutates frames via `createComponentFromNode()` and deletes `duplicates` while catching errors silently (`catch {}`); if a later step throws or cancels, `render.ts` only removes `made` nodes and leaves orphaned styles/variables/collections behind without diagnostics.
- **Proposed Fix**:
  Introduce a `Transaction` tracker recording every newly created `SceneNode`, `PaintStyle`, `TextStyle`, `EffectStyle`, `Variable`, and newly created `VariableCollection` (never removing pre-existing user items). Roll back newly created artifacts on fatal error or cancellation, clean up partial component conversions safely, and replace silent `catch {}` blocks with warnings.

---

## P1 Findings (Fidelity, Component Inference, Design System, Security & UX)

### B1. Native visual fidelity gaps (card 3.64% / dashboard 2.01% vs 2% target)
- **Classification**: Confirmed limitation / Gap
- **Severity**: P1
- **Location**: [extension/style.ts](../../extension/style.ts), [extension/capture.ts](../../extension/capture.ts), [plugin/render.ts](../../plugin/render.ts)
- **Evidence**:
  - `style.ts`: Uniform borders approximated from top edge (`borderTopWidth`/`borderTopColor`), linear/radial gradients omitted (`warn("Multiple backgrounds or gradient omitted")`), 2D transforms omitted cleanly only via bounds, elliptical corner radii approximated.
  - `capture.ts`: Pseudo-elements (`::before`, `::after`) omitted with warnings; CSS Grid (`display: grid`) falls back to `flow: "infer"` rather than multi-row grid tracks/wrapped flex rows; individual border sides (`borderBottom`, etc.) dropped on `stroke`.
  - `render.ts`: Font substitution (`Arial`/`Segoe UI` -> `Inter`) drives glyph metric & wrapping drift.
- **Proposed Fix**:
  Add linear gradient fill mapping (`GRADIENT_LINEAR`), per-side border support (individual stroke weights where uniform color or Figma `strokeTopWeight`/`strokeRightWeight`/`strokeBottomWeight`/`strokeLeftWeight`), better font matching + letter-spacing/line-height precision, wrapped/grid row decomposition where unambiguous, and stacking-order (`z-index`) sorting while keeping containers strictly editable.

---

### B2. Over-aggressive component equivalence merging (`plugin/design-system.ts`)
- **Classification**: Confirmed bug
- **Severity**: P1
- **Location**: [plugin/design-system.ts](../../plugin/design-system.ts#L179-L268)
- **Evidence**:
  - `signature()` returns `"T"` for every text node, `"R"` for every rectangle, and `F(layoutMode:childSigs)` ignoring fills, strokes, typography size/weight, radii, padding, gap, dimensions, and semantic roles.
  - Two totally different cards that both happen to have a vertical stack of `[image, heading, body]` are collapsed into instances of the first, while `syncOverrides()` does not sync typography size/weight, padding, gap, radii, or strokes!
- **Proposed Fix**:
  Include layout properties (axis, padding, gap, alignment, approximate sizing band), semantic role, typography token, radii, stroke, fills/background, and aspect consistency in component equivalence grouping; expand `syncOverrides()` or skip merging when properties diverge; preserve clean independent frames unless equivalence is verified; keep `components` extraction opt-in by default (`#opt-comp` unchecked).

---

### B3. Design system extraction lacks CSS custom property provenance and spacing/radius tokens
- **Classification**: Incomplete feature
- **Severity**: P1
- **Location**: [plugin/design-system.ts](../../plugin/design-system.ts#L21-L177), [extension/capture.ts](../../extension/capture.ts)
- **Evidence**:
  - `applyDesignSystem()` extracts literal hex paint styles/variables, text styles, and effect styles, but does not inspect CSS custom properties (`--*`) from accessible stylesheets/computed styles or distinguish explicit source tokens from inferred tokens, and leaves stroke/fill binding minimal.
- **Proposed Fix**:
  Collect accessible `--*` custom properties in `capture.ts` (matching resolved color/size values where safe without inventing names), surface explicit vs inferred token tags in `design-system.ts` and diagnostics, avoid duplicating existing styles/variables across repeated imports, and guard Figma Variable quotas cleanly.

---

### B4. SVG sanitization & payload validation at plugin import boundary
- **Classification**: Security risk
- **Severity**: P1
- **Location**: [shared/schema.ts](../../shared/schema.ts#L76-L80), [plugin/render.ts](../../plugin/render.ts#L155-L157)
- **Evidence**:
  `extension/capture.ts` sanitizes inline `<svg>` before copy, **but untrusted clipboard payloads pasted directly into Figma skip SVG sanitization** because `shared/schema.ts` only checks `svg: z.string().min(1)` and `render.ts` passes `d.svg` straight into `figma.createNodeFromSvg(d.svg)`.
- **Proposed Fix**:
  Add structural SVG validation/sanitization in `shared/schema.ts` (or a shared `sanitizeSvgMarkup` helper) rejecting `<script`, `<foreignObject`, `on*=` attributes, `javascript:` URLs, external `href`, and oversized SVGs (>100 KB / excessive primitives) at the import boundary as well.

---

### B5. Open Shadow DOM & same-origin iframe traversal gaps
- **Classification**: Incomplete feature
- **Severity**: P1
- **Location**: [extension/capture.ts](../../extension/capture.ts#L615-L618)
- **Evidence**:
  `if (el.matches("video,iframe,object,embed") || el.shadowRoot)` immediately omits all shadow hosts and iframes with `"Embedded content omitted"`.
- **Proposed Fix**:
  Traverse open `el.shadowRoot` trees (via `assignedNodes()` for slots when accessible) and readable same-origin `iframe.contentDocument` subtrees with normalized coordinates, while still treating closed shadow trees, cross-origin iframes, and `<video>` as warned placeholders.

---

## P2 & Documentation Findings

### C1. Image-to-Figma labeling accuracy
- **Classification**: Documentation / UX discrepancy
- **Severity**: P2
- **Location**: [plugin/main.ts](../../plugin/main.ts#L45-L89), [plugin/ui.html](../../plugin/ui.html#L475-L482)
- **Evidence**:
  `plugin/ui.html` tab reads `Image` and `main.ts` creates a single raster `RectangleNode` ("Raster image") inside a `FrameNode`. Status already notes `Pipeline B · Raster reference only`, which should also be clearly labeled **Image Reference** in the UI copy/panel.

### C2. Documentation reconciliation & feature-status matrix
- **Classification**: Documentation discrepancy
- **Severity**: P2
- **Location**: [README.md](../../README.md), [ARCHITECTURE.md](../architecture.md), [KNOWN_LIMITATIONS.md](../../KNOWN_LIMITATIONS.md), [PRODUCT_SPEC.md](../product-spec.md), [PROGRESS.md](../progress.md), [ROADMAP.md](../../ROADMAP.md), [TESTING.md](../testing.md), [DECISIONS.md](../decisions.md)
- **Evidence**:
  - `README.md` embeds hardcoded machine-local paths (`c:\Users\dosta\...`).
  - Older docs conflict on implemented status of URL import, multi-viewport responsive capture, design systems, and complexity safety. Reconcile into a single authoritative feature-status matrix after fixes land.

---

## Resolution Status (Implemented & Verified in Codebase)

| ID | Summary | Resolution |
| --- | --- | --- |
| A1 | Global paste interception | Fixed in `plugin/ui.html`: editable inputs (`#url-input`, `#bridge-token`, custom numbers) bypass capture paste interception cleanly |
| A2 | Clean atomic build & manifest verification | Fixed in `scripts/build.mjs`: staging swap, UTF-8 no-BOM check, version sync, file/icon checks; Chromium & Edge tested in `tests/extension-manifest.test.mjs` |
| A3 | URL-to-Figma transport architecture | Implemented optional authenticated loopback bridge (`scripts/bridge.mjs`, `plugin/manifest.json` `devAllowedDomains`) + explicit Guided Browser Capture fallback |
| A4 | Capture identity & queue validation | Extended `shared/schema.ts` with `captureId`, `requestId`, sanitized `sourceUrl`, `viewport`, `capturedAt`, `scope`, `status`, `truncation`; enforced in `plugin/ui.html` |
| A5 | Responsive capture & misleading tests | Added `extension/responsive-frame.ts` + `chrome.windows.update` / iframe responsive capture in `extension/worker.ts` (with `finally` restore) and upgraded `tests/url-plugin.test.mjs` |
| A6 | Scrollable clipping exclusion & lazy loading | Fixed `includeScrollable: false` in `extension/capture.ts` to omit offscreen descendants + added bounded scroll exploration with restored offsets |
| A7 | WebGL & complexity safety guards | Fixed `estimatePngVram()` (`>16384` VRAM, signature + IHDR check), added `maxDepth`/`svgBytes`/`assetBytes` risk scoring, payload/depth guards in `unpack()`, and content digest deduplication in `plugin/render.ts` |
| A8 | Image downsampling & cleanup | Added UI `<canvas>` resampling `>4096 px` + signature check + transactional cleanup in `plugin/main.ts` |
| A9 | Partial failure & cancellation reporting | Added `jobState`, per-viewport tracking (`succeededViewports`/`failedViewports`/`cancelledViewports`), and live-node filtering in `plugin/render.ts` |
| A10 | Transactional import rollback | Added `ImportTransaction` in `plugin/design-system.ts` + `plugin/render.ts` rolling back nodes, styles, variables, collections, and instances |
| B1-B5 | Fidelity, equivalence, tokens, SVG boundary, Shadow DOM | Added `GRADIENT_LINEAR`, per-side strokes, `zIndex` ordering, strict visual+structural `visualSignature()`, `--*` CSS token provenance, `shared/svg.ts` boundary sanitization, and open Shadow DOM / same-origin iframe traversal |
| C1-C2 | Image Reference labeling & docs reconciliation | Relabeled tab as **Image Reference**, removed hardcoded paths in `README.md`, reconciled docs and authoritative matrix |


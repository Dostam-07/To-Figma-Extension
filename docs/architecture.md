# Capture and reconstruction

The browser and bridge use the same viewport job. A per-window lock protects resize and restoration. Manual capture sessions are bound to the originating document and use viewport IDs for retry and ordered transfer. See [the audit](audits/round3-audit.md).

Use this guide to extend one stage without importing browser objects into the editor. Start with the [decision record](decisions.md) for alternatives and [feasibility matrix](../KNOWN_LIMITATIONS.md) for boundaries.

## Data flow

The system enforces a strict boundary between **Pipeline A (Website → Figma, primary)** and a future **Pipeline B (Image → Figma, secondary)**. Pipeline A never uses screenshot recognition when live DOM and computed CSS are available. Both pipelines target the same [wire schema](../shared/schema.ts) and share [the native Figma renderer](../plugin/render.ts).

1. The MV3 worker (`extension/worker.ts`) injects an isolated picker into the active top document on demand. A closed shadow root contains controls. Esc, reinjection, or page exit disposes listeners.
2. The capture adapter reads [resolved CSS](https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle), [border boxes](https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect), and [text fragments](https://developer.mozilla.org/en-US/docs/Web/API/Range/getClientRects). It flattens `display: contents` wrappers, skips `content-visibility: hidden` and collapsed `<details>` bodies, filters private fields, and collapses simple label wrappers. Inline `<svg>` elements are serialized as sanitized, self-contained vector markup (`svg` kind) when safe; loaded readable raster images and `<canvas>` elements are PNG-encoded and deduplicated. Relative `file://` images route through the worker only when Chrome grants `isAllowedFileSchemeAccess()`. The default pass makes no network requests. An explicit public image retry permits CORS reads of loaded cross-origin HTTPS images without credentials, referrer, redirects, embedded credentials, or query parameters.
3. **Copy to Figma** writes a versioned plain-text envelope (`TO-FIGMA/1 `). On non-HTTPS HTTP origins, `transfer.ts` streams chunks to `copy.html` and waits 150 ms after `writeText` before closing so the OS clipboard commits. The [plugin UI iframe](https://developers.figma.com/docs/plugins/how-plugins-run/) forwards only prefixed paste data and maintains session import history. The sandbox validates with Zod before creating nodes. The [manifest](https://developers.figma.com/docs/plugins/manifest/) restricts plugin network access.
4. The independent layout solver proposes a stack per frame. The adapter loads available [editor fonts](https://developers.figma.com/docs/plugins/async-tasks/), creates native frames, text, image rectangles, and `createNodeFromSvg` vectors, resolves [image handles](https://developers.figma.com/docs/plugins/working-with-images/), measures drift, and reports substitutions plus Auto Layout coverage. The plugin tracks nodes for cleanup on build errors, selects the result, and offers a diagnostic PNG.

## Wire contract

[The executable schema](../shared/schema.ts) is authoritative. The ASCII prefix is `TO-FIGMA/1 ` including the trailing space. JSON follows. Require matching prefix and version. Reject unknown versions and dangling image indices. Add optional fields compatibly within a version. Require fixtures and a migration or explicit rejection for breaking changes.

| Field | Meaning |
| --- | --- |
| version, root, warnings, assets | Integer 1, one layer tree, human-readable diagnostics, and deduplicated base64 PNG strings |
| kind, name, children | `frame`, `text`, `image`, or `svg`. Labels prefer aria-label, then role, then tag. Leaves have no children |
| box | x, y, w, h in fractional CSS pixels. Root starts at zero. Child positions are relative to the parent border box at scroll origin |
| paint, opacity, stroke, radii, shadows | Normalized RGBA, element opacity, one inside stroke, clockwise corners from top left, and ordered shadow records |
| padding, flow, justify, align, grow, floating | Top/right/bottom/left insets including border. Flow is row, column, infer, or free. Separate out-of-flow children before solving |
| widthPolicy, heightPolicy, role | Optional CSS Typed OM dimension hints (auto, relative or fixed), and semantic text or action roles. Older v1 payloads still parse |
| scroll | Original offsets, scrollWidth, scrollHeight, and two independent overflow flags. Outer box gives viewport bounds |
| text | Literal string, first family, numeric weight, italic, size, pixel line height, tracking, color, and alignment |
| asset, fit | Zero-based index or null with a warning. Centered cover or contain |
| svg | Sanitized, self-contained inline `<svg>` markup for native `createNodeFromSvg` vector nodes |
| meta | Optional capture metadata (e.g., `breakpoints`, `viewport`, `theme`, `multiSelectCount`) |
| variants | Optional array of `{ label, viewport, root }` responsive frames sharing the top-level `assets` table |

Do not persist a page URL, markup, source URLs, site storage, cookies, or form values. Text and accessibility names themselves can be sensitive. No arbitrary CSS, HTML, or scripts execute in the plugin. A large clipboard can still exhaust memory. Treat the prototype as a tool for trusted captures.

## Layout strategy

A border adds to browser content insets. Use inside strokes with layout stroke inclusion disabled to avoid counting it twice. Work bottom up. Keep DOM order. Exclude floating nodes from spacing and retain their measured positions. Test the CSS axis, or both axes when unspecified. Compute adjacent gaps, remaining free space, and start, center, end, and space-between origins. Test each cross-axis alignment. Score by maximum absolute displacement across both coordinates. Resolve near ties with the declared CSS alignment. Reject overlaps, scroll hosts, multi-item wrap, reverse flow, and predictions above 0.75 px.

Create [native stacks](https://developers.figma.com/docs/plugins/api/properties/nodes-layoutmode/) with fixed outer dimensions. This is an initial geometry check before responsive sizing. If a child differs by more than 1 px on either origin or dimension after layout, reset that parent to free positioning. Report the downgrade. A correct box alone says nothing about glyph clipping. Keep the export test independent.

[The sizing solver](../shared/sizing.ts) uses CSS dimension hints, padded spans and the chosen axis. Use [Hug, Fill, and Fixed](https://developers.figma.com/docs/plugins/api/properties/nodes-layoutsizinghorizontal/) only after attaching children. Hug a packed auto-height container and an intrinsic button. Give a full-width paragraph Fill and auto-height text. Text in an intrinsic label grows on both axes. Avoid filling a parent axis that hugs its children. Allow one growing child on a bounded axis and preserve measured absolute placements. A filled image with intrinsic height requests an aspect lock. Recheck drift after sizing and report differences above 1 px.

Next, compare wrapping and [native grid](https://developers.figma.com/docs/plugins/api/properties/nodes-gridrowcount/) candidates across actual breakpoint samples. Use track boundaries and spans, or aligned nested rows if compatible. Prefer fewer layers on equal error. Keep semantic, clipping, painted, and scrolling frames. Merge repeated components only after matching structure, style, and editable differences. Require confirmation before publishing shared resources.

## Scroll strategy

The passive pass visits mounted children beyond clipping bounds. For each nested scroller, child origin equals child client origin minus container client origin plus that container's offset. Never add an ancestor offset twice. Keep the viewport clipped and set [prototype overflow](https://developers.figma.com/docs/plugins/api/OverflowDirection/). A dedicated unclipped content frame preserves the measured scroll width and height. Captured descendants keep their origin-relative positions. The [card trial](audits/card-trial.md) checked both nested directions in Figma. Prototype start state defaults to origin.

Active exploration is a separate opt-in operation. Its proposed algorithm follows.

1. Snapshot offsets, focus, viewport dimensions, and sticky anchors. Build a tree of scroll hosts and reject inaccessible frames. Ask for a time, distance, or item boundary for unbounded lists.
2. Walk outer windows with overlap. Within each mounted section, sample inner windows independently on both axes. Wait for two stable animation frames and bounded image decoding. Honor cancellation at each wait.
3. Normalize to content coordinates. Match stable row keys when safe, otherwise compare position, structure, and text fingerprints. DOM identity alone fails for recycled rows. Retain fixed and sticky elements once. Record collisions and uncovered intervals.
4. Stop on stable end, repeated windows, no progress, or user boundary. Never click load-more controls. Restore offsets inside out in a finally block, then verify against the snapshot. Report any drift. Scrolling can trigger site network requests and irreversible application state changes.

Measure CPU, peak memory, decoded pixels, and paste size before adding compression or streaming. Current extraction yields every 100 elements and the renderer every 80 nodes. Canvas encoding, parsing, validation, and clipboard copies still allocate synchronously.

## Planned subsystem pipelines (gated on fidelity validation)

1. **Multi-viewport responsive capture**: Standard presets (`1920`, `1440`, `1280`, `1024`, `768`, `390`, `320`, custom) defined in [viewports.ts](../shared/viewports.ts), paired with accessible `@media` breakpoint discovery from same-origin `document.styleSheets`. Each viewport renders independently (never scaled from desktop). Because `activeTab` cannot resize a tab's layout viewport without changing the browser window, automated multi-viewport orchestration belongs in an opt-in CDP (`chrome.debugger` `Emulation.setDeviceMetricsOverride`) build that restores metrics, DPR, and scroll offsets in a `finally` block; the shipping `activeTab` build supports manual viewport capture and breakpoint discovery without extra permissions.
2. **Interactive state & multi-theme capture**: Distinguish picker hover from page `:hover` by disabling/unmounting the overlay during state sampling. Reliable non-destructive state capture combines: (a) manual state snapshots triggered by the user, and (b) opt-in CDP `CSS.forcePseudoState` (`:hover`, `:focus`, `:focus-visible`, `:active`) and `Emulation.setEmulatedMedia` (`prefers-color-scheme: light | dark`). Never auto-submit forms or click unknown action controls. Map verified differences into Figma `ComponentSetNode` variants (`State`, `Theme`) only when variants actually exist.
3. **Design system & component extraction**: Extract explicit CSS custom properties (`getComputedStyle` + accessible stylesheet rules) separately from inferred literal clusters (colors, typography, spacing, radii, shadows). Never merge distinct values silently. Map explicit tokens to `figma.variables` collections/modes when the user's Figma plan permits, falling back cleanly to Paint/Text/Effect styles. Group repeated UI primitives only after structural AST + style + editable-slot equivalence checks pass, with an opt-out toggle.
4. **Multi-page batch, re-import sync, & prototype reconstruction**: Multi-tab batches require explicit user selection of open permitted tabs (no unprompted crawling) and share asset/token registries via content hashes. Re-import synchronization attaches stable source hints via `setPluginData` (hash + DOM path/test-id), diffs new vs previous captures, preserves manually edited Figma nodes (`getPluginData` dirty checks), and offers side-by-side versioned frames. Prototype reconstruction maps deterministic links, `<dialog>`/popover triggers, tabs, and scroll viewports (`overflowDirection`) while explicitly reporting JS-driven transitions that cannot be inferred.

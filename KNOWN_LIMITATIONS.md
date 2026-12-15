# Feasibility and limits

Use this matrix to decide which sites to trial and which results need inspection. The rating is about technical feasibility with a local converter. The right column describes this build. The [card trial](docs/audits/card-trial.md) verifies one native editor workflow. Other sites and editing patterns still need coverage. See [the evidence and trade-offs](docs/decisions.md).

Statuses describe the shipped implementation. Verification can come from controlled browser tests or a native editor trial as identified in the evidence. Partial and experimental features still have open acceptance gaps.

| Capability | Rating | Trial behavior and boundary |
| --- | --- | --- |
| Local, unlimited imports without a service | Implemented and verified | No usage meter. Machine memory, clipboard capacity, and Figma limits still apply |
| Direct arbitrary native clipboard writer using public local APIs | Unsupported | Use the focused companion plugin. A normal canvas paste may insert the serialized text |
| Secure transfer to the plugin | Partial | Optional authenticated loopback bridge (`127.0.0.1` + session token) automates URL import with matching active tabs; default zero-daemon mode uses user-mediated clipboard copy/paste |
| Single component, section, or element | Implemented and verified | Pick a visible subtree. Parent and child controls, breadcrumbs, multi-select, dimensions, and Esc available |
| Multi-select, viewport crop, full page | Partial | Full page, multi-selection, and viewport crop supported; selecting very large nodes adheres to configurable node/scroll budgets |
| Current modal, menu, hover, tooltip | Partial | Mounted state only. Picker focus, hover, and site event handlers can change it. Portals can sit outside the subtree |
| Restricted pages and denied cross-origin documents | Unsupported | Respect Chrome restrictions. No access escalation |
| Same-origin frames and open shadow trees | Implemented and verified | Open `shadowRoot` slots and readable same-origin `iframe.contentDocument` subtrees traverse automatically |
| Closed shadow trees and inaccessible frames | Partial | Treat as opaque with explicit `inaccessibleFrames` truncation warning. No cross-origin escalation |
| Computed CSS, box geometry, color, opacity | Implemented and verified | CSS pixels and normalized sRGB. Wide gamut conversion can clip colors |
| Zoom, fractional pixels, DPR | Partial | No physical pixel scaling. Validate at DPR 1 first. CSS transforms and zoom can mix coordinate spaces |
| Web, Tablet and Mobile on active browser tabs | Partial | Presets appear on eligible public and private tabs alike. When native window bounds prevent the requested size, use the browser Device Toolbar and capture Current viewport. Opt-in independent frame loads require same-origin frame access and can initialize fresh page state. |
| Editable text, family, weight, tracking, line height | Partial | Compatible inline formatting contexts produce one editable text layer with native style and hyperlink ranges. Browser range geometry guides widths and reports final reflow differences. |
| Mixed styles, baselines, RTL, vertical text, hyphenation | Partial | Mixed styles, explicit breaks and ordinary whitespace are supported. Replaced content uses measured fragments. Baseline shifts, vertical writing, generated list markers and some CSS shaping still differ. |
| Unavailable web fonts | Partial | The plugin tries the CSS family and declared local face names before Inter. It reports resolved aliases and substitutions. A missing final fallback aborts the import and rolls back its layers. |
| Readable loaded images | Implemented and verified | Native image fills via PNG (same-origin, blob, data URL, canvas, cached CSS backgrounds, and relative `file://` images when Chrome file access is enabled). Loses animation and source metadata. Image indices deduplicated |
| Cross-origin and protected media | Partial | Browser [canvas origin rules](https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image) apply. Keep empty bounds and a warning. An explicit retry can recover eligible public images with CORS. No credentialed re-fetch |
| Object fit, cropping, background layers | Partial | Centered cover and contain for single `url(...)` backgrounds (loaded images, data/blob URLs, cached same-origin, and `file://` with file access). No offset crop, multiple layers, gradients, or repeat support |
| SVG vectors | Partial | Inline SVG host only. Plan sanitized, self-contained paths through [createNodeFromSvg](https://developers.figma.com/docs/plugins/api/figma/). SVG inside an image is pixels |
| Canvas, video, WebGL | Partial | Readable `<canvas>` elements are captured as local PNG image layers; `<video>` and WebGL/tainted canvases remain host placeholders |
| Uniform borders, pixel radii, native shadows | Implemented and verified | Inside stroke and individual corners. CSS and Figma blur kernels can differ |
| Independent borders, dashed edges, elliptical corners | Partial | Per-side border weights (`strokeTopWeight`..`strokeLeftWeight`) and dashed/dotted patterns supported when border color is uniform; mismatched per-edge colors warn and approximate |
| Linear and radial gradients, blur | Partial | Single CSS `linear-gradient(...)` maps to native `GRADIENT_LINEAR`; radial/conic/multi-layer gradients warn and omit |
| Masks, complex filters, 3D transforms and blends | Partial | Measured axis-aligned boxes. Some effects omitted silently. No region screenshots yet |
| Pseudo-elements and CSS custom properties | Partial | Warn on generated content. Resolved values only. Explicit variable provenance deferred |
| Padding, margins, gaps, alignment | Partial | Fold inside border into padding. Infer actual spacing from positions. No margin semantics or negative gap conversion |
| Simple Flexbox and inferred Auto Layout | Implemented and verified | Smart row or column when predicted geometry passes. Width and height hints drive Hug, Fill, or Fixed sizing. Unknown flow stays measured |
| Wrap, intrinsic hug, min/max, proportional grow | Partial | Geometry-compatible horizontal wrapping uses native Wrap and both gaps. Reverse captures can retain visual order when native row packing matches. Figma adds subsequent rows downward. Vertical wrapping and incompatible packing stay measured. |
| Grid, table tracks and spans | Partial | Disjoint full-cell placements map to native Grid with fixed pixel tracks, gaps, and spans when the capture establishes those edges. Intrinsic and fractional track behavior, padded grids, and table semantics still need coverage. |
| Relative, absolute, sticky, fixed, z-order | Partial | Current boxes in DOM order. Floating children excluded from stack fitting. No stacking-context reconstruction or sticky replay |
| Clipping, nested and two-axis scrolling | Partial | Preserve offsets as metadata and mounted content relative to origin. Prototype overflow and separate viewport and content frames verified on the nested card. Both axes clipped together. No RTL offset normalization or exact scroll start |
| Lazy and dynamically mounted content | Partial | Capture loaded DOM only. No forced loading. Layout can change during a long traversal |
| Virtualized rows and infinite feeds | Partial | Only mounted windows. Bounded exploration proposed in [architecture](docs/architecture.md). Never guarantee completeness for unavailable rows |
| Responsive viewports | Partial | The picker captures up to 12 selected viewports in one job by resizing the real window (`chrome.windows.update`) and restores window bounds, state, zoom and scroll offsets in `finally`. When a window cannot reach a requested size (browser zoom, small display, missing Device Metrics override), the capture can use an isolated same-origin live frame if independent reloads are enabled and says so in its warnings; that frame reloads the page, so unsaved state can differ. A viewport that cannot be captured is reported by name, never replaced by the viewport size |
| Semantic layer names and wrapper reduction | Partial | ARIA label, role, tag, or text. Collapse simple labels. Other wrappers may remain |
| Repeated patterns and editable components | Partial | Future structural matching and explicit merge review. No automatic instances |
| Variables, text styles, spacing and effects | Partial | Separate future opt-in analysis. Matching literal values cannot prove shared intent |
| Pixel, text, and geometry validation | Partial | Reference PNG, local box diagnostics, native export request, and diff CLI. The aligned CLI result is 3.64% changed pixels on one card, of which 0.292% is flat colour and the rest sits beside glyph edges; the dashboard measured 2.01% with 0.004% flat colour. A page-level pixel score therefore cannot separate layout error from two renderers disagreeing about text antialiasing. That investigation explains the gap; it is not evidence that the remaining differences are harmless |
| Progress, cancellation, recovery | Implemented and verified | Capture, asset decoding, font loading, node building, design system generation, and component extraction all honor request-scoped cancellation and `ImportTransaction` rollback; `jobState` distinguishes `completed`, `partial`, `cancelled`, and `failed` |
| Large sites & WebGL limits | Partial | Validated PNG IHDR VRAM estimator (no 0-VRAM bypass `>16384`), depth/SVG/asset risk confirmation, `<canvas>` resampling `>4096 px` for raster imports, and geometry clamping mitigate import-side memory pressure; OS/GPU Figma Desktop WebGL context loss requires verification in Figma Desktop |
| Large responsive bundles | Partial | A three-viewport bundle of a dense page is several megabytes. The clipboard path is used up to a configurable 24 MiB by default; above that the picker reports the size and offers **Save bundle**, which the plugin opens with **Open bundle file**. Truncation is never silent: per-capture `status`, `truncation`, and warnings carry through to the import report |
| Guaranteed secrecy of arbitrary visible content | Unsupported | Form values excluded by selector. Visible labels, images, ordinary DOM text, offscreen nodes, and page-rendered secrets can enter the clipboard |

## Failure reporting

Use a blank draft. A successful browser copy only confirms clipboard access. The plugin reports its own result. Compare the imported layers with the source before you reuse them. A zero box error does not measure font metrics, missing paint, or pixels. The asset count uses encoded assets as the denominator. Check the warnings for omitted images separately.

## Advanced capability classification

| Capability | Feasibility | Complexity | Dependencies | Product value | Current status & boundary |
| --- | --- | --- | --- | --- | --- |
| Advanced hover HUD, breadcrumbs, multi-select | Full | Medium | `activeTab`, `scripting`, closed shadow DOM | High | Shipping in `picker.ts` (hover/selected/parent/scroll/multi overlays, role/padding/margin/gap readout, breadcrumbs, Full Page shortcut) |
| Inline SVG vector import | Full | Medium | SVG sanitizer, `figma.createNodeFromSvg` | High | Shipping for self-contained `<svg>`; omits `<foreignObject>`/scripts/external refs with warning |
| CSS breakpoint discovery & presets | Full | Low | Accessible `document.styleSheets` (CORS-respecting) | Medium | Shipping in `shared/viewports.ts` + inspector HUD; cross-origin sheets without CORS cannot be read |
| CDP device emulation | Planned | High | Opt-in `chrome.debugger` (CDP) or user window resize; `activeTab` alone cannot emulate layout viewports | High | Window resizing and authorized live frames are implemented. Device emulation is planned. |
| Interactive component state capture | Limited | High | Manual snapshots (`activeTab`) or opt-in CDP `CSS.forcePseudoState`; safe JS interaction rules | High | Planned. Never auto-submit forms or trigger destructive actions; never invent missing states |
| Multi-theme capture & variable modes | Limited | High | Safe theme toggle or CDP `Emulation.setEmulatedMedia`; Figma Variable modes (plan-gated) | High | Planned. Restore original theme after capture; fallback to styles when Variable modes are unavailable |
| Design system token extraction | Limited | High | Accessible CSS rules, computed styles, `figma.variables` + styles API | High | Planned. Preserve source CSS names; distinguish explicit vs inferred tokens; never silently merge distinct values |
| Automatic component & variant extraction | Limited | High | Stable layout inference, structural AST + style matching, `ComponentSetNode` | High | Planned (gated behind layout fidelity). Must include opt-out toggle |
| Multi-page & batch tab capture | Limited | Medium | Explicit user selection of open permitted tabs; shared asset/token cache | Medium | Planned. No unprompted crawling of private/authenticated apps |
| Re-import & diff synchronization | Experimental | High | `setPluginData` source IDs, structural diff engine, dirty-edit guard | Medium | Research. Never overwrite manual Figma edits; support side-by-side versioned import |
| Prototype interaction reconstruction | Limited | Medium | Native Figma reactions, overlays, `overflowDirection` | Medium | Partial (scroll overflow shipping). Arbitrary JS behavior cannot be reproduced in Figma |
| Quality & diagnostics report | Full | Low | Schema counters, font/asset/layout/diff telemetry | High | Shipping expanded summary + collapsible diagnostics & session history in plugin UI |

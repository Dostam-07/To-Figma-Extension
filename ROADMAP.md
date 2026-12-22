# Roadmap

This is the authoritative roadmap. The README carries a summary; this file carries the state and
the acceptance condition for each item.

**How to read it**

- **Implemented and verified** — ships, and a recorded check passes (automated suite, packaging
  parity, or a Figma Desktop trial noted with its version).
- **Implemented, verification pending** — ships and is exercised by tests, but the acceptance pass
  (usually a real Figma Desktop editing session) is still open.
- **In progress** — actively being changed; not safe to rely on.
- **Planned** — designed or scoped, not built.

A checked box means the acceptance condition in that line has passed. Everything else stays
unchecked, including features that already work, because "it builds" is not the gate. No dates and
no percentages: the project moves when the checks move.

Two distinctions this file keeps, because the README has to stay accurate against them:

- **Inferred Auto Layout** is built from measured row and column geometry. It ships and is covered
  by tests, and its desktop acceptance pass is still open.
- **Semantic document-flow Auto Layout** — deriving layout rules from CSS flow instead of measuring
  positions — is not built. It is listed as planned and must not be described as delivered.

Likewise CSS Grid supports disjoint pixel tracks and spans today; intrinsic and fractional tracks do
not exist yet.

Current version: **0.3.20**. Evidence lives in [the progress log](docs/progress.md),
[the competitive audit](docs/audits/competitive-audit.md), [the round 3 audit](docs/audits/round3-audit.md)
and [the capability matrix](KNOWN_LIMITATIONS.md).

## Capture depth and interactivity

| Item | State | Acceptance condition |
| --- | --- | --- |
| [x] Quick Copy vs Copy to Figma depth separation | Implemented and verified | Quick Copy captures only the rendered visual state and never traverses scrollables or extra states; Copy to Figma performs deep structural capture inside the selected scope without silently changing scope or route. Covered by `tests/deep-capture.test.mjs`, `tests/copy-cta.test.mjs` and live Shikshagraha comparison (Quick 8 text / 9 skipped vs Deep 2 observed variants, 12 text in expanded state, 2 transitions) |
| [x] Bounded deep scroll traversal | Implemented and verified | Vertical, horizontal and nested scroll containers, lazy content, snap type, sticky/fixed positioning and item identities are captured with budget limits, original scroll restore and honest `captureCompleteness` / truncation reporting; disabled axes clip and warn. `tests/deep-capture.test.mjs` passes |
| [x] User-controlled interaction recording | Implemented and verified | Record interactions / Stop & keep / Discard bar, review list with per-state Remove, at most 12 deduplicated states, click/hover/focus states, blocked sensitive inputs, form submissions, navigation links and payment/delete labels; no auto-clicking. `tests/interaction-recording.test.mjs` and live Shikshagraha Media dropdown (`Expanded · Media`, 2 transitions) pass |
| [x] Observed prototype reactions and component states | Implemented and verified | Native `setReactionsAsync` reactions use observed triggers with validated destinations; single-component observed state sets become a native component set via `combineAsVariants` (`State=…`) with `CHANGE_TO` reactions and a Present preview instance. Contract tests pass and the real Shikshagraha bundle imported in Figma Desktop 126.13.5 with component set + preview, 2 observed reactions created, 57 layers · 20 text · 19 Auto Layout, status Imported with structural defects (2 overflowing text boxes) |
| Native scroll containers and fixed children | Implemented, verification pending | Frames use `overflowDirection`, fixed/sticky children use `numberOfFixedChildren`, observed snapshots freeze scroll; verified by plugin API contract tests (`tests/deep-capture.test.mjs`, `tests/viewports.test.mjs`). Manual Present-mode scrolling, snapping and fixed-header playback in Figma Desktop remain open |
| Carousel and expandable reconstruction | Implemented, verification pending | Deep capture records carousel/expandable structure and clipped overflow; observed carousel arrow and dropdown states are recordable. Live Shikshagraha dropdown verified; a complete carousel reconstruction and manual Present playback remain open |
| Backward-compatible schema and plugin UI state inspection | Implemented and verified | Capture schema v1 extensions are optional; observed transitions may target variant 0; plugin Clipboard tab shows capture depth, interaction states, viewport selection and reconstruction options (preserve scroll / generate prototype). Covered by `tests/schema-capture.test.mjs`, `tests/plugin-deep-ui.test.mjs`, `tests/plugin-clipboard-ui.test.mjs` |

## Foundation

| Item | State | Acceptance condition |
| --- | --- | --- |
| Browser extension (Chrome, Edge, MV3) | Implemented, verification pending | Installed build captures a real public site in both browsers with the distributed manifest |
| [x] Figma plugin (development import) | Implemented and verified | 0.3.11 desktop trial imported the distributed manifest on the real IANA bundle: 96 layers, 38 text layers, 33 Auto Layout frames, imported with visual warnings |
| [x] Clipboard transfer | Implemented and verified | Automated browser tests copy a checksummed envelope and the plugin parses it |
| Optional loopback bridge | Implemented, verification pending | Authenticated bridge captured a real tab end to end in the current build; dock pill stays hidden on non-localhost URLs |
| Quick Copy (direct canvas paste, Beta) | Partial | 0.3.17 image recompression for Figma's clipboard limit (live payload 8.48 MB → 1.575 MB, Figma Desktop paste renders the partner map), wait-for-reveal, CSS-background and surface-mask/scroll fixes removed the faded sections, white background band and missing map from live OpenLLM and Shikshagraha payloads (browser-verified; Figma Desktop re-verification of the 0.3.16 payloads is open, see [the 0.3.16 PRD](docs/prd/2026-12-19-capture-fidelity.md)). The recovery build preserves the HTML clipboard in the extension confirmation window. A fresh IANA full-page paste created native Auto Layout and editable text in Figma Desktop 126.13.5. An IANA logo component also pasted with image overflow beyond its frame. Wider site coverage remains open. The earlier 0.3.15 baseline fixed popup `text/html` MIME fallback, removes `execCommand` false positives, disables Quick Copy with a one-line reason for multiple screen sizes while keeping the stored route preference, defaults fonts to **Use Arial** with exact PostScript face names (implicit-original and `inter` preferences migrate) so text pastes visibly without the missing-font dialog, reconstructs document flow as native Auto Layout with every text inside a stack, collapses ScrollTrigger pin spacers, and embeds delayed cross-origin map frames as native image fills. Passes Kiwi round-trip, Auto Layout, delayed-map, multi-viewport routing, Shikshagraha browser checks and menu-driven text assertions (`tests/direct-paste.test.mjs`, `tests/quick-autolayout.test.mjs`, `tests/surface.test.mjs`, `tests/viewports.test.mjs`, `tests/stabilization.test.mjs`, `tests/copy-cta.test.mjs`, `tests/capture-menu.test.mjs`); 0.3.15 component paste re-verified in Figma Desktop 126.13.5 (`1152 × 555.22 Hug`, 6 native texts); full-page Quick Copy payload pasted as `body` `1440 × 10340.875` VERTICAL Auto Layout with copy-back 478 nodes / 117 TEXT / 117 glyphs and native map fill; after the non-stack child offset fix, fresh live payload is 5,849,225 chars / 118 TEXT all in stacks / 276 frames (253 stacked) with `03` positioned inside its 40 px card padding, covered by `tests/quick-autolayout.test.mjs`. Rotated/layered carousel slides remain measured. Multi-size Quick Copy is disabled by design |
| [ ] Copy panel and route × scope CTA | Implemented, verification pending | Independent live frames are enabled by default (previous build) so multi-size capture works on displays smaller than 1440 × 900; partial/truncated viewports count as captured-with-warnings in the summary.  `tests/copy-cta.test.mjs` covers route × scope × size count × state labels and Full-page estimates; `tests/discoverability.test.mjs` and `tests/stabilization.test.mjs` drive the real dock panel, scope reset and disabled reasons. Live 0.3.15 Chromium run on shikshagraha.org verified Component, Full page estimate, multi-size disabled reason and Copy to Figma; fresh per-state screenshots are in `docs/media/` (`copy-panel-*.png`). Acceptance: live Figma Desktop check |
| [x] Capture fidelity, responsive QA and import follow-ups | Implemented and verified | 0.3.20: visible-viewport cropping, centered full-page/scrollbar geometry, gradient and conic fills, text reflow, placeholder and pseudo-element capture, responsive recovery/retries and plugin design-system fixes; responsive audit reports 161/161 tests, package pass and four-size browser smoke; detailed evidence in `docs/audits/full-qa-2026-12-22.md`, `docs/audits/responsive-qa-2026-12-22.md` and `docs/testing.md` |
| [x] Product QA pass: root safety, JPEG assets, monochrome surfaces, traversal clamp | Implemented and verified | 0.3.19: zero-height document roots capture (YouTube); Trusted Types Quick Copy SVG fallback; JPEG encoding for JPEG photos/video frames with PNG/JPEG schema; `allowFlat` compositor surfaces for monochrome icons/videos (Wikipedia complete); frames clamped to traversal cap so tall pages do not paste empty tails (GitHub root 16,000 px); live Chromium runs on wikipedia.org, github.com, youtube.com, openllm.sh, shikshagraha.org, iana.org; `tests/partial-status.test.mjs` |
| [x] Partial capture and import-warning status honesty | Implemented and verified | 0.3.18: decorative transform marquees no longer stall scroll settling; lazy same-origin images are fetched; re-snapshotted reveal sections reuse their first map surface; live shikshagraha.org multi-size capture is `complete` in both variants with map in both; plugin `layoutStatus` is `validated` when only capture approximation notes/font substitutions exist (live bundles: 0 visual warnings, 0 overlaps, 0 overflow, 0.00 px max error) while missing content or layout drift still shows visual warnings; `tests/partial-status.test.mjs` and `tests/import-status.test.mjs` |
| [x] Capture fidelity and integrity reporting | Implemented and verified | Settle waits for fonts, finite animations, scroll reveals and busy/skeleton/loading states with a cap warning; text skip counters by reason (clipped off-screen text is separate from node-limit omission), hidden-text retry, grouped warning details and family-aware font style candidates pass `tests/capture-fidelity.test.mjs`, `tests/fonts.test.mjs`, `tests/plugin-clipboard-ui.test.mjs`. Live 0.3.15 Chromium full page on shikshagraha.org reported 118 captured text layers of 187 DOM text nodes in the captured state with 24 visibility-hidden, 11 display-none and 39 clipped/off-screen texts; warnings panel and fresh media verified. 0.3.15 component Desktop import verified 6 text layers, 0 overlaps and 0 overflow; the live 3-viewport Desktop import reported 589 text layers and real structural findings (10 overlaps, 66 overflow). Full-page Quick Copy Desktop paste verified: 117 TEXT nodes, 117/117 stacked text parents, 117/117 derived glyphs, 0 empty fills, plus embedded map image fill and collapsed 800 px scroll-pin gap |
| [ ] Discoverability and accessibility | Implemented, verification pending | Text labels, clickable Figma-logo Capture menu (Capture page / Capture component and Desktop/Tablet/Mobile/current viewport), dedicated drag grip, first-run coach marks (persistent dismissal, reopen via How it works), always-visible status line, focus tooltips, narrow-width label collapse, and inert single-key shortcuts inside inputs/editable regions pass `tests/discoverability.test.mjs`, `tests/capture-menu.test.mjs` and the 26-step dry run; live 0.3.15 Chromium media (`first-run-coach.png`, `browser-dock-dark.png`, `capture-menu.png`, copy-panel states) show the refreshed dock. Acceptance: manual screen-reader/keyboard pass |
| [x] Browser design toolkit dock | Implemented and verified | 0.3.14 measured 586.9 × 52; 0.3.15 live Chromium run measured 899.5 × 52 and the full dry run covered dark/light themes, selection, inspector, measure, colours, assets, responsive, copy panel, history/preview, grid/animations/code and settings with no page errors. Fixed in 0.3.15: inline SVG asset previews, expanded Screen Sizes label/input clipping, dragged-dock popover anchoring and wrapped toasts (`tests/toolkit-dock.test.mjs`); advanced panels remain covered by the automated Chromium suite |
| [x] Responsive capture (up to 12 viewports) | Implemented and verified | [Responsive retest](docs/audits/responsive-qa-2026-12-22.md) covers four real sizes, centered offsets, Tablet + Custom imports in Desktop and a blocked-frame recovery regression. 0.3.14 captured Desktop / Web, Tablet portrait and Mobile on shikshagraha.org with reload page in a separate frame, restored window/scroll state and imported all three as native frames; cancelled and partial jobs are covered by regression tests. When window limits block a requested size with independent reloads off, the failure names the remedy and offers one-click **Reload page in separate frames & retry** (`tests/viewports.test.mjs`). Live Copy to Figma Full page Desktop+Mobile retry on shikshagraha.org captured both reloaded sizes in 40.8 s (19,883,854-char bundle, 94 assets, map surfaces in both variants); independent frames stage briefly for surface capture with an honest warning |
| [x] Reproducible packaging | Implemented and verified | Consecutive package runs produce identical SHA-256 and every archive entry matches the built files |
| [x] CI stability | Implemented and verified | Consecutive runs on `main` green, including the Figma bundle gate and the docs gate |
| Windows developer path | Implemented, verification pending | `npm run check`, `build` and the Figma bundle gate pass on a Windows runner |
| Local-first architecture (no cloud services) | Implemented and verified | All features work without internet, no external API keys or accounts required |

## Native conversion quality

| Item | State | Acceptance condition |
| --- | --- | --- |
| Element, full-page and visible-region capture | Implemented, verification pending | Region capture verified against a real page at a non-zero scroll offset |
| [x] Editable text ownership | Implemented and verified | IANA 0.3.11 desktop import reported 0 unexpected overlaps and 0 overflowing text; 0.3.14 Quick Copy edit trial changed the heading text and reflowed a single owned text layer |
| [x] Text overlap elimination | Implemented and verified | 0.3.11 desktop import reported 46 source text segments, 0 unexpected overlaps and 0 overflowing text boxes on the IANA page |
| Accurate text wrapping | Implemented, verification pending | Native wrap matches the browser's line count within tolerance at three widths |
| Font mapping and substitution reporting | Implemented, verification pending | `shared/fonts.ts` resolves weight/italic candidates per family (`Semi Bold` vs `SemiBold`, italic variants), Quick Copy maps generic families to real fallbacks, the toast lists fonts Figma may ask to replace, and the plugin tries ordered candidates before reporting substitutions. Covered by `tests/fonts.test.mjs` and `tests/capture-fidelity.test.mjs`; 0.3.15 component paste/import in Figma Desktop 126.13.5 preserved `Comfortaa · SemiBold` text without a blocking missing-font modal; broader site acceptance pending |
| Semantic document-flow Auto Layout (CSS flow, not measurement) | Planned | A layout rule derived from CSS flow reproduces reflow the measured geometry cannot predict |
| Inferred Auto Layout from measured flex geometry, with CSS margins | Implemented and verified | Normal flow reconstructs as nested native Auto Layout from measured geometry and recorded margins; 0.3.14 desktop edit trial verified text reflow and parent Hug growth. 0.3.15 full-page rebuild turns block containers with flex/grid children into stacks, allows single-child stacks, snaps tiny transform overlaps, detaches negative-margin pull-ups as absolute children, wraps leftover text in tight Auto Layout frames and collapses GSAP pin spacers; live Figma Desktop copy-back confirmed 253/279 stacked frames, root `body` `1440 × 10340.875` VERTICAL Hug, 117/117 texts under stacked parents and 117/117 with glyphs. Insert-node reflow across arbitrary layouts and semantic CSS flow remain pending |
| [x] Hug / Fill / Fixed sizing | Implemented and verified | 0.3.14 Figma Desktop edit trial: longer heading wrapped to two lines and grew the Auto Layout parent `Card content` from 186 px to 238 px Hug; undo restored 186 px and redo returned 238 px |
| Flex wrapping and gaps | Implemented, verification pending | Native wrap used only where packing matches; otherwise stays measured and says why |
| CSS Grid pixel tracks and spans (subset) | Implemented and verified | Disjoint cell placements map to native Grid with fixed pixel tracks and spans in the recorded acceptance imports; full-site Grid coverage still needs broader trials |
| Intrinsic and fractional Grid tracks | Planned | `fr` units, auto tracks and padded grids reproduce the browser's track sizing |
| Maps, canvas and WebGL surfaces | Implemented, verification pending | Readable canvases stay image fills; blank or tainted canvases, unreadable tile grids and map iframes capture a scoped compositor PNG with diagnostics, keeping DOM, SVG and layout native. Delayed cross-origin map iframes get a bounded reveal/settle window and multi-size independent frames stage briefly for compositor surface capture with an honest warning (live Shikshagraha `dashboard.shikshagraha.org/world-map` captured as a `Map surface` `1280 × 700` native IMAGE fill with highlighted India, pins and legend visible in Figma Desktop 126.13.5, and live Desktop+Mobile retry bundle carries `Map surface` assets 1280×699 / 350×399; `tests/surface.test.mjs` covers both a delayed cross-origin frame and a forced independent-frame capture). Verified in Figma Desktop on the 0.3.13 candidate for Leaflet, MapLibre, Google Maps, ArcGIS, Bing and an embedded OSM iframe; published-release verification pending |
| Map hover states and prototype reactions | Implemented, verification pending | Inline SVG map tooltip/popup hover states are recorded as real re-captured variants (up to four) and the plugin writes ON_CLICK prototype navigation reactions between state frames. Candidate desktop import verified 4 reactions created on the Shikshagraha dashboard; prototype playback, manual vector editing and non-map states remain open |
| Nested scroll capture | Implemented, verification pending | Nested scrollable content keeps its offsets and mounted rows through import |
| Geometry validation and repair | Implemented, verification pending | Box error reported per import; repair never rasterises a subtree to pass a threshold |
| [x] Pixel-diff attribution | Implemented and verified | Diff CLI separates flat-colour error from glyph-edge disagreement |

## Competitive parity

| Item | State | Acceptance condition |
| --- | --- | --- |
| Advanced typography (variable fonts, shaping, vertical writing) | Planned | Native text matches measured metrics for the tested scripts |
| Theme and locale capture | Planned | Captures in light/dark and a non-default locale with the state restored after capture |
| Batch import across tabs | Planned | Explicitly selected tabs import in one reviewed queue |
| HTML, MHTML and archive import | Planned | Local file import in an isolated rendering context with asset resolution |
| High-resolution asset extraction | Planned | Source-density assets import at full resolution with readable provenance |
| Matched benchmark against html.to.design | Planned | Same page, same viewports, same export settings, published with method |

## Design system intelligence

| Item | State | Acceptance condition |
| --- | --- | --- |
| Paint and text style extraction | Implemented, verification pending | 0.3.14 Shikshagraha desktop import created 82 styles alongside 70 variables; 0.3.15 Design System Only desktop trials kept the Type, Inferred/Token and Effect styles while leaving zero page layers (tokens-only) or component masters only (components on); one-to-one measured-value matching remains open |
| CSS custom property and variable creation | Implemented, verification pending | 0.3.14 desktop import created the `To Figma · Tokens` collection with 70 variables; rebind-on-change and alias reuse are still open |
| [x] Design System Only mode | Implemented and verified | Temporary layout scaffolding is removed after extraction. Figma Desktop 126.13.5 on 0.3.15: with Reusable components off the new page was completely empty (zero Layers, styles persisted); with Reusable components on the page held **68 component masters** and no screen layout frames (`Imported with structural defects` warnings were structural to the source capture; variables were unavailable in the plan and fell back to Styles). Zero-layer assertions are in `tests/plugin-clipboard-ui.test.mjs` |
| Semantic token provenance | In progress | Every token carries its CSS origin or is marked inferred |
| Variable aliases and existing style reuse | Planned | Re-import maps to existing styles instead of duplicating |
| [x] Component extraction and variants | Implemented and verified | Fixed 0.3.15 `in get_y: node id "15:2642"` crash by skipping stale child handles during `extractComponentsAcrossRoots`, updating every `onReplace` mapping and guarding post-extraction audit/reflow (`tests/plugin-clipboard-ui.test.mjs` stale-removal regression); fresh Figma Desktop 126.13.5 import of the live 3-viewport Shikshagraha bundle with Extract components on completed as **Imported with structural defects** with **73 components**, 2,069 layers, 537 text and 768 Auto Layout. Structural matching, merge review and automatic instances remain future work |
| Shared foundations across pages | Planned | Two pages of one product reuse one token set |
| [x] Image Reference raster import | Implemented and verified | PNG, JPEG and GIF uploads import as one native frame with an image fill; files over 4096 px are resampled and report a raster-only warning. Covered by the plugin image-tab browser test |
| Map import-mode selector and live map preview | Planned | User can choose Editable / Interactive / Visual mode for map surfaces and preview the chosen mode before import; current build imports maps by automatic provider rules |
| Pseudo-elements and generated content | Planned | `::before` and `::after` with real generated content reconstruct as native nodes instead of being omitted with a warning |
| Image Reference reconstruction pipeline | Implemented, quality issues documented | 0.3.14 Figma Desktop trial on a 1440 × 1088 Shikshagraha section reconstructed 71 layers, 40 text, 2 Auto Layout, 9/9 assets, 288 px max local box error, 26 overlaps / 21 overflow. Offline geometric text blocks only (OCR reserved); full-viewport screenshot produced 0 regions. Variables fell back to Styles under the plan limit. Quality below production threshold: overlaps, overflow, and lack of true text recognition require improvement. |

## Advanced workflows

| Item | State | Acceptance condition |
| --- | --- | --- |
| Interactive state capture (hover, focus, open menu) | Planned | States are recorded by explicit user action, never simulated. The map-only hover tooltip/popup slice is tracked under Native conversion quality and verified on the Shikshagraha dashboard; general component states remain planned |
| Native prototype connections | Planned | Documented interactions become supported Figma reactions. Map state navigation reactions are tracked under Native conversion quality; general prototype wiring remains planned |
| Non-destructive re-import | Planned | Re-import reconciles with manual edits and never overwrites them |
| Design synchronisation | Planned | A source change is reviewable as a diff before it is applied |
| Local developer API | Planned | Authenticated, loopback-only, documented and opt-in |
| Optional MCP integration | Planned | Built on the local API after the bridge reliability gates pass |

## How an item gets checked

1. The behaviour exists in the shipping build and is covered by the regression suite.
2. The acceptance condition in the table above is executed with real data: a real site, a real
   localhost application, or a real Figma Desktop file.
3. The result is recorded in [the progress log](docs/progress.md) with the version, the page, the
   viewport and the measured numbers.
4. Only then does the box change in this file.

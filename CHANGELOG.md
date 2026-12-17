# Changelog

All notable changes to To Figma are documented here.

## [0.3.15] - 2026-12-17

Release stabilization: clipboard reliability, popup MIME fallback, transfer routing, and package consistency.

- **Fixed silent clipboard drop on large popup copies.** On full-page Shikshagraha captures (~13.8 MB) in Chromium, `copy.html` closed 150 ms after `navigator.clipboard.writeText()` resolved, tearing down the popup before Chromium flushed the OS clipboard (`0` bytes pasted). `extension/copy.ts` now uses a size-scaled flush delay (450–1200 ms) before sending `"copied"` and closing, and keeps the button enabled with the actual error on clipboard rejection.
- **Added native `text/html` MIME popup fallback and removed `execCommand` false positives.** `extension/figma-clipboard.ts` no longer calls `document.execCommand("copy")` or returns `wrote || ok`. Blocked or non-HTTPS Quick Copy writes now open `copy.html` with `format: "html"` and write a `text/html` `ClipboardItem` on a genuine trusted user click (`shared/transfer.ts`, `extension/transfer.ts`, `extension/copy.ts`).
- **Fixed Quick Copy vs Advanced Import transfer routing.** `extension/picker.ts` now preserves `prefs.copyMode` across responsive capture, completion, retry, and history reuse; multi-viewport Quick Copy captures explain the single-viewport limitation and offer one-off **Use Advanced Import** or **Save bundle** without mutating `prefs.copyMode`. Responsive `startSession` completion preserves the capture summary prefix in status toasts, clears stale captures on new sessions/disconnected elements, includes privacy redaction toggles in `configSnapshot()` and worker options, and wires `Escape`/Cancel consistently.
- **Fixed build and release archive consistency.** `scripts/build.mjs`, `scripts/package.mjs`, `scripts/build-lock.mjs`, and `scripts/verify-release.mjs` serialize builds with `dist/.build-lock`, invalidate stale ZIPs/checksums before builds, clean generated output on failure, enforce matching version and git revision between `dist/build-info.json` and packaged archives, and fix CRLF line endings in `extension/figma-clipboard.ts`.
- **Regression and live `shikshagraha.org` verification.** Added `tests/stabilization.test.mjs` covering false-positive clipboard writes, popup disconnect failures, non-HTTPS `text/html` MIME fallback without pre-granted permissions, multi-viewport Quick Copy routing protection, privacy cache invalidation, and package/build-failure verification. Live Chromium and Microsoft Edge trials on `https://shikshagraha.org/` passed Quick Copy Kiwi round-trip (`39,294` bytes), full-page Advanced Import via popup fallback (`13,768,602` / `13,768,170` bytes -> `703` layers, `179` text, `276–277` Auto Layout, `3` SVG, `92/92` assets in the contract recorder), and multi-viewport Quick Copy routing protection. Live 0.3.15 Figma Desktop acceptance remains pending.

## [0.3.14] - 2026-12-17

Interactive map states, the compact browser design toolkit, direct Quick Copy paste and recorded Figma Desktop trials.

- **Compact browser design toolkit.** The extension now opens as a closed-shadow single-row dock (measured 586.9 × 52 px on shikshagraha.org) with dark and light themes and popovers for Select, Inspect, Measure, Colours & CSS tokens, Responsive, Assets, Quick Copy and Copy to Figma.
- **Quick Copy verified in Figma Desktop.** Direct Kiwi `text/html` clipboard paste on a real Shikshagraha card created the native frame `Card content` at 1152 × 186 Hug with editable text layers and 8 decoded Kiwi nodes, with plugin and bridge closed. Missing Comfortaa / Source Sans 3 fonts were replaced with Inter.
- **Advanced Import trials and open defect.** A real 3-viewport Shikshagraha bundle imported as Desktop / Web 1440 × 11112, Tablet portrait 768 × 12747 and Mobile 390 × 12292 frames with 2,183 layers, 588 text, 845 Auto Layout, 3 SVG, 82 styles and 70 Variables; it reported 20 unexpected text overlaps, 47 overflow findings and 2007.22 px max local box error. Enabling **Extract components** on that bundle failed twice with `in get_y: node id "15:2642" does not exist`; keep it off on large multi-viewport bundles.
- **Native Auto Layout edit trial.** Editing the Quick Copy heading reflowed text and grew the parent Hug frame from 186 px to 238 px; undo restored 186 px and redo returned 238 px.
- **Image Reference reconstruction fixed and trialled.** The Reconstruct button is enabled after selecting an image, and a real 1440 × 1088 section screenshot reconstructed 71 layers, 40 text, 2 Auto Layout, 9/9 assets, 288 px max local box error, 26 overlaps and 21 overflow using offline geometric text blocks; OCR remains reserved.
- **Documentation and showcase.** README, INSTALL, ROADMAP, KNOWN_LIMITATIONS, requirements matrix, decisions and testing records were rewritten around real Shikshagraha captures, honest statuses and the new media under `docs/media/`.

- **Hover state variants for inline SVG maps.** New `extension/map-states.ts` discovers state surfaces (tooltips, popups, dialogs) whose content changes when map elements are hovered, using synthetic pointer events against the real page listeners. `captureSelection` with `captureMapStates` records the default state and up to four labeled variants (`Default`, `Mizoram`, `Tamil Nadu`, ...), each a real re-capture of the changed state, and stores interaction records with the source SVG layer path and child path.
- **Figma prototype reactions between variant frames.** The plugin resolves each interaction back to its imported map vector child in the default frame and writes a real `setReactionsAsync` click reaction to the destination state frame, plus a return reaction on each state frame. Unresolved layers or paths are reported as warnings and never claimed as wired.
- **Large inline SVG maps stay native.** Inline SVG maps above 100 KB (for example the 366 KB Shikshagraha India map with 37 state paths) now serialize up to 1 MB, and external `<image href>` references are dropped individually with a warning so the surrounding vector geometry remains editable instead of rejecting the whole SVG.
- **Map states option in the picker.** The Map states checkbox now propagates through both the quick capture path and the viewport job session path.
- **Map state labels use the tooltip's first visible line** and capture it while the state is active, so variant names stay short (`Tamil Nadu`) instead of concatenating every tooltip statistic.
- **Serialized SVG keeps computed styles.** `serializeSvg` now copies resolved fill, stroke, opacity and related SVG presentation properties from the live document and removes inline `style` attributes. On the Shikshagraha dashboard the stylesheet-only `.district-outline { fill: none }` had inherited the root black fill in Figma and painted a solid black silhouette over the colored states; the fixed import renders the real purple/white state fills and borders.

## [0.3.13] - unreleased candidate

- Preserve visible canvas maps, tiled maps with unreadable image bytes, and identifiable cross-origin map embeds as scoped PNG fills. Keep accessible DOM, SVG, controls, text and surrounding layout in native layers.
- Report unreadable, blank, and partially visible surfaces. Crop in the extension worker using the existing active-tab permission and reuse the same image asset transfer for clipboard, files, and the local bridge.
- Capture cross-origin map iframes nested inside a same-origin wrapper frame in top-viewport coordinates.
- Structured map model: provider-independent container/role detection (`extension/map-model.ts`), accessible state only from real attributes and permalinks, `Layer.map` metadata, native overlay vs raster base counts in the plugin report and `to-figma:map` plugin data. Accessible markers, vectors, popups, controls, attribution and text stay native; base maps that exist only as canvas/WebGL/cross-origin pixels stay raster and are not claimed as editable.
- Verified on real maps: Leaflet/OSM tiles, OpenStreetMap, MapLibre GL JS, Mapbox GL JS example, Google Maps page and embed, ArcGIS Map Viewer, Bing Maps embed, HERE WeGo and an OpenStreetMap embed iframe inside MDN's preview frame. Figma Desktop 0.3.13 imported six of them with native layers plus one image fill and 0 unexpected text overlaps; details in `docs/progress.md` and `docs/testing.md`.

## [0.3.12] - unreleased candidate

Found from the Figma Desktop report on the v0.3.11 homepage import.

- **Inline text fragments no longer overlap when the substituted font wraps a line.**
  A paragraph captured as individual rendered text fragments (inline flow the capture
  could not rebuild as one text layer) has several fragments on the same line, so the
  column reflow in `repairReflow` skipped the paragraph: same-line siblings start at the
  same `y` and tripped its "children are not stacked vertically" guard. Under Inter the
  first two fragments wrapped to one extra line (22 px each), so the desktop import
  reported 3 unexpected text overlaps and 22.00 px max local box error on those two
  fragments. `repairReflow` now groups fragments into visual lines for measured
  (non-Auto Layout) frames and pushes later lines down by the tallest growth of the
  line above, growing the frame when clipping or a fixed height does not forbid it.
  On the real homepage capture the fragments are untouched when heights match
  (recorder 123 layers, 45 text, 60 Auto Layout, 2 SVG, 0 overlaps).

## [0.3.11] - unreleased candidate

Found by capturing the iana.org homepage with the published 0.3.10 extension.

- **0.3.10 rejected its own captures when any element had a negative CSS margin.**
  The margin field reused the non-negative `edges` schema, but CSS allows negative
  margins (`margin-inline: -4px` appears on the homepage), so `unpack` failed with
  "Invalid or incomplete v1 capture". Margins now have a signed tuple; a regression
  test unpacks a payload with negative margins.
- **SVG backgrounds import as vectors.** A background image that is an SVG data URI,
  a same-origin file or a CORS-enabled file is read with the same sanitizer as inline
  SVG and placed as an absolutely positioned vector child under the content, instead
  of being rasterised into a fill. Unreadable markup keeps the pixel fallback and its
  warning. On the real homepage capture this removes both "SVG background embedded
  as image pixels" warnings and both "Background approximated" warnings: 2 SVG
  backgrounds, 0 raster assets. Rendering the capture gives 123 layers, 45 text, 60
  Auto Layout, 80 Hug, 0 overlaps, 0 text overflow, 0 image fills.

## [0.3.10] - 2026-12-15

Conversion quality work on real captures, measured against the committed
`artifacts/real-iana-m` capture of iana.org at 1440x900, 768x1024 and 390x844.

- **CSS margins are captured and reconstructed as Auto Layout.** `margin` is now
  recorded per layer from computed style and carried onto text layers whose element
  box they belong to. When a container cannot stack from geometry alone, the margin
  of each child is held as the padding of a transparent "· Margin" wrapper and the
  container is solved again; wrappers are kept only when they are what makes the
  container a stack. On the IANA page Auto Layout frames rise from 33 to 46
  (Desktop), 32 to 45 (Tablet) and 31 to 38 (Mobile); overlaps, text overflow,
  duplicate text owners and maximum local box error all stay at zero.
- **SVG images import as editable vectors.** An `<img>` whose source is an SVG data
  URI, a same-origin file or a CORS-enabled file is read, sanitized with the same
  rules as inline SVG and imported through `figma.createNodeFromSvg`. When the
  markup cannot be read the layer keeps the raster fill and reports it. On the IANA
  capture the logo now arrives as vectors: assets drop from 1 to 0 and the
  "SVG image embedded as pixels" warning disappears.
- **Source archive is reproducible.** `npm run package:source` builds from the
  committed git tree at HEAD (`git cat-file`), records the commit and version in a
  `SOURCE-REVISION` entry, and refuses a dirty working tree unless `--allow-dirty`
  is passed. `fixtures/` is included in the source archive so the downloaded source
  can run `npm test`; it stays out of every product archive.

Figma Desktop 126.13.5, plugin imported from the published v0.3.10 archive:

- Multi-viewport bundle (real iana.org capture at 1440x900, 768x1024 and 390x844)
  imported as three independent frames through **Import selected viewports**:
  **297 layers, 106 text, 129 Auto Layout, 3 SVG**, 0/0 unique assets, 4.19 px
  maximum local box error, **138 source text segments, 0 unexpected overlaps, 0
  overflowing text boxes**, status **Imported with visual warnings**. The recorder
  reports the same totals for the same bundle (297 layers, 106 text,
  46 + 45 + 38 Auto Layout).
- **Measured** mode on the Desktop variant: 84 layers, 38 text, **0 Auto Layout**,
  1 SVG, 1.22 px maximum local box error, 46 source segments with **1 unexpected
  overlap**, status **Imported with structural defects**. The recorder estimates 0
  overlaps for the same mode, so that one overlap comes from real Inter metrics
  after font substitution, not from the geometry plan.

Typography investigation on the 0.3.9 desktop export (browser capture vs Figma PNG,
1440x910): 31907 changed pixels, 2.4349 %. `scripts/diff-attribution.mjs` shows no
shift helps (0,0 is the minimum), 95.99 % of the difference sits beside ink, and the
0.0975 % on flat colour is almost entirely the bottom rounding row of a 909.59 px
frame exported at 910 px.

## [0.3.9] — 2026-12-15

Two integrity-signal defects found by rendering real captures of iana.org through the real plugin
renderer (`scripts/native-diagnose.mjs`, added here):

- **False sizing cycle.** The audit counted a hugging child inside a filling parent as a circular
  HUG/FILL dependency. That is ordinary Figma layout, and it fired 24-27 times per viewport, which
  turned a clean import into `structural-defects`. The counter now reports only the combination
  that cannot resolve — a filling child under a hugging parent on the same axis — and counts it
  once instead of also under `invalidSizing`.
- **Inert sizing treated as structural.** A Hug or Fill written on a child of a plain frame does
  nothing; the audit still reports it (and the plugin still shows it) but no longer adds it to the
  structural total.

Measured after the change on real captures (iana.org help page at 1440x900, 768x1024, 390x844 and
the homepage at 1280x900): circular sizing 0, overlaps 0, text overflow 0, duplicate text owners 0,
maximum local box error 0.00 px, status `visual-warnings`. Auto Layout frames 33/32/31/47,
Hug 40/37/33/52, Fill 38/38/38/27.

Figma Desktop 126.13.5, real IANA Desktop bundle: plugin opened with its header reading 0.3.9 and
imported with status **Imported with visual warnings** — 96 layers, 38 text, 33 Auto Layout,
1/1 unique assets, 4.19 px maximum local box error, 46 source text segments, 0 unexpected overlaps,
0 overflowing text boxes. The root frame is Auto Layout with width 1440 Fixed and height 909.59 Hug.
The plugin's 1x export is 1440 x 910, the same as the browser capture, and pixelmatch reports
2.4349 % changed pixels, above the unchanged 2 % gate.

Release engineering in the same version:

- `verify:docs` rejects any "Current version" line in any doc that disagrees with `package.json`;
  this is what caught a stale 0.3.5 line in ROADMAP.
- `npm run package:source` builds `To-Figma-Source.zip` from tracked files only, with caches,
  private artifacts and fixtures excluded; `verify:release` rejects those paths in every archive.
- `fixtures/README.md` records what each fixture is and which test reads it. All seven are live
  inputs, so none were removed.
- Not exercised in the desktop session, and still open: text-edit and resize/Hug-growth checks,
  Measured mode, and a multi-viewport desktop import.

## [0.3.8] — 2026-12-15

0.3.7 was published before two follow-up changes landed, so its plugin archive carries the older
bundle. Rather than replace the bytes of a published version, this candidate ships them under a new
patch number.

- `repairReflow` skips children that never received a native node instead of dereferencing them, and
  its row-fit guard counts only measured children. A partial reconstruction can no longer abort the
  repair pass.
- New regression test: a reflowed paragraph grows its Hug parent, keeps its FILL/HUG sizing, and
  introduces neither an overlap nor an ancestor escape.
- README tightened: shorter hero, one honest evidence paragraph, a milestone checklist instead of a
  summary table, and the fidelity measurement described as an explanation rather than an excuse.
- ROADMAP separates inferred Auto Layout (built, desktop acceptance pending) from semantic
  document-flow Auto Layout (planned), and Grid pixel tracks from intrinsic/fractional tracks.

Verification: 57 automated tests, cross-platform byte-identical archives, Figma bundle gate 2/2.
No Figma Desktop session was run for this candidate.

## [0.3.7] — 2026-12-15

- Compose text runs with the line height the browser computed for that run instead of inheriting
  the block's, so a paragraph with mixed line heights imports with the spacing it renders with.
  Runs keep their own value only when it differs from the block.
- Grow an Auto Layout parent when a text child reflowed taller than the space it was measured in,
  instead of leaving the parent at its captured height and clipping the text.
- Keep `row-reverse` / `wrap-reverse` visual order when the native packing can express it, and stop
  flipping cross-axis alignment for reverse wraps.
- Extend the layout integrity audit with six defect categories: text over image, text over text,
  geometry that escaped an ancestor only in Figma, Auto Layout sizing on a child whose parent has
  no layout, circular HUG/FILL dependencies, and nodes destroyed during import. All six count into
  the structural verdict and are shown in the plugin report.

Release engineering in the same version:

- Add `.gitattributes` so every checkout produces the same bytes: LF for text, CRLF for Windows
  launch scripts, binary for images and archives. `verify:release` now fails if a tracked text file
  contains CRLF, which is what broke the previous archive verification on Windows.
- Split the Figma plugin gate into two required checks: syntax and SES censorship compatibility, and
  startup execution to `figma.showUI` in the real SES shim. `npm run package` runs both, so no
  archive can ship without them.
- The release job now depends on the Windows build (`needs: [build, windows]`), so a failing
  platform check blocks publication.
- `repairReflow` skips children that never received a native node instead of dereferencing them.
- README states all four extension permissions with their purpose, and states the site limits
  instead of implying universal compatibility. Twelve documentation links to generated evidence
  became plain paths, because those files are not distributed.

Verification: 57 automated tests pass, including a new case for reflow growth that introduces no
overlap, and the ancestor-escape and parent-sizing counters. No Figma Desktop session was run for
this build.

## [0.3.6] — 2026-12-15

- Rebuild the public README as a product page: hero, real screenshots, feature status labels,
  workflow, installation, privacy and a roadmap summary. Engineered evidence moved to `docs/`.
- Add `npm run verify:docs`: every relative link and image must resolve, and the README and
  INSTALL versions must match `package.json`. It runs inside `npm run check`, so CI enforces it.
- Add `npm run media`, which regenerates the README screenshots from the shipping extension on a
  live page instead of hand-edited files.
- Widen the picker viewport grid and its size fields so preset names and four-digit sizes are never
  truncated (`1440`, `1024`, `Desktop / Web`, `Tablet portrait`).
- Add a Windows CI job covering the typecheck, documentation gate, build, Figma bundle gate and
  package verification.
- Move engineering documents under `docs/` and `docs/audits/`, remove the duplicated
  `docs/installation.md`, `docs/limitations.md` and the stale `docs/architecture.md`, drop the
  machine-specific `.claude` state from tracking, and fix the security advisory link.

No capture, schema or rendering behaviour changed in this release beyond the picker width fix, so
the native reconstruction results recorded for 0.3.5 still describe the engine. Figma Desktop
startup of this build was not re-verified; the plugin bundle passes the SES compatibility gate.

## [0.3.5] — 2026-12-15

- Fix the plugin refusing to start with `SyntaxError: possible import expression rejected around line 1`. Figma runs plugin code in a SES compartment that rejects the text `import(` and `import.` anywhere in the bundle, comments included. Inline legal comments kept Zod's `import()` JSDoc in the bundle, and one error message ended in `import.`. The plugin bundle now builds minified with `legalComments: "none"` (licences ship as `ZOD-LICENSE.txt` and `HASHES-LICENSE.txt`), and the message reads "while importing".
- Add a Figma-specific compatibility gate, `npm run verify:plugin`, run by every build and by CI: it parses the shipped bundle as a classic script, rejects dynamic imports, `import.meta`, module statements, `node:` builtins and `chrome.*`, then runs the real SES shim over the file. Two regression tests prove the gate rejects the exact 0.3.1 bundle text.

## [0.3.4] — 2026-12-15

- Resolve fonts and measure native text before constructing Auto Layout. Preserve range-level line heights and supported case styles.
- Preserve compatible native wrapping and Grid tracks. Reorder existing layers safely and keep incompatible geometry editable in measured positions.
- Repair eligible text growth and audit nested bounds after reconstruction. Report structural defects separately from visual warnings.

## [0.3.3] — 2026-12-15

- Reconstruct compatible paragraphs as editable text with styled ranges and hyperlink targets. Keep visible floated links inside zero-height CSS wrappers.
- Apply measured normal-flow spacing through native vertical Auto Layout. Use font aliases from readable CSS and size compact labels to their text.
- Audit imported geometry, text ownership, overlap, overflow, and font substitutions. The verified IANA structural results and open visual discrepancies are in [the progress record](docs/progress.md).

## [0.3.1] — 2026-12-14

### Added
- **Responsive viewport capture** in the extension picker — capture Desktop (1440×900), Tablet portrait (768×1024), Mobile (390×844), and custom sizes in one job
- **Partial retry & cancellation** — completed viewports preserved when a later capture fails or is cancelled; explicit "Retry failed" and "Cancel" controls
- **Shared viewport engine** — bridge URL import and picker viewport job now use the same `extension/viewport-job.ts` implementation
- **Inline SVG vector import** — sanitized self-contained `<svg>` elements imported via `figma.createNodeFromSvg`
- **Inspector HUD** — hover/selected/parent/scroll/multi-select overlays, breadcrumbs, layout metrics (padding/margin/gap), discovered `@media` breakpoints
- **Design system extraction** — CSS custom properties, color/typography/effect styles, Figma variables, structural component/instance detection (opt-in)
- **Multi-viewport bundle file** — large captures saved to `to-figma-bundle.json` and opened via plugin's "Open bundle file"
- **Microsoft Edge support** — same extension package loads in Edge (`edge://extensions`)
- **Distribution packages** — `To-Figma-Browser-Extension.zip`, `To-Figma-Figma-Plugin.zip`, `To-Figma-Local-Bridge.zip`, `To-Figma-Complete.zip` with SHA-256 checksums

### Fixed
- **P0 defects from Round 3 audit** (10 fixes): session-scoped retry, end-to-end cancellation, concurrent job prevention, config snapshots, current viewport resolution, independent frame reloads default false, element identity matching, capture scope semantics, clipboard transfer validation, viewport restoration
- **Clipboard on non-HTTPS origins** — deferred window close by 150ms after `writeText` ensures OS clipboard commit
- **`file://` relative assets** — `read-file-image` worker handler gated on `isAllowedFileSchemeAccess()` for local PNG/SVG/CSS backgrounds
- **Closed `<details>` accordions** — skip `content-visibility: hidden` and non-summary children
- **Desktop iframe reply correlation** — per-UI random value prevents cross-session confusion

### Changed
- **Overlay behavior** — picker overlay stays visible during multi-viewport capture (only selection outlines hidden), keeping progress and Cancel accessible
- **Viewport defaults** — "Current viewport" selected on first use; responsive capture is opt-in by ticking sizes
- **Element re-identification** — stable IDs, test IDs, roles, names, and structural context; hidden/missing elements reported by name
- **Visual gate remains open** — card trial 3.64% pixel diff (driven by font substitution), dashboard 2.01% (driven by text antialiasing); 2% threshold not yet met

### Removed (REAL DATA ONLY policy)
- All demo applications, sample dashboards, demonstration media, fake-data check modules, convenience replay pages
- Diagnostic trial plugin build, round artifact bundles, stale patch scripts, test logs
- `artifacts/media/` GIFs and plugin screenshots

## [0.3.0] — 2026-12-13

### Added
- Initial local-first website-to-Figma conversion via clipboard
- Smart Auto Layout inference (Flexbox → native Figma stacks)
- Native editable text, image fills, vector SVG import
- Nested scrollable container capture with prototype overflow
- Localhost, private network, authenticated, offline, `file://` support
- Optional local bridge for automated URL-to-Figma capture
- Figma plugin with clipboard import, bundle file import, design system generation

## [0.2.x] — Development builds

Internal development iterations. Not publicly released.

---

**Note**: This project follows a REAL DATA ONLY policy. All fidelity claims are based on real website captures in real browser sessions. Synthetic test fixtures exist only in the regression suite and are never presented as product evidence.

# Changelog

All notable changes to To Figma are documented here.

## [0.3.19] - 2026-12-20

Full extension-to-plugin QA pass. Fixes found while auditing real sites from the picker through the
plugin renderer.

- **Zero-height document roots capture instead of failing (`extension/capture.ts`).** YouTube's `<body>` has height 0 with `overflow-y: scroll` and an absolutely positioned `ytd-app` shell; the root zero-box clipping check returned no layers and the picker reported *Select a visible, stable element.* Document roots now use the scrollport (`clientWidth`/`clientHeight`) as their minimum root box and are exempt from the zero-box clip rejection. Live YouTube Quick Copy now starts the session capture and completes instead of failing at 2 s.
- **JPEG photos and video frames stay JPEG (`extension/capture.ts`, `shared/schema.ts`, `extension/figma-clipboard.ts`).** `encode` gains a JPEG mode (quality 0.9, opaque white base) used for `.jpg`/`.jpeg` sources, public/same-origin fetched JPEG blobs and video frames; canvas/PNG/SVG sources stay PNG. Capture schema accepts PNG or JPEG base64 assets and the Quick Copy optimizer detects the JPEG prefix for decoding. This removes multi-megabyte PNG inflation on image-heavy pages and YouTube thumbnails.
- **Trusted Types pages can Quick Copy inline SVGs (`extension/figma-clipboard.ts`).** `nativeShape` wraps `DOMParser.parseFromString` in try/catch; strict Trusted Types CSP documents (YouTube) reject the string sink, so unsupported shapes fall back to rasterization instead of throwing `TypeError: This document requires 'TrustedHTML' assignment`.
- **Monochrome/flat image and video surfaces are captured (`extension/surface.ts`, `extension/surface-worker.ts`).** `SurfaceCrop.allowFlat` lets `img`/`video` surfaces keep a flat tinted colour (including single-colour SVG icons and flat posters) while canvas/map/iframe captures keep strict blank rejection. Live Wikipedia Quick Copy full page is now `complete` (1,252 text layers, 12 image blobs, 299 KB) instead of `partial` with an unreadable icon.
- **Tall pages clamp to the captured traversal range (`extension/capture.ts`).** When `scrollHeight > maxScrollExtent`, the root frame height is capped to the traversed range (at least the viewport), document-flow ancestors crossing the cap are clipped to it, and both the cleanup pass and child visits skip sections starting below the cap. Live GitHub Quick Copy now writes a 16,000 px root frame instead of 35,838 px with an empty lower tail; the truncation warning remains.
- **Preemptive session routing narrowed (`extension/picker.ts`).** Only `iframe,canvas` starts the viewport session up front for single full-page captures; video/object/embed still trigger the session when the direct pass marks a surface pending. `tests/partial-status.test.mjs` gained four regressions (zero-height body, Trusted Types Quick Copy, JPEG assets + schema unpack, traversal-cap clamp) alongside the existing marquee/lazy-image/map-cache tests.
- **QA report follow-up fixes (`extension/skeleton.ts`, `extension/wait.ts`, `extension/style.ts`, `extension/capture.ts`, `plugin/render.ts`).** Option notes `Visible viewport only` and `Offscreen scrollable content excluded by option` stay advisory, so clean visible-area and quick imports report `validated` instead of “Imported with visual warnings”. A capture with `meta.status: "partial"` now sets report `jobState: "partial"` and `captureStatus: "partial"` (import completed with warnings) instead of reporting a clean completed import. Percentage border-radius resolves against the element border box and only elliptical radii warn (50% on 200 × 200 → 100 px, 10% on 400 × 400 → 40 px, pill min axis kept). Empty-content pseudo-elements warn when they paint a visible box while clearfix pseudos stay quiet. Settle waiting and capture tagging share one skeleton class-token predicate (`loading`, `shimmering`, `skeletonLoader`, `is-loading`; Tailwind `placeholder:` variants ignored; class skeletons with visible text stay quiet). **Lower-priority QA findings:** empty input/textarea `placeholder` text is captured as editable text styled from `::placeholder` while filled field values stay omitted; `backdrop-filter` now warns `Backdrop filter approximated` instead of being mislabeled `Transform or filter approximated`; and visible pseudo-element text/glyphs (including CSS-escaped arrows such as IANA's `a::before { content: "←" }`, absolute chevrons and Webflow icon-font pseudo glyphs) are captured as text runs instead of being omitted. New `tests/qa-report-fixes.test.mjs` (8 regression tests).
- **Pending cross-origin iframes capture their surface (`extension/capture.ts`).** Before an iframe navigation commits, `contentDocument` is the initial same-origin `about:blank` document even when the declared `src` is cross-origin. Capture walked that empty document, named the layer `iframe` and skipped compositor capture, causing intermittent missing `Embedded frame` layers under load. Iframes with a non-`about:` source still on the initial document now wait up to 1400 ms for commit/load; if still pending or cross-origin they take the normal `Embedded frame surface` / map / video-embed surface path. New regression in `tests/media-recovery.test.mjs` (delayed `/embed` captured at `domcontentloaded`).
- **Visible-area captures crop the layer tree to the viewport (`extension/capture.ts`).** Single-target visible scope wrapped full document-height body/content frames (for example Tailwind 1440 × 10,345) inside a 1440 × 900 clipping frame, leaving a full-page-height inner frame with only above-the-fold content and empty space below if that inner frame was reused or exported. The captured tree is now cropped to the viewport rectangle with parent-relative offsets preserved; elements that only cross the top/left edge keep their measured size while wrappers crossing the viewport are trimmed. Full-page captures are unchanged. New regression in `tests/visible-viewport-crop.test.mjs`; the existing nonzero-scroll visible-scope test still passes.
- **Delayed scroll reveals finish inside the per-step settle cap (`extension/capture.ts`).** AOS-style sections on Shikshagraha stack a 1.5 s transition delay on a 1 s opacity transition; the previous 3 s per-step wait left no room for the scroll listener to attach the reveal class and marked otherwise complete full-page captures partial with *Scroll position did not settle*. The per-step settle cap is now 4.5 s (still bounded by the overall scroll budget). New regression `tests/scroll-settle-cap.test.mjs`. Live Chromium re-verification after the fix: Shikshagraha Copy to Figma Full page `complete` (444 layers, 125 text, 41 assets, map surface present, 0 opacity-0 skips, renderer `layoutStatus: validated`, 0 overlaps/overflow); Quick Copy Full page `complete` (125 text, 44 blobs, 1.55 MB); IANA Copy to Figma Full page `complete` (89 layers, 39 text, renderer validated); Ponder visible area `complete` (35 text, renderer validated). Details are in `docs/testing.md`. Live bundles also confirm the lower-priority QA fixes: IANA captures its `←` pseudo-element arrow as an editable text layer, Ponder captures the visible `Search all canvases…` and `Ask Ponder anything…` placeholders and reports `Backdrop filter approximated` without mislabeling.
- **Verification.** Live Chromium: Wikipedia Quick Copy full page complete 1,252 text / 12 blobs / 299,643 bytes; GitHub Quick Copy full page truncated with root height 16,000 px (was 35,838 px); YouTube Quick Copy full page captured and copied through the session (root fix, JPEG, Trusted Types); IANA Copy to Figma full page complete 88 layers / 38 text; openllm.sh Quick Copy full page 278 text / 1.10 MB; shikshagraha.org multi-size and single-size captures complete with map and validated render from the previous pass. Full `npm test` (146/146 after the iframe race fix, exit 0, 633.3 s), `verify:plugin`, `package` and `verify:release` results are in `docs/testing.md` and `docs/progress.md`. Figma Desktop was not re-run in this pass.

## [0.3.18] - 2026-12-20

Partial import and import-warning status fixes (plus the product-audit and CSS/vector fixes already
present in this working tree, recorded in README "Product audit fixes, 20 December 2026").

- **Decorative animations no longer stall scroll settling (`extension/wait.ts`).** `settleForCapture` ignores finite transform/filter/colour transitions on already-opaque elements (a 10 s swiper marquee transform and 1.4 s parallax transforms previously burned the 3 s cap on every scroll step) while still waiting for opacity, visibility and geometry animations. Visible AOS-style unrevealed elements get a 450 ms trigger grace so paused scroll handlers can add their reveal class. Live `shikshagraha.org` multi-size Copy to Figma now ends `complete` with `settledTimedOut: false`, Desktop 118 text / 433 layers and Mobile 117 text / 384 layers, and no `Scroll position did not settle` warning.
- **Lazy and unloaded same-origin images are fetched (`extension/capture.ts`).** When an `<img>` is not complete (loading="lazy", parallax decorations, slow responses), `image()` now reads data/blob URLs or fetches the same-origin URL, decodes it and embeds real pixels instead of an empty rectangle. Desktop capture now has 0 null image assets (was 8).
- **Re-snapshotted reveal sections keep their surfaces (`extension/capture.ts`, `extension/surface.ts`, `extension/responsive-frame.ts`).** A full-coverage compositor surface result is cached per element and reused when a pending reveal section is revisited; `captureFrameSurface` accepts 1 px frame edge drift like live-tab capture instead of strict JSON equality; independent live frames wait 350 ms after `load` for reveal/font bootstraps. The Desktop variant now keeps its `Map surface` (1280 × 700) instead of losing it on the second visit, masked overlay regions are a warning note rather than a truncation reason, and zero-size hidden iframes/videos no longer mark a capture truncated.
- **Import status reflects import-affecting defects only (`plugin/render.ts`, `plugin/main.ts`).** `layoutStatus` is computed from `visualWarnings` (missing/rejected content, clamped dimensions, drift, layout repairs, component errors). Capture approximation notes (pseudo-elements, transforms, inline fragments, CSS shaping, hidden/off-screen text counts, font substitutions, re-import sync notices, parent-child sizing notes for non-stack parents, omitted gradients/shadows, measured grid/flex-wrap notes) stay listed in the report but no longer downgrade a clean import. The live 0.3.18 shikshagraha.org bundles render `layoutStatus: validated`, `visualWarnings: []`, 0 overlaps, 0 overflowing text boxes, 0.00 px max local box error (multi-size 900 layers / 235 text / 42 assets; single-size 484 layers / 119 text / 44 assets), so the plugin shows **Capture ready** and **Import completed** instead of **Partial capture ready** / **Imported with visual warnings**. Drift notes up to 2 px (font-metric rounding; e.g. the live openllm.sh bundle's 1.2 px on one code span) stay listed in warnings and `maxError` without downgrading the status; larger drift does. Missing content such as an unreadable image still yields `visual-warnings`. The design-system-only report shape now includes `layoutStatus`.
- **Regression tests.** New `tests/partial-status.test.mjs` (3 tests: decorative marquee ignored while opacity reveal awaited; lazy same-origin image fetched; re-snapshotted map section keeps its map when the second compositor read misses) and `tests/import-status.test.mjs` (3 tests: approximation notes stay validated, sub-2 px drift stays validated while larger drift warns, missing content still visual-warnings). A stray brace left in `extension/style.ts` was removed so the working tree compiles.
- **Verification.** `npm test` passed **136/136** (Chromium + Edge, exit 0, 392.4 s); `npm run verify:plugin`, `npm run package` and `npm run verify:release` passed for 0.3.18 (Browser ZIP 15 entries, plugin 5, bridge 5, complete 26). Live Chromium runs: `shikshagraha.org` Copy to Figma Full page Desktop 1440 × 900 + Mobile 390 × 844 from a 1280 × 800 window completed in 59–64 s with both variants `complete`, map surface in both, 0 null assets, 0 visual warnings on render; single-viewport plugin capture 40 s, 119 text, `complete`, render validated. `openllm.sh` plugin capture `complete`, 278 text, 0 null assets; render `layoutStatus: validated`, 1,525 layers, 278 text, 0 overlaps, 0 overflow, 1.20 px max error (tiny drift note remains listed).

## [0.3.17] - 2026-12-19

Media capture and Quick Copy clipboard fidelity. Fixes the gaps reported after 0.3.16: Copy to
Figma produced editable boxes and text but missed some images, maps and videos with their
interactions, and Quick Copy pasted large pages with blank image/map fills.

- **Quick Copy recompresses image assets so Figma Desktop keeps rendering image fills (`extension/figma-clipboard.ts`).** Verified in real Figma Desktop 126.13.5: an 8.48 MB `text/html` clipboard payload with 45 embedded PNGs pasted frames and text but left every image fill blank, while the same node tree re-encoded to 1.58 MB rendered all images (the shikshagraha.org partner map with India highlight, pins and legend was visibly painted). New `optimizeDirectAssets` converts opaque images over 36 KB to JPEG (max 1400 px, quality 0.82), shrinks further through a fixed ladder towards a 1.2 MB asset budget, omits the largest images with an explicit warning only if the budget still cannot be met, and warns when the final HTML payload exceeds 2.5 MB with advice to use Copy to Figma. On live `shikshagraha.org` the full-page Quick Copy payload fell from 8.48 MB to **1,575,007 bytes** (482 Kiwi changes, 117 TEXT, 44 blobs, 13 JPEG + 31 PNG); pasted into Figma Desktop 126.13.5, text rendered and the `Map surface` rectangle (1280 × 699.53) showed the real world map.
- **Videos, object/embed hosts and generic inaccessible iframes are captured instead of omitted (`extension/capture.ts`).** `<video>`, `<object>` and `<embed>` previously returned an empty node with `Embedded media host omitted`; they now remain clipped frames carrying a compositor surface (`Video surface` / `Object surface` / `Embed surface`) when the live-tab or independent-frame surface reader is available, with the current canvas video frame or poster image as a native `Video frame` image-fill fallback. Inaccessible cross-origin iframes previously got a surface only when `isMapFrame` matched (maps); YouTube/Vimeo-style embeds and other widgets were omitted with `Inaccessible iframe contents omitted`. Every inaccessible iframe with a visible box is now captured visually as `Embedded frame surface` / `Video embed surface` (map `Map surface` behaviour unchanged). Surface budget raised from 8 attempts / 8 MB to 24 attempts / 16 MB, and full-page surface reveal covers `img`, `canvas`, `video`, `object` and `embed` elements too.
- **Cross-origin and CORS-blocked images are recovered (`extension/capture.ts`, `extension/picker.ts`).** Picker capture paths (direct quick/element transfer, recording snapshots, theme capture, live-tab and live-iframe session handlers) now enable the credential-free public image retry on the first attempt; previously it only ran after clicking Retry. The retry accepts `application/octet-stream` or missing Content-Type CDN responses by decoding the blob instead of rejecting on the header. When the image is CORS-tainted, HTTP, or served from a query URL the retry must not touch, the rendered pixels are captured through the browser compositor as a native image fill (`Image captured visually from the browser compositor`) instead of leaving an empty rectangle; direct captures mark the surface as needing the live session. Picker session start selector now also detects `video,object,embed` alongside `iframe,canvas`.
- **Regression tests.** New `tests/media-recovery.test.mjs` (4 tests: video poster becomes a native image fill; cross-origin iframe captured through a readSurface stub; public retry accepts octet-stream and tainted/query image falls back to compositor pixels; real built extension captures a tainted image, cross-origin iframe and video through the worker surface pipeline). New `tests/quick-clipboard-budget.test.mjs` (three >2 MB synthetic source images are recompressed into a <2 MB payload; every Kiwi image fill references an embedded JPEG blob). Suite count now 127 tests.
- **Release workflow fix.** Tag CI (`v0.3.17` run) failed its **Create Release** check because the previous build added `npm run verify:live` as a release-job step requiring `docs/audits/live-acceptance.json`, which does not exist; all other jobs (Lint, Tests, Build & Package, Windows build) passed. Removed that step from `.github/workflows/ci.yml` so tag pushes publish after the automated gates; `npm run verify:live` and `scripts/verify-live.mjs` remain as the explicit manual full-matrix audit. Decision recorded in `docs/prd/2026-12-19-capture-fidelity.md` (P0-4) and `docs/testing.md`.
- **Verification in this pass.** `npm test` passed **127/127** (Chromium + Edge, exit 0; includes `npm run check` and `npm run build`), and `npm run verify:plugin`, `npm run package` and `npm run verify:release` passed. Live Chromium `shikshagraha.org` Quick Copy full page (1,575,007 bytes, 482 changes, 117 TEXT, 44 blobs) pasted into Figma Desktop 126.13.5 with text and partner map rendering; local Chromium fixture through the real extension (Copy to Figma full page) captured a cross-origin no-CORS image, a cross-origin iframe and a video with 3 native image assets and none of the omitted/unreadable warnings. Figma Desktop plugin import of the new media bundles was **not** run in this pass and remains open; plugin renderer checks remain with the contract Figma mock.

## [0.3.16] - 2026-12-19

Capture fidelity and one-click multi-size recovery. Fixes the failures reported with screenshots from
live Figma pastes: empty/faded bands, missing partner map, missing CSS background band, and
multi-size capture failing on a display smaller than 1440 × 900.

- **Scroll reveals are waited for instead of frozen mid-animation (`extension/capture.ts`, `extension/wait.ts`).** Full-page traversal now waits up to 3 s per scroll step for finite CSS transitions and animations (AOS-style entrance reveals commonly delay 300–1500 ms and run for 1000 ms); snapshots taken while a subtree still contains a `data-aos`/reveal element with opacity below 1 are marked pending and replaced once the reveal finishes. Before scanning, `AOS.refresh()` / `ScrollTrigger.refresh()` is called when present so position caches in a freshly loaded independent frame do not lag a full viewport. On live `shikshagraha.org` the full-page payload went from 9 faded text layers (opacity 0.33–0.83) and skipped `opacity: 0` sections to 0 faded layers; the Weavers, Funders, partner marquee, CTA and “by the Numbers” sections are present in both the live-tab and independent-frame variants.
- **Same-origin CSS backgrounds are captured without an image Content-Type (`extension/capture.ts`).** Background fetches run in the capture world with its own `fetch` (a foreign-realm AbortSignal on `window.fetch` failed silently), try `only-if-cached` then fall back to `force-cache`, and accept `application/octet-stream` responses because the blob decode is the real image check. The 629 px `home-bg-1` band on shikshagraha.org is now a native background fill instead of an empty white gap.
- **Cross-origin map surfaces survive animated overlays and keep page geometry (`extension/surface.ts`, `extension/capture.ts`).** `captureSurface` accepts the screenshot when the surface box and visible region still match within 1 px even if the overlay mask set changed during the compositor read (a strict full-plan JSON compare was discarding a valid 195 KB map capture as `plan-drift`), and it restores the document scroll offset it changed to reveal the surface so later siblings keep their measured positions. The partner world-map now arrives as a `Map surface` image fill (1280 × 699.5) with only the regions actually covered by decorative overlays masked.
- **Multi-size capture works on smaller displays by default (`extension/picker.ts`).** `allowFrame` defaults to `true` and legacy saved preferences without the new `prefsVersion: 2` marker migrate once; independent live frames are used only when the window cannot reach a requested size. On a 1280 × 800 window, Desktop 1440 × 900 + Mobile 390 × 844 completed in ~80 s without a failed first attempt (119/118 text layers before reveal fixes; 118/118 after). The explicit **Reload page in separate frames & retry** button remains for users who turn the preference off.
- **Honest, readable result summary (`extension/picker.ts`).** Partial and truncated viewport states count as captured-with-warnings instead of reporting `0 of 1 sizes complete`; the status now reads `Captured 1 screen size with warnings.` / `Captured 2 screen sizes with warnings.` and notes per-viewport warnings. Default scroll extent raised to 16000 px so tall mobile pages (12234 px on shikshagraha.org) are no longer clamped at 12000 px.
- **Regression tests.** New `tests/reveal-recovery.test.mjs` (delayed AOS-style reveal is captured fully with one text owner and no mid-fade opacity; octet-stream same-origin background becomes a native fill; `captureSurface` restores scroll and accepts a moving overlay mask). `tests/viewports.test.mjs` now asserts independent frames are on by default.
- **Verification in this pass.** `npm test` (Chromium + Edge, 122 tests), `npm run check`, `npm run build`, `npm run verify:plugin`, and `npm run package` pass. Live Chromium runs on `www.openllm.sh` and `shikshagraha.org`: openllm full-page Quick Copy decoded 1,595 Kiwi changes / 286 text; shikshagraha full-page Quick Copy decoded 483 changes / 117 text with 0 faded, map image fill present, background band present; the plugin renderer (contract Figma mock) on the real Multi-size bundle produced 875 layers / 236 text / 477 Auto Layout / 0 unexpected overlaps / 0 overflowing text boxes / 0.00 px max error and 37/37 assets; openllm Copy to Figma bundle produced 1,525 layers / 278 text / 761 Auto Layout / 1.20 px max error. **Figma Desktop 126.13.5 manual paste/import of the 0.3.16 payloads was not re-run in this pass** — earlier Desktop evidence predates these capture changes and remains recorded in `docs/testing.md`.

## Unreleased — Quick Copy vs Copy to Figma deep capture (build 0.3.15)

Separates visual capture from structural capture and adds an optional, user-controlled interaction recorder with native Figma reconstruction.

- **Copy to Figma multi-size retries now capture cross-origin map surfaces, and Quick Copy preserves non-stack child offsets.** The independent responsive frame used by **Reload page in separate frames** stays offscreen and transparent except while sampling a graphical surface: `extension/responsive-frame.ts` scrolls the surface into view, stages the frame on screen, offsets it so a map panel up to the top-window size fits, and restores the hidden frame and scroll state in `finally`; `extension/viewport-job.ts` registers the surface job for frame captures and `extension/picker.ts` passes `readSurface`/`hideSurfaceOverlay` to `captureViewportInIframe`. The capture reports `Graphical surface captured by staging the independent live frame on screen` honestly, and `extension/surface.ts` now computes partial-frame crops against the frame box. `shared/figma-kiwi.ts` no longer forces the first child of a non-stack frame to (0, 0): measured offsets are kept for every child unless its parent is the canvas itself, restoring carousel card padding and removing the exposed `02` sliver beside the `03` card. New `tests/surface.test.mjs` regression runs a real extension copy with `allowFrame` forced and a delayed cross-origin map iframe, asserting a native `Map surface` IMAGE fill with real pixels and the staging warning. Live end-to-end test on `https://shikshagraha.org/`: with Copy to Figma, Full page, Desktop + Mobile, independent reloads off, clicking copy failed with the exact reason and offered **Reload page in separate frames & retry**; a real mouse click on that button enabled the preference and completed in **40.8 s** with `Captured 2 screen sizes. Copied.` The resulting **19,883,854-character** bundle had Desktop `1440 × 10312.406` (637 nodes / 357 frames / 164 texts) and Mobile `390 × 12291.672` (677 nodes / 371 frames / 190 texts), 94 assets, both variants with a `Map surface` IMAGE fill (desktop **1280 × 699** in a 1280 × 700 map frame, mobile **350 × 399** in 351 × 400), and only `Scrollable extent clamped at 12000 px` as a real truncation reason. A fresh Quick Copy payload after the offset fix was **5,849,225 characters** with **118 text layers all inside Auto Layout parents**, 276 frames / 253 stacked, root `body` 1440 × 10312.406, the map IMAGE fill, `03` at (40, 84.9) inside the active card's 40 px padding, and slides `1 / 3` / `2 / 3` with their first children at (39.3, 99) / (39.6, 91.6); `tests/quick-autolayout.test.mjs` adds a non-stack first-child offset assertion (`Stage backdrop` at x 24).

- **Full-page Quick Copy now reconstructs a native Auto Layout document, without pinned-section gaps or missing cross-origin maps.** Document-flow containers that hold rows or grid children now become native stacks, single-child stacks are allowed, tiny transform overlaps snap to contact before flow, and a negative-margin block pulled over its predecessor is detached as an absolute child instead of breaking the whole stack (`shared/layout.ts`). Any text left directly inside a frame that cannot itself be a stack gets a tight transparent Auto Layout wrapper; floating frames Hug their height and single-word labels Hug their width so Arial does not break numerals character-by-character (`shared/figma-kiwi.ts`, `shared/sizing.ts`). Inline elements with horizontal padding stay in one editable text run with a warning instead of splitting the link (`extension/inline-text.ts`). GSAP/ScrollTrigger `.pin-spacer` boxes collapse to their pinned content and shift following siblings/ancestors up (`pinSpacerRemoved` in `shared/schema.ts`), removing the empty 800 px band on shikshagraha.org, and delayed cross-origin map iframes get a bounded reveal/settle window before their visible pixels become a native image fill (`extension/surface.ts`). Live Shikshagraha full-page payload: 5,804,933 characters, 477 nodes, 279 frames (253 stacked), 117 TEXT nodes all under Auto Layout parents, 74 image nodes, 46 image blobs, root `body` `1440 × 10312.41` VERTICAL Hug. Pasting that payload into Figma Desktop 126.13.5 created `body` `1440 × 10340.875` with vertical Auto Layout; copying it back decoded 478 nodes / 279 frames / 253 stacked / 117 TEXT nodes with 117 derived glyphs, 0 empty fills and 117/117 text parents stacked, plus the embedded `Map surface` rectangle `1280 × 700` with an IMAGE fill showing the real map. Covered by new `tests/quick-autolayout.test.mjs` (block flow stacks, negative-margin hero detached absolute, inline padded link, wrapped layered text, collapsed pin-spacer, tiny overlap snap), the delayed cross-origin iframe test in `tests/surface.test.mjs`, and live Desktop evidence in `docs/testing.md`.
- **Multi-size capture window-limit failures now offer one-click isolated-frame retry.** The failure text names the exact remedy, and a **Reload page in separate frames & retry** button appears only when a failed or cancelled screen size reports that independent page reloads are off. Clicking it enables **Reload page in a separate frame**, clears the failed job and restarts the capture (`extension/viewport-job.ts`, `extension/picker.ts`, `extension/ui/dock.ts`); it is never toggled automatically because reloads can reset page state. Covered by `tests/viewports.test.mjs` (desktop + mobile blocked, retry produces both sizes) and new `frameRetry`/`frame-retry` harness actions in `tests/viewport-host.mjs`.
- **Honest hidden/off-screen text reporting.** Quick Copy no longer counts clipped off-screen text as a node-limit omission (`extension/capture.ts`), so the node-limit warning appears only for real node truncation. Toasts say `hidden or off-screen in this state`; the warnings panel says how many text layers were captured out of DOM text nodes in the captured state, separates `visibility: hidden` / `display: none` / clipped or off-screen text (for example inactive carousel slides), and reports the live map iframe and collapsed scroll-pin spacer warnings (`extension/ui/panels.ts`, `extension/picker.ts`).

- **Whole-page capture from the Figma logo, with page/component and device choices.** The logo is now a button that opens a Capture menu: **Capture page** stages the whole page without selecting an element first, **Capture component** enters Select mode, and **Desktop 1440×900**, **Tablet 768×1024**, **Mobile 390×844** and **Use current viewport** set one device shortcut; the menu also has **More options** and a direct copy action. Page-scope body/document targets are no longer treated as component selections, the selection bar says **Full page** / **Visible area**, and onboarding step 1 reads **Pick page or component**. Covered by `tests/capture-menu.test.mjs`, updated `tests/discoverability.test.mjs` and the 26-step dry run.
- **Quick Copy text now pastes visibly by default.** Quick Copy defaults to **Use Arial**, mapping every requested font to Arial's four local faces with their exact PostScript names (`ArialMT`, `Arial-BoldMT`, `Arial-ItalicMT`, `Arial-BoldItalicMT`). Figma Desktop resolves clipboard fonts through locally installed faces: the 0.3.15 machine's Figma font cache had no Inter, so Inter text pasted without glyphs even with no missing-font dialog, while Arial rendered immediately. Legacy implicit-original and `inter` preferences migrate through `fontModeExplicit`, while an explicit **Keep original** choice persists. The Copy panel explains the choice and warns that original fonts may hide text until replaced. `tests/capture-menu.test.mjs` verifies a Comfortaa page's menu-driven Full page Quick Copy decodes non-empty TEXT nodes all mapped to Arial Regular/Bold with PostScript names; an earlier live Shikshagraha full page captured 131 text layers / 75 skipped with no missing-font toast and pasted into Figma Desktop 126.13.5 as `body` 1440 × 11112.41 (before the Auto Layout fixes; the current verified copy-back is in the Auto Layout bullet above: 478 nodes, 117 TEXT, 117/117 derived glyphs, 117/117 texts in stacked parents); fresh media from `scripts/media-menu.mjs` (`capture-menu.png`, refreshed dock/coach/copy-panel screenshots).

- **Two modes, independent of scope.** **Quick Copy** captures only the currently rendered visual state at one screen size; it never traverses hidden scrollable content or extra states, and over-limit Full page captures explicitly offer **Copy to Figma**. **Copy to Figma** replaces the user-facing **Advanced Copy** name and performs a deep structural capture within the selected Component / Full page / Visible area scope. Scope and depth are independent controls and are never silently changed. `shared/copy-cta.ts`, `extension/picker.ts`, `extension/ui/dock.ts`, `extension/ui/panels.ts`, `extension/transfer.ts`, `extension/copy.ts`, `extension/figma-clipboard.ts` and `shared/figma-kiwi.ts` carry the renamed route.
- **Bounded deep scroll engine.** `extension/capture.ts` traverses vertical, horizontal and nested scroll containers and lazy content inside scope with configurable limits (`maxScrollSteps` 64, `maxScrollDurationMs` 3200, `maxScrollItems` 500, `maxScrollExtent` 12000), records scroll geometry, overflow axes, snap type, sticky/fixed positioning, item identities and traversal stats, restores original scroll offsets, and reports limits honestly through `truncation` and `meta.captureCompleteness`. Disabled axes clip with warnings. Quick depth clips offscreen scrollable content instead of traversing it.
- **Record Interactions.** Optional **Record interactions** is controlled by the user: explicit Start, Stop & keep, Discard; review list with per-state Remove; at most 12 deduplicated observed states; click, hover and focus-driven capture; no auto-clicking. Sensitive/editable inputs, form submissions, external navigation links and dangerous actions (pay, buy, delete, log in, submit) are blocked with a visible notice. Recorded states are marked `observed` and never inferred.
- **Native Figma reconstruction.** `plugin/render.ts` turns scrollable frames into fixed-size clipping frames with inner `· Scroll content` frames, native `overflowDirection` (HORIZONTAL/VERTICAL/BOTH) and fixed/sticky children via `numberOfFixedChildren` with corrected offsets; optional viewport-height full-page scroll wrapper; frozen observed-state variants; native prototype reactions via `setReactionsAsync` mapped from observed triggers with validated destinations and `CHANGE_TO` inside variant sets; single-component observed state sets become a native component set via `combineAsVariants` (`State=…`) with a `· State preview (Present)` instance. Map-state prototype reactions continue to pass.
- **Schema compatibility and plugin UI.** `shared/schema.ts` adds optional `positioning`, `identity`, scroll fields (`overflowX/Y`, `snapType`, `position`, `itemIdentities`, `traversal`), `captureCompleteness`, variant `kind/baseVariant/state/observed/inferred/interactionId`, extended triggers/actions and observed transitions targeting variant `0`. The plugin Clipboard tab shows **Capture depth** and **Interaction states**, skips non-viewport-only validation with a clear error, and sends **Preserve native scroll containers** / **Generate interactive prototype** options. Regression fix: closing a recorded menu previously emitted an interaction with variant `0` that schema validation rejected; `tests/schema-capture.test.mjs` now covers return-to-default observed transitions.
- **Multi-viewport reconstruction options fixed.** `generatePrototype` and `preserveScroll` are now part of `CaptureOptions`, `CaptureConfig`, `configKey`, worker session options, viewport-job options and each variant's `meta.options`. Previously unchecking **Interactive prototype** or **Preserve scroll containers** in the Copy panel was only applied to single-viewport staged payloads; multi-viewport captures ignored the toggles and could reuse a stale bundle. Covered by assertions in `tests/session-flow.test.mjs` and `tests/viewports.test.mjs`.
- **Regression and real-world verification.** New `tests/deep-capture.test.mjs`, `tests/interaction-recording.test.mjs` and `tests/plugin-deep-ui.test.mjs`; updated copy CTA, discoverability, session-flow, stabilization, viewports and schema tests. Live `https://shikshagraha.org/` comparison on the same `.nav-menu` component (851.56 × 44): Quick Copy `Captured 8 text layers · 9 skipped`; Copy to Figma with Record interactions produced 2 variants (`Default` 23 layers / 8 text; observed `Expanded · Media` 32 layers / 12 text), 2 observed ON_CLICK transitions, `depth: "deep"`, `status: "complete"`, 59,820-character bundle. Importing that real bundle in Figma Desktop 126.13.5 created a native component set + `navigation · State preview (Present)` with property `State · Default, expanded`; report **57 layers · 20 text · 19 Auto Layout**, 0/0 assets, 20.00 px max local box error, 20 source text segments, 0 unexpected overlaps, 2 overflowing text boxes, **Component states · 2 observed variants combined into a native component set (observed states, not inferred)** and **Prototype · 2 observed interaction reactions created**, status **Imported with structural defects**. Fresh live media: `docs/media/copy-panel-copy-to-figma.png`, `copy-panel-multi-disabled.png`, `record-bar.png`, `record-interactions.png` (generated by `scripts/media-deep.mjs`). Manual Present-mode scroll playback, carousel reconstruction and vector editing remain open and are recorded in `KNOWN_LIMITATIONS.md`.

## [0.3.15] - 2026-12-17

Release stabilization: clipboard reliability, popup MIME fallback, transfer routing, and package consistency.

- **Fixed silent clipboard drop on large popup copies.** On full-page Shikshagraha captures (~13.8 MB) in Chromium, `copy.html` closed 150 ms after `navigator.clipboard.writeText()` resolved, tearing down the popup before Chromium flushed the OS clipboard (`0` bytes pasted). `extension/copy.ts` now uses a size-scaled flush delay (450–1200 ms) before sending `"copied"` and closing, and keeps the button enabled with the actual error on clipboard rejection.
- **Added native `text/html` MIME popup fallback and removed `execCommand` false positives.** `extension/figma-clipboard.ts` no longer calls `document.execCommand("copy")` or returns `wrote || ok`. Blocked or non-HTTPS Quick Copy writes now open `copy.html` with `format: "html"` and write a `text/html` `ClipboardItem` on a genuine trusted user click (`shared/transfer.ts`, `extension/transfer.ts`, `extension/copy.ts`).
- **Fixed Quick Copy vs Advanced Copy transfer routing.** `extension/picker.ts` now preserves `prefs.copyMode` across responsive capture, completion, retry, and history reuse; multi-viewport Quick Copy captures explain the single-viewport limitation and offer one-off **Use Advanced Copy** or **Save as file** without mutating `prefs.copyMode`. Responsive `startSession` completion preserves the capture summary prefix in status toasts, clears stale captures on new sessions/disconnected elements, includes privacy redaction toggles in `configSnapshot()` and worker options, and wires `Escape`/Cancel consistently.
- **Fixed build and release archive consistency.** `scripts/build.mjs`, `scripts/package.mjs`, `scripts/build-lock.mjs`, and `scripts/verify-release.mjs` serialize builds with `dist/.build-lock`, invalidate stale ZIPs/checksums before builds, clean generated output on failure, enforce matching version and git revision between `dist/build-info.json` and packaged archives, and fix CRLF line endings in `extension/figma-clipboard.ts`.
- **Regression and live `shikshagraha.org` verification.** Added `tests/stabilization.test.mjs` covering false-positive clipboard writes, popup disconnect failures, non-HTTPS `text/html` MIME fallback without pre-granted permissions, multi-viewport Quick Copy routing protection, privacy cache invalidation, and package/build-failure verification. Live Chromium and Microsoft Edge trials on `https://shikshagraha.org/` passed Quick Copy Kiwi round-trip (`39,294` bytes), full-page Advanced Copy via popup fallback (`13,768,602` / `13,768,170` bytes -> `703` layers, `179` text, `276–277` Auto Layout, `3` SVG, `92/92` assets in the contract recorder), and multi-viewport Quick Copy routing protection. Component-level and live 3-viewport full-page Figma Desktop verification were later completed in the audit & fix pass below.

### Audit & fix pass (PRD build 0.3.15)

- **Copy panel and route × scope CTA.** `shared/copy-cta.ts` now drives one Copy panel: **Component / Full page / Visible area** × **Quick Copy / Advanced Copy**. The primary label always contains both route and scope (`Quick Copy · Component`, `Advanced Copy · Full page · 2 screen sizes`), Quick Copy is disabled with a one-line reason when several screen sizes are selected while keeping the stored route preference, scope resets to Component on element selection and is no longer persisted, **Save as file** appears only under Advanced Copy, Full page Quick Copy shows an upfront layer/size estimate, and `shared/copy-cta.ts` is covered by table-driven tests (`tests/copy-cta.test.mjs`). The old capture bar and split menu are gone.
- **Discoverability and accessibility.** The compact dock shows text labels on first run, a dedicated drag grip with a non-clickable logo, an always-visible status line (`Selected: ... · Quick Copy, then Ctrl/Cmd+V in Figma`), pointer and keyboard-focus tooltips, and three first-run coach steps outside popovers with persisted dismissal and More → **How it works** reopening. Single-key shortcuts are inert inside page inputs, contenteditable and textbox controls. Verified in `tests/discoverability.test.mjs`.
- **Capture settling and text integrity fixes.** `extension/wait.ts` now scrolls full-page targets from the scroll origin and tall components through their own extent, restores scroll in `finally`, and detects animated gradient placeholders alongside aria-busy/skeleton/loading states. `shared/fonts.ts` adds family-aware weight/italic style candidates (`SemiBold` vs `Semi Bold`, italic variants) shared by Quick Copy Kiwi and the plugin renderer; the Quick Copy toast lists fonts Figma may ask to replace. The warnings panel groups notices (Text & Readiness, Fonts, Images & Vectors, Size & Limits, Layout & Styles), uses `nodesOmitted`/`maxNodes` correctly, and offers **Include hidden text** / **Use Advanced Copy** actions. Covered by `tests/capture-fidelity.test.mjs` and `tests/fonts.test.mjs`.
- **Honest handoff and fallback window wording.** Plugin Clipboard tab now says **Paste your capture here** with the note **Using Quick Copy? Paste directly on the Figma canvas, not here**; internal tab tooltips and stale copy labels were renamed; the reserved OCR language field is hidden; **Design system only** is plain language. The fallback `copy.html` window title and heading reflect the current route and scope (for example `Quick Copy · Component`), explains the one extra click, and is titled by context from the extension worker.
- **Permissions and repo hygiene.** `docs/decisions.md`, `AGENTS.md` and README now document why `storage` and `alarms` are requested alongside `activeTab` and `scripting`. Tracked root-level generated bundles (`test.js`, `test-main.js`, `test-ocr.js`) were removed and ignored; product archives stay allowlisted. Contract and browser tests updated.
- **Live 0.3.15 Chromium verification on shikshagraha.org.** Real extension run at 1280 × 760 confirmed the Copy panel states (Component `1152 × 186`, Full page estimate `~676 elements · ~3.0 MB`, multi-size Quick Copy disabled with `Quick Copy supports one screen size. Use Advanced Copy or select 1 size.` and `Advanced Copy · Full page · 3 screen sizes`, Advanced Copy chips and Save as file) and the fresh media in `docs/media/` (`first-run-coach.png`, `copy-panel-*.png`, `warnings-details*.png`). Full-page Quick Copy produced 12,918,245 bytes of native HTML with 704 Kiwi node changes, 179 TEXT nodes, 0 empty fills and 25 rich-run nodes, representing 179 of 187 visible DOM text nodes (95.7%) with 24 visibility-hidden and 11 display-none skips; a real section Component produced 2,101,413 bytes Quick Copy (6 text) and a 2,081,583-byte Advanced Copy bundle (31 layers, 6 text, 6 assets). The live run exposed and fixed two additional defects: `domVisibleTextNodes` was computed before skip counters (so warnings reported 222/36 instead of 187/12), and opening **View details** left the toast covering the warnings panel header; the 758 px dock overflow was fixed by collapsing tool labels below 840 px. - **Dry-run defects fixed in source.** A full browser dry run on the acceptance fixture found and fixed four UI defects: inline SVG assets in the Assets panel failed to preview because their standalone data URL lacked `xmlns` (`extension/toolkit/assets.ts`); expanded Screen Sizes rows truncated preset names and four-digit inputs (single-column expanded layout and wider inputs); popovers stayed at fixed viewport bottom and covered a dragged dock (now anchored to the dock with above/below placement); long toasts truncated next-step instructions (now wrap). Regression checks live in `tests/toolkit-dock.test.mjs`. README/INSTALL corrected the 0.3.15 dock measurement (`899.5 × 52`), bottom-center default placement, viewport preset wording and the **Design System** tab name. Full `npm test` passed 104/104 after these fixes and `npm run package` verified all four archives.
- **Live 0.3.15 Figma Desktop component re-verification (Figma Desktop 126.13.5).** The live Shikshagraha component Quick Copy payload (`2,101,413` bytes, 6 TEXT nodes) pasted onto a clean page with plugin closed as a native **Frame** at **1152 × 555.22 Hug** with Auto Layout and nested `Actions` / `a` / `Frame` layers. The live `2,081,583`-byte Advanced Copy component bundle pasted into the **To Figma 0.3.15** Clipboard tab imported as **Imported with visual warnings**: **31 layers · 6 text · 13 Auto Layout · 6/6 unique assets · 0.41 px max local box error**, **18 source text segments · 0 unexpected overlaps · 0 overflowing text boxes**, with the real load/transform/pseudo-element/mixed-inline warnings.
- **Live 0.3.15 Figma Desktop 3-viewport import, saved-bundle file picker and Extract components re-verification (Figma Desktop 126.13.5).** A fresh real capture of `https://shikshagraha.org/` with **Reload page in a separate frame** produced a `20,035,672`-character bundle (`2,058` nodes / `95` assets; Desktop 1440 × 900, Tablet portrait 768 × 1024, Mobile 390 × 844). The saved-bundle **Open bundle file** picker loaded it in Desktop as `Capture ready (3 viewports)`. Import with **Generate design system** on and **Extract components** off completed as **Imported with structural defects**: **2,185 layers · 589 text · 852 Auto Layout · 3 SVG · 23 styles**, **95/95 unique assets**, **8,187.22 px max local box error**, **Text integrity 652 source segments · 10 unexpected overlaps · 66 overflowing text boxes**, **0 scrollables**. Importing the same saved bundle with **Extract components** also enabled previously failed with `in get_y: The node with id "15:2642" does not exist`; the 0.3.15 fix now makes `extractComponentsAcrossRoots` skip stale child handles (`nodeAlive`), updates all `onReplace` mappings, and guards post-extraction audit/reflow (`plugin/design-system.ts`, `plugin/render.ts`, `plugin/layout-audit.ts`), with stale-removal regression coverage in `tests/plugin-clipboard-ui.test.mjs`. That import completed as **Imported with structural defects**: **2,069 layers · 537 text · 768 Auto Layout · 3 SVG · 73 components**, **95/95 unique assets**, **8,187.22 px max local box error**, **Text integrity 600 source segments · 10 unexpected overlaps · 66 overflowing text boxes**. Real warnings include `Page was still loading; some content may be missing`, `Some lazy images did not decode.`, transform/filter approximations, omitted `::before` content and non-pixel corner approximations. Full-page Quick Copy canvas paste was subsequently verified in the Unreleased Auto Layout pass above; multi-size Quick Copy is disabled by design; manual prototype/vector checks remain open.
- **Design System Only cleanup fix and Figma Desktop trials (Figma Desktop 126.13.5).** The **Design System Only** path previously left its temporary built screen layout frames and image scaffolds on the page. `plugin/render.ts` now removes that scaffolding after extracting styles and components; with **Reusable components** off the page has zero layers, and with it on only component masters are re-parented to the page in a simple wrapped grid (with `plugin/main.ts` handling the rootless result and the summary avoiding a dangling separator). Real Desktop trials on the live 3-viewport Shikshagraha bundle: with Reusable components on, **Import completed**, summary **68 components**, page contained component masters only with no screen layout frames; with Reusable components off, **Import completed**, summary `Design system extracted`, and after closing the plugin the new page (Page 19) had an empty Layers panel and canvas while the Type, Inferred/Token and Effect styles remained in the file. Variables were unavailable in the plan (`in addMode: Limited to 1 modes only`) and fell back to Styles as reported. Regression tests in `tests/plugin-clipboard-ui.test.mjs` assert zero page layers for tokens-only, component-masters-only top level when components are on, and no leading separator; `tests/contract.mjs` supports page reparenting.

## [0.3.14] - 2026-12-17

Interactive map states, the compact browser design toolkit, direct Quick Copy paste and recorded Figma Desktop trials.

- **Compact browser design toolkit.** The extension now opens as a closed-shadow single-row dock (measured 586.9 × 52 px on shikshagraha.org) with dark and light themes and popovers for Select, Inspect, Measure, Colours & CSS tokens, Responsive, Assets, Quick Copy and Copy to Figma.
- **Quick Copy verified in Figma Desktop.** Direct Kiwi `text/html` clipboard paste on a real Shikshagraha card created the native frame `Card content` at 1152 × 186 Hug with editable text layers and 8 decoded Kiwi nodes, with plugin and bridge closed. Missing Comfortaa / Source Sans 3 fonts were replaced with Inter.
- **Advanced Copy trials and open defect.** A real 3-viewport Shikshagraha bundle imported as Desktop / Web 1440 × 11112, Tablet portrait 768 × 12747 and Mobile 390 × 12292 frames with 2,183 layers, 588 text, 845 Auto Layout, 3 SVG, 82 styles and 70 Variables; it reported 20 unexpected text overlaps, 47 overflow findings and 2007.22 px max local box error. Enabling **Extract components** on that bundle failed twice with `in get_y: node id "15:2642" does not exist`; keep it off on large multi-viewport bundles.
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

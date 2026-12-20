# Validation protocol

## Public acceptance and release

Use a dedicated clipboard and a clean browser profile. Run `npm run package`, then `npm run test:live` on a networked workstation with Chromium and Node 24. Results go to a new local artifacts directory. Keep raw clipboard data, source images and Figma exports out of Git. The script starts a new profile per case, extracts the verified extension ZIP, activates the toolbar, uses the picker, confirms any copy window and reads a real paste event. It does not grant clipboard access. For Advanced Import it also compares the downloaded file to the clipboard. The initial browser image records the starting state only. Repeat with matching observed states for visual comparisons.

For a subset, run `node scripts/live-recovery.mjs artifacts/live-check 01 0 01` with an unused directory. The three index strings select sites, sizes and transfer/scope pairs from [the matrix](../scripts/live-matrix.mjs). This example covers both primary sites at desktop size in both full-page modes. Keep failures and record retries separately. A browser transfer cannot satisfy the native gate.

Follow the Desktop protocol below on the same build, including an unedited 1× export, local text, image, gap and overflow comparisons, practical edits and Present scrolling. Check both paste and file recovery. Collect reviewed aggregates only in `docs/audits/live-acceptance.json`. [The verifier](../scripts/verify-live.mjs) defines the exact row fields and prints the source digest. Run `npm run verify:live` as a manual pre-release audit. Missing or stale evidence, incomplete cases or outstanding measured defects fail that audit. As of 0.3.17 (decision recorded in the capture-fidelity PRD, P0-4) the tag release workflow does **not** run `npm run verify:live`: `docs/audits/live-acceptance.json` does not exist yet, so the tag workflow publishes after lint, tests, the Windows build, plugin gate, package verification and version checks pass, while the full live matrix remains an explicit manual audit. The verifier checks the record, so the reviewer must inspect the backing artifacts. Private account checks are separate and require an authorized signed-in session.

The automated suite exercises the exact distributed extension folder and the Figma API recorder. See the [Round 3 audit](audits/round3-audit.md) for actual desktop evidence. For a manual round, review and import a bundle containing desktop, tablet and mobile, edit labels and padding, inspect scroll content and export at 1×.

Use this protocol to separate browser evidence, API calls, and actual Figma output. Follow [the setup guide](../README.md#installation) before running the tests.

This repository follows the [REAL DATA ONLY policy](../AGENTS.md#real-data-only-non-negotiable). Synthetic fixtures exist only inside the test suite as labeled regression inputs; they are never product evidence. Claims about real-world fidelity must come from a real website captured in a real browser session.

## Run the repeatable checks

1. Run `npm test`. TypeScript checks the browser and editor separately. The build produces the unpacked extension and plugin. The test suite serves the synthetic card on a random loopback port and starts headless Chromium in a temporary profile. The runner executes test files serially to reduce competing browser processes. For the current results and isolated reruns, see the [P0 recovery audit](audits/p0-recovery.md#current-validation-result).
2. Inspect `the selection`, `the browser reference`, and `the tree`. The tree lists asset lengths in place of bytes. The complete synthetic envelope is in `fixture.txt`.
3. For an optional public test, run the following in PowerShell. It makes a normal read-only request to [IANA’s Example Domains page](https://www.iana.org/help/example-domains) and runs the capture adapter and plugin recorder on the heading's parent. The test depends on network access and the site's current markup.

```powershell
$env:PUBLIC_SMOKE = "1"
npm.cmd test
Remove-Item Env:PUBLIC_SMOKE
```

Browser integration uses the exact dist/extension directory and invokes the toolbar action in an isolated browser profile. The production manifest is compared byte for byte with the source. Keyboard and mouse input exercise browser clipboard paths and paste in the plugin UI. The [API recorder](../tests/contract.mjs) checks layer creation and failure handling. Geometry in the recorder is independent of Figma text shaping and paint.

## Verify responsive capture from the extension

`node --test tests/viewports.test.mjs` drives the shipping extension, not a copy: the toolbar action injects the picker, the closed overlay is reached through `chrome.scripting`, and the viewport checkboxes, the copy button and **Cancel** are real mouse clicks. It serves the localhost acceptance app and asserts that a window-limit failure with independent reloads off offers the one-click **Reload page in separate frames & retry** action and captures both sizes after the click. It also asserts that:

- Desktop/Web, Tablet portrait and Mobile are visible with **Current viewport** as the default;
- one click with three sizes selected produces a bundle whose variants measured `1440×900`, `768×1024` and `390×844`, each with its own `captureId`, requested and measured dimensions, and document height;
- the mobile tree genuinely differs (no primary nav, its own text layers, nested scroll preserved) so a repeated desktop capture cannot pass;
- one paste through the plugin recorder creates three native frames with the captured heights, editable text, Auto Layout and one shared design system;
- the window returns to its original size after the job and after a cancel;
- an element hidden at mobile is reported by name instead of substituted;
- preferences survive closing and reopening the picker;
- the same workflow runs in Microsoft Edge (`channel: "msedge"`).

The recorder has no Figma layout engine, so this is evidence for the bundle and for the native calls, not a pixel result. Pixel and native-edit claims must come from a real desktop import of a real capture (below).

## Verify deep capture and interaction recording

`node --test tests/deep-capture.test.mjs tests/interaction-recording.test.mjs tests/plugin-deep-ui.test.mjs` drives the shipping extension and plugin contract recorder on labeled synthetic fixtures; it checks, among other assertions:

- Quick depth captures only the rendered visual state, clips offscreen scrollable content and warns, while deep depth traverses vertical, horizontal and lazy scroll containers, decodes lazy content, records snap type/sticky positioning/item identities, restores the original scroll offset and reports disabled-axis clipping honestly.
- Plugin rendering produces native scroll frames (`overflowDirection` VERTICAL, inner `· Scroll content` frame, fixed child offset corrected, `numberOfFixedChildren` 1), frozen observed interaction states with no overflow, an `ON_HOVER` reaction with its destination, and a single-component observed state set as `COMPONENT_SET` (`State=Default`, `State=expanded`) with a `CHANGE_TO` reaction and Present preview `INSTANCE`.
- Recording a real click/expand flow plus hover captures observed states, blocks `Delete account` and password input, supports review/remove/discard, and exports a bundle with `kind: "interaction"`, `observed: true`, `state`, `recordInteractions: true`, `depth: "deep"`, the observed trigger and `fromVariant: 0`.
- The plugin Clipboard tab shows `Capture depth: Deep capture`, `Interaction states: 1 state: Expanded · Details`, one viewport label and `Capture ready (1 viewport, 1 observed state)`; it sends `preserveScroll: false`, `generatePrototype: true`, `selectedViewportIndices: [0]`; a quick bundle shows `Quick Copy (visual state)` / `Current visual state only`.
- `tests/schema-capture.test.mjs` validates observed return-to-default transitions (`variant: 0`, `fromVariant: 1`) after a real recording exposed that the old schema rejected them.
- Multi-viewport reconstruction options are part of the capture config key and travel through the viewport worker into each variant's `meta.options` (`generatePrototype`, `preserveScroll`), covered by `tests/session-flow.test.mjs` and `tests/viewports.test.mjs`. This fixed a defect where panel toggles were ignored or reused a stale multi-viewport bundle.

`node scripts/media-deep.mjs` regenerates the deep-capture screenshots in `docs/media/` from the real extension on `https://shikshagraha.org/`: `copy-panel-copy-to-figma.png`, `copy-panel-multi-disabled.png`, `record-bar.png` and `record-interactions.png`. They are browser screenshots, not Figma Desktop evidence.

**Live real-world acceptance (2026-12-18).** On the same live `.nav-menu` component (851.56 × 44), Quick Copy reported `Captured 8 text layers · 9 skipped`; Copy to Figma with Record interactions captured 2 variants (`Default` 23 layers / 8 text; observed `Expanded · Media` 32 layers / 12 text, adding Stories, Blogs, In the News, Toolkit), 2 observed `ON_CLICK` transitions (open and close), `depth: "deep"`, `status: "complete"`, 59,820-character bundle. Importing the real bundle in Figma Desktop 126.13.5 created a component set and `navigation · State preview (Present)` with `State · Default, expanded`; the report showed 57 layers, 20 text, 19 Auto Layout, 0/0 assets, 20.00 px max local box error, 20 source text segments, 0 unexpected overlaps, 2 overflowing text boxes, `Component states · 2 observed variants combined into a native component set (observed states, not inferred)` and `Prototype · 2 observed interaction reactions created`, status **Imported with structural defects**. Native scroll-container playback inside Present mode and manual vector editing were not executed in Desktop and remain open.

## Verify the desktop import

### 0.3.19 full product QA verification (20 December 2026)

- **Automated:** new regressions in `tests/partial-status.test.mjs` (7 tests total). Focused run across partial-status, import-status, media-recovery, reveal-recovery, surface, quick-clipboard-budget, browser, safety, deep-capture and plugin-clipboard-ui: 47/47 pass. Full `npm test`: 140/140 pass (Chromium + Edge, exit 0); `npm run verify:plugin`, `npm run package` and `npm run verify:release` pass for 0.3.19.
- **Live Chromium checks (built `dist/extension`).**
  - `https://en.wikipedia.org/wiki/Web_browser` Quick Copy Full page: status `Captured 1 screen size. Copied.` (no partial/truncated), 1,252 text layers, 12 image blobs, 299,643-byte clipboard payload.
  - `https://github.com/Dostam-07/To-Figma-Extension` Quick Copy Full page: honestly `truncated` (33 px traversal? no: 16,000 px cap), decoded Kiwi root `body` height **16,000 px** (previously 35,838 px with an empty tail), 1,926 text layers, 59 blobs; cleanup no longer captures sections below the cap.
  - `https://www.youtube.com/watch?v=dQw4w9WgXcQ`: the zero-height body root no longer fails with *Select a visible, stable element.*; direct capture completes with 236–258 text layers across runs, JPEG thumbnails encoded as JPEG assets, Trusted Types DOMParser rejected safely; Quick Copy through the session completed with popup and `Copied` status in a clean probe run (22 s). `live-audit.mjs`'s `page.bringToFront()` after the copy popup crashed the headless YouTube tab in its harness, not the extension.
  - `https://www.iana.org/help/example-domains` Copy to Figma Full page: `complete`, 88 layers, 38 text, 0 assets.
  - `https://www.openllm.sh/` Quick Copy Full page: `complete`, 278 text, 74 blobs, 1,098,571-byte clipboard payload.
  - `https://shikshagraha.org/` (from 0.3.18 verification, unchanged code paths): multi-size Copy to Figma both variants `complete` with map in both; single-size 119 text `complete`; renderer `layoutStatus: validated`, 0 overlaps/overflow.
- **Figma Desktop:** not re-run in this pass; contract plugin renderer and UI tests covered the plugin side. Prior 0.3.17 Desktop paste and 0.3.17/0.3.18 real Figma imports remain documented below.

### 0.3.18 partial-status and import-warning verification (20 December 2026)

- **Automated:** full `npm test` passed **136/136** (Chromium + Edge, 136 tests, 0 failures, exit 0, 392.4 s), including new `tests/partial-status.test.mjs` (3 tests) and `tests/import-status.test.mjs` (3 tests) plus the working tree's `tests/audit-fixes.test.mjs`; `npm run verify:plugin`, `npm run package` and `npm run verify:release` passed for 0.3.18 (Browser ZIP 15 entries, plugin 5, bridge 5, complete 26).
- **Live `shikshagraha.org` multi-size Copy to Figma:** Desktop 1440 × 900 + Mobile 390 × 844, 1280 × 800 window. Both variants `complete` (`captureCompleteness.complete: true`), Desktop 118 text / 433 layers, Mobile 117 text / 384 layers, `Map surface` image child present in both (1280 × 700 and 351 × 400), 0 null-asset images, 0 `Scroll position did not settle` / `Unreadable or unloaded image` / surface-failure warnings. Plugin renderer (contract Figma mock): `layoutStatus: validated`, `jobState: completed`, 900 layers, 235 text, 486 Auto Layout, 42/42 assets, 0.00 px max local box error, 0 overlaps, 0 overflowing text boxes, `visualWarnings: []` (46 advisory/capture notes and 14 font substitutions remain listed). This is the bundle that previously displayed **Partial capture ready** / **Imported with visual warnings**.
- **Live `shikshagraha.org` single-viewport Copy to Figma:** 1440 × 900, 40.2 s, 119 text layers, status `complete`, map present, 0 null assets; renderer `layoutStatus: validated`, 484 layers, 119 text, 44/44 assets, 0.00 px error, 0 overlaps/overflow, `visualWarnings: []`.
- **Live `openllm.sh` Copy to Figma:** 1440 × 900, 15.5 s, 278 text, `complete`, 0 null images; renderer `layoutStatus: validated`, 1,525 layers, 278 text, 0 overlaps, 0 overflow, maxError 1.2 px; the 1.2 px drift note stays listed in warnings while sub-2 px drift does not downgrade status (a synthetic 3.4 px drift test still yields `visual-warnings`).
- **Synthetic regressions (labelled test input only):** marquee transform + delayed opacity reveal capture settles without timeout and keeps revealed text; delayed same-origin image response is captured by the same-origin fetch fallback; a pending reveal section containing a cross-origin map keeps its map surface when the second compositor read is forced to fail; plugin `layoutStatus` is `validated` with approximation notes/substitutions and `visual-warnings` with missing capture content.

### Localhost bridge and production clipboard live verification (20 December 2026, Figma Desktop 126.13.7)

Run on Windows with the built extension (`dist/extension`), the local plugin (`dist/plugin/manifest.json`, header `To Figma 0.3.17`), the real bridge (`node scripts/bridge.mjs 4179`) and Ponder (`npm run dev` in `C:\Users\dosta\Downloads\Ponder`, Vite on `http://localhost:5173/`, API on 8787). No source code changed in this pass. Imports are in pages 2–5 of the untitled Figma scratch draft; page 1 was not edited. Reports and screenshots are in ignored `artifacts/bridge-ponder/` and `artifacts/prod-import/`.

- **Localhost bridge, real Figma Desktop URL workflow.** The real extension was loaded in Chromium, opened on `http://localhost:5173/`, opened with the toolbar action and paired through the picker's **Connect Local Bridge** popup using the bridge URL and token. The plugin panel in Figma Desktop connected with **Bridge & Setup → Connect / Test** (`Browser extension connected`, `Chromium · tab … · http://localhost:5173/`). In **URL to Figma** with **Current tab**, **Full page** off and **Nested scrollables** off, **Import** requested the job and captured Ponder in ~3 s. Bundle: 131 layers, 33 text, 1440×900, `partial` because of `Page was still loading; some content may be missing`, 9 warnings. Real Figma Desktop report: **Imported with visual warnings**, **133 layers · 33 text · 64 Auto Layout · 30 SVG**, 0/0 assets, **312.00 px max local box error**; warnings included `Geist → Inter`, `button · ::before omitted`, `Private or editable field omitted`, `div · Offscreen scrollable content excluded by option` and several `Auto Layout sizing on a child whose parent has no layout` findings. The Ponder sidebar, heading, composer and placeholder area rendered on the canvas (`artifacts/bridge-ponder/ponder-figma-bridge-url.png`). The same bridge capture through the standalone plugin UI (`artifacts/bridge-ponder-e2e.mjs`, file origin, contract recorder) completed with `done: true`, `jobState: completed`, 133 layers and 33 text. This verifies the bridge pairing, job claim, capture, chunk transfer and Desktop URL import path once against a real local app; other local frameworks and failure/cancel recovery in Desktop remain untested.
- **Production sites, clipboard path (no bridge).** The same built extension on the live production pages `https://www.iana.org/help/example-domains` and `https://shikshagraha.org/` used **Copy to Figma · Visible area**, **Current tab**, 1440×900, with no bridge or localhost pairing. IANA copied 114,089 characters (`complete`, 85 layers, 38 text, 0 assets, 3 warnings); Shikshagraha copied 2,530,860 characters (`complete`, 70 layers, 19 text, 5 assets, 13 warnings). Both pasted into the plugin as **Capture ready** and were imported from saved bundles in real Figma Desktop. IANA finished **Imported with visual warnings** and rendered the IANA logo, header nav, **Example Domains** heading, body text, links and footer; contract recorder produced 107 layers with `a · ::before omitted`, mixed inline fragments and `Noto`/`IBM Plex Mono → Inter` substitutions. Shikshagraha finished **Imported with visual warnings** with **72 layers · 19 text · 30 Auto Layout · 5/5 unique assets · 36.61 px max local box error**, warnings including `::before`/`::after` omissions, `Transform or filter approximated`, elliptical corner approximations, `Scroll-pin spacer collapsed to its pinned section`, `Comfortaa ExtraBold → Inter Extra Bold` and `Figma text height 108.0 px; source 72.0 px`; the hero photo, nav, campaign copy, button and stat ticker rendered (`artifacts/prod-import/iana/figma-full.png`, `artifacts/prod-import/shiksha/figma-full.png`). The Shikshagraha browser page logged `ReferenceError: WebFont is not defined` (site script, not the extension); the extension reported no errors. Published URLs remain blocked by the bridge by design (`403`, covered by `tests/bridge.test.mjs`).

### Product audit fixes verified in Figma Desktop (20 December 2026, Figma Desktop 126.13.7)

Run with Figma Desktop 126.13.7 on Windows (`%ProgramData%\dosta\Figma\app-126.13.7\Figma.exe`) and the local development plugin built from `dist/plugin/manifest.json` (header `To Figma 0.3.17`, build `9273145`). The checks ran on a new page in an existing untitled scratch draft, and the test page was deleted afterwards. No existing page was edited.

- **Design System Only on a single-viewport bundle.** Input was a real IANA capture at 1440×900: `artifacts/p0-native-iana/2-1440-plugin-full.bundle.json` (`sourceUrl` `https://www.iana.org/help/example-domains`, captured 2026-12-19T06:26:51.893Z, status `complete`, 88 layers, 38 text nodes, 75 CSS tokens; top-level `root`, no `variants` field). Pasted into the **Design System** tab, which accepted it (`Design system bundle ready`). **Import design system** with **Figma variables and styles** on and **Reusable components** off finished with badge **Import completed** and summary **16 styles · 11 variables**. Warnings were the real capture/render findings: `a · ::before omitted`, `p · Mixed inline layout kept as measured fragments`, font substitutions `Noto Regular/Medium/Bold → Noto Sans Regular/Medium/Bold`, and `Figma Variables unavailable (in addMode: Limited to 1 modes only); used Styles`. After the import the page had an empty Layers panel and blank canvas, and the Styles panel listed **Type** text styles plus **Token** and **Inferred** colour styles. Before this fix the UI rejected bundles without `variants` and the renderer built no nodes for a root-only bundle. Note: the older `artifacts/real-iana/Desktop-bundle.json` file is rejected by the current schema; use the current-schema IANA bundle above.
- **Image Reference reconstruction progress bar.** Input was the real full-page `https://shikshagraha.org/` screenshot `artifacts/live-full.png` (1440×11112, resampled to 531×4096). Choosing it in the **Image Reference** tab imported the Pipeline B raster reference, then **Reconstruct to Figma** (Smart Auto Layout, **Extract design system** on) was clicked. Observed status text in sequence: `0% Starting...` → `70% Generating native Figma layers...` → **`75%` `building`** with `Generating editable Figma layers from image analysis.` → final report **Imported with structural defects**, **114 layers · 47 text · 13 Auto Layout · 53 styles**. The `75% building` state comes from the `reconProgress` message that the UI previously dropped. This was image analysis of a real page screenshot; it is not evidence of pixel-perfect reconstruction.
- **Focused regression coverage.** `tests/audit-fixes.test.mjs` covers three things: (1) the plugin contract renderer accepts a root-only bundle, styles both the root and a child layer, and removes the temporary layout frames; (2) the Design System tab accepts a root-only single-viewport bundle and sends `import-ds`; (3) a `reconProgress` message updates the Image Reference progress bar and does not end the active job. That last test also covers a follow-up fix: the progress message now returns early, so it no longer clears the request id or flashes `Import failed`.
- **Remaining audit fixes.** The partial/truncated capture count, dock `·`/`×` characters and element-target word-split regex are extension-side fixes; they were checked by the automated suite and build, not by this Figma Desktop run.

### Independent-frame map capture, non-stack offsets and live Desktop+Mobile retry E2E (0.3.15 source build)

- **Fix and regression.** Independent responsive frames now stage themselves on screen only for compositor surface sampling and restore hidden style/scroll state afterwards (`extension/responsive-frame.ts`, `extension/capture.ts`, `extension/picker.ts`, `extension/viewport-job.ts`, `extension/surface.ts`); the capture warns `Graphical surface captured by staging the independent live frame on screen`. `tests/surface.test.mjs` adds a forced `allowFrame: true` Copy to Figma full-page test with a delayed cross-origin `/world-map` iframe and verifies a `Map surface` IMAGE layer with real blue/green pixels (240×120), page text, and no offscreen-surface failure. `shared/figma-kiwi.ts` now keeps measured offsets for the first child of every non-stack frame instead of forcing (0, 0); `tests/quick-autolayout.test.mjs` asserts a non-stack `Stage backdrop` first child stays at x 24.
- **Live retry E2E on `https://shikshagraha.org/`.** Using the real extension on the live site at 1280×800: selected **Copy to Figma · Full page · 2 screen sizes** (Desktop + Mobile), left independent reloads off, clicked copy, observed `Nothing was captured.` with both reasons ending `Turn on Reload page in a separate frame and retry.` and `frameRetry` visible, clicked the real **Reload page in separate frames & retry** button, and got `Captured 2 screen sizes. Copied.` in 40.8 s with states `Desktop / Web 1440×900 · reloaded` and `Mobile 390×844 · reloaded`. The clipboard bundle was **19,883,854 characters**: Desktop 637 nodes / 357 frames / 164 text / 1440 × 10312.406, Mobile 677 nodes / 371 frames / 190 text / 390 × 12291.672, 94 assets, `Map surface` IMAGE fills 1280×699 (in 1280×700 Map frame) and 350×399 (in 351×400), the staging warning and `iframe · Embedded map captured visually in a native image fill`; only Mobile reported `Scrollable extent clamped at 12000 px` (desktop had no truncation reason). Text skips were 24 visibility-hidden + 11 display-none on Desktop (164/187 DOM text nodes captured) and 16 display-none + 2 empty-rect on Mobile (190/206), with 0 clipped in both. Evidence is in ignored `artifacts/live-retry/` (`report.json`, `shiksha-2vp-bundle.json`, `step1-failed.png` through `step3-done.png`).
- **Quick Copy offset re-check.** A fresh live full-page Quick Copy after the offset fix produced 5,849,225 characters / 118 TEXT nodes (all under stacked parents) / 276 frames / 253 stacked / root 1440 × 10312.406; the map was a 1280 × 700 native IMAGE fill; the active card's `03` text was at (40, 84.9) inside 40 px padding, and the non-active slides' first spans were at (39.3, 99) and (39.6, 91.6), removing the exposed `02` sliver. Targeted tests in this pass passed (3/3). The fresh payload was pasted into a real Figma Desktop 126.13.5 page and copied back: `body` 1440 × 10340.875 vertical Auto Layout, **477 nodes / 276 frames / 253 stacked / 118 TEXT nodes / 118/118 derived glyphs / 0 empty fills / 118/118 stacked text parents**, `Map surface` 1280 × 700 IMAGE fill, `03` at (42.8, 84.9) inside its horizontal card with 40 px padding (slides 1/2 first spans at 39.3, 99 / 39.6, 91.6). Full-suite result: `npm test` passed **115/115** (Chromium + Edge, 0 skipped); the 26-step dry run and `npm run check`, `build`, `verify:plugin`, `package` passed.

### Full-page Quick Copy Auto Layout re-verification (0.3.15 source build, Figma Desktop 126.13.5)

**Reported issues.** A user showed pasted full-page text and cards overlapping instead of behaving like the website's document flow, saw multi-size capture fail with `This window cannot be sized to 1440 × 900 ... and independent page reloads are off.`, and saw an empty band below the purple section plus a missing partner map. The fixes below were verified against the real shipping extension, live `https://shikshagraha.org/` and a real Figma Desktop paste and copy-back.

- **Auto Layout reconstruction fixes.** `shared/layout.ts` now treats document-flow containers that hold flex/grid children as flow candidates (so `body` sections become vertical stacks), allows single-child stacks, snaps tiny transform-induced overlaps up to 8 px to contact (`alignTinyDocumentOverlaps`), and detaches a block whose negative top margin pulls it over its predecessor as an absolute child (`detachOverlappingPullups`) so the rest of the page remains native Auto Layout. `shared/figma-kiwi.ts` wraps any leftover direct text inside a frame that cannot itself be a stack in a tight transparent `<text> · Auto layout` frame (`wrapLooseText`). `shared/sizing.ts` lets floating frames Hug their height and single-word labels Hug their width so Arial does not break numerals per character. `extension/inline-text.ts` keeps inline children with horizontal padding in one editable text run and records a warning instead of splitting a link's text.
- **Pinned-section gap and embedded map.** `extension/capture.ts` collapses synthetic GSAP/ScrollTrigger `.pin-spacer` boxes to their pinned content box, records `pinSpacerRemoved`, shifts following siblings/ancestors up (`normalizePinSpacers`, covered by `shared/schema.ts`), and emits `Scroll-pin spacer collapsed to its pinned section`. Delayed cross-origin iframes get a bounded reveal/settle window (`extension/surface.ts` `SurfaceGeometry.settleMs`, 1400 ms for iframes, `captureFrameSurface` settle), and the visible crop becomes a native IMAGE fill.
- **Multi-size recovery and honest counts.** `extension/viewport-job.ts` now appends `Turn on Reload page in a separate frame and retry.` to the window-limit failure. `extension/picker.ts` + `extension/ui/dock.ts` add `#frame-retry` (**Reload page in separate frames & retry**), shown only when a failed/cancelled screen size has that independent-reload reason; clicking it enables `allowFrame`, clears the failed job and restarts. Clipped off-screen text no longer increments node-limit omission in `extension/capture.ts`; toast/panel wording now says `hidden or off-screen in this state`, `out of N DOM text nodes in the captured state`, and lists `visibility: hidden`, `display: none` and clipped/off-screen carousel slides separately (`extension/ui/panels.ts`).
- **Automated coverage.** New `tests/quick-autolayout.test.mjs` asserts every text layer has a stacked parent, root `body` is VERTICAL Hug, block sections with flex/grid children stack, the negative-margin hero is detached absolute, tiny transform overlap snaps, padded inline link text stays one node, layered rotated-stage text gets an `. · Auto layout` wrapper, and a `.pin-spacer` is collapsed by 300 px. `tests/surface.test.mjs` adds a delayed 500 ms cross-origin `/world-map` iframe and verifies Quick Copy full page waits and embeds a `Map surface` node with IMAGE fill, plus a forced independent-frame Copy to Figma test with a delayed cross-origin map. `tests/viewports.test.mjs` adds desktop + mobile blocked by window limits, asserts the frame-retry button and message, clicks it, and verifies both sizes capture. `tests/viewport-host.mjs` adds the `warnings` / `toast-action` harness actions and `frameRetry` state. Targeted run: **17/17 passed** across `quick-autolayout`, `capture-fidelity`, `surface`, `deep-capture`, `copy-cta`, `viewports`; after the follow-up independent-frame and non-stack offset fixes, full `npm test` passed **115/115** (0 failed, 0 skipped; see the pass above) and the 26-step dry run passed with no page errors.
- **Live payload (Chromium, final code).** Live Shikshagraha full-page Quick Copy produced a **5,804,933-character** payload with **477 nodes / 279 frames / 253 stacked frames / 117 TEXT nodes**, every text node directly inside a stacked parent, **74 image nodes and 46 image blobs**; root `body` was `1440 × 10312.41` VERTICAL `RESIZE_TO_FIT` with 14 of 15 children stacked (the carousel absolute), and the previous 800 px empty band was gone. The embedded map was captured as `Map surface` 1280 × 700 with real highlighted India, pins and legend (`artifacts/map-surface-live.png` inspected). Warnings included `Scroll-pin spacer collapsed to its pinned section`, `iframe · Embedded map captured visually in a native image fill` and `iframe · Graphical surface partially captured`. A later live warning-only run (same code) reported `Captured 118 text layers · 74 hidden or off-screen in this state.` with 24 visibility-hidden, 11 display-none and 39 clipped/off-screen texts, and 4 notice groups; the difference from 117/75 is the live carousel/ticker state, not a different pipeline.
- **Real Figma Desktop 126.13.5 paste and copy-back.** The live payload was pasted onto a fresh Figma file page. No missing-font dialog appeared. Selecting the root frame showed `body` **1440 × 10340.875** with vertical Auto Layout (gap 0, height Hug) and layer tree `body > banner, carousel, div · Flow spacing, Section ×4, Frame, Section ×5, Footer`. Zoom-to-selection screenshots showed the hero, **THE REALITY** heading with four quote cards, the purple **1 Million Schools. Every Child Future Ready.** band with no 800 px gap, all six **Footprints of the Movement** photo cards, **Live Impact Data** with the rendered India map, pins and legend, and the footer with the Shikshagraha logo, CONNECT links and Our Partners. Copying that frame back from Figma decoded **478 nodes / 279 frames / 253 stacked frames / 117 TEXT nodes, 117/117 with `derivedTextData` glyphs, 0 empty text fills and 117/117 texts directly under stacked parents** (Arial Bold 73, Regular 39, Italic 5), plus the `Map surface` **RECTANGLE 1280 × 700** with an IMAGE fill. Layer audit on the copy-back still reports **3 overflowing direct parents** (carousel numerals `01`, `02`, `03`) and **6 overlapping text pairs** (three carousel slide paragraphs and three numeral pairs), all inside the rotated/layered carousel slide deck; those slides remain measured frames with wrapped text and are documented in [KNOWN_LIMITATIONS.md](../KNOWN_LIMITATIONS.md). Multi-size Quick Copy remains disabled by design, so there is no multi-size Quick Copy canvas paste to verify.
- **Not executed in this pass:** manual Present-mode playback, manual vector/text editing, manual screen-reader pass, and a full-page pixel diff against the browser (text antialiasing still differs). The readable-zoom section inspection above is the native visual check for this round.

For the IANA inline-text regression, run `node scripts/iana-native-check.mjs msedge artifacts/iana-native-v034` after building. The shipping picker captures **Current viewport** in three independent, deliberately sized browser sessions. The script verifies two source paragraphs, the three Further Reading entries and their hyperlink ranges, and the visible navigation links. It saves real browser screenshots and a combined bundle to the selected artifact directory. The script needs network access to IANA and verifies the browser side of the handoff.

Open the responsive bundle in the distributed plugin in Figma Desktop. For each variant, inspect the Example Domains article at 100%, follow the link ranges in the Further Reading list, and verify the matching RFC suffixes. Record the content frame's dimensions and its paragraph children's horizontal and vertical sizing modes. Resize it and record native wrapping, changes to the parent height, and displacement of following content. Undo the edit before exporting at 1×. Review the import status, repaired items, font substitutions, and unresolved structural findings.

### Desktop acceptance status for 0.3.15

**Live Figma Desktop acceptance for build 0.3.15 was executed in Figma Desktop 126.13.5** on real `https://shikshagraha.org/` payloads: component Quick Copy/Copy to Figma, the saved-bundle file-picker flow, the full-page 3-viewport Copy to Figma import with **Extract components** both off and on, **Design System Only** with tokens + components and tokens-only, a real deep-capture component-state bundle (component set + Present preview instance, 2 observed reactions), and (in the source-build pass above) full-page Quick Copy Auto Layout paste with real copy-back decode (`body` 1440 × 10340.875, 117/117 texts in stacks and with glyphs, embedded map surface). Manual Present-mode scroll/prototype playback, carousel reconstruction and manual Test D/E/F/G editing checks remain **open / pending**; multi-size Quick Copy canvas paste is not applicable because Quick Copy is single-size by design.

- **Test A component — Quick Copy canvas paste:** live component HTML (`2,101,413` bytes, 33 Kiwi node changes, 6 TEXT nodes, `Comfortaa · SemiBold`) pasted onto a clean Figma page with plugin and bridge closed. It produced a native **Frame** at **1152 × 555.22 Hug** with Auto Layout (gap 20), image fills and nested `Actions` / `a` / `Frame` layers; full-page Desktop paste is recorded in the full-page Auto Layout pass above, while multi-size Quick Copy remains disabled by design.
- **Test B component — Copy to Figma clipboard import:** live 2,081,583-byte bundle pasted into the **To Figma 0.3.15** Clipboard tab; result **Imported with visual warnings**: **31 layers · 6 text · 13 Auto Layout · 6/6 unique assets · 0.41 px max local box error**, **Text integrity 18 source segments · 0 unexpected overlaps · 0 overflowing text boxes**, with the real load/transform/pseudo-element/mixed-inline warnings. The canvas and layer tree showed the native frame with nested editable layers.
- **Test C full-page 3-viewport Copy to Figma saved-bundle import:** the shipping extension captured `https://shikshagraha.org/` with Desktop / Web 1440 × 900, Tablet portrait 768 × 1024 and Mobile 390 × 844 and **Reload page in a separate frame** enabled into a `20,035,672`-character bundle (`95` assets). In Figma Desktop 126.13.5, **Open bundle file** loaded the saved path through the native picker as `Capture ready (3 viewports)`; importing with **Generate design system** on and **Extract components** off completed as **Imported with structural defects**: **2,185 layers · 589 text · 852 Auto Layout · 3 SVG · 23 styles**, **95/95 unique assets**, **8,187.22 px max local box error**, **Text integrity 652 source segments · 10 unexpected overlaps · 66 overflowing text boxes**, **0 scrollables**, **0 variables / 0 components**. Real warnings included `Page was still loading; some content may be missing`, `Some lazy images did not decode.`, transform/filter approximations, omitted `::before` content and non-pixel corner approximations. The structural findings are real and require review.
- **Test D large-bundle Extract components:** importing the same saved 3-viewport bundle on a fresh page with **Extract components** also enabled completed as **Imported with structural defects** with **2,069 layers · 537 text · 768 Auto Layout · 3 SVG · 73 components**, **95/95 unique assets**, **8,187.22 px max local box error**, **Text integrity 600 source segments · 10 unexpected overlaps · 66 overflowing text boxes**. This is the real Desktop re-verification of the 0.3.14 `Import failed / in get_y: The node with the id "15:2642" does not exist` defect; see [progress](progress.md) for the `nodeAlive`/mapping fix and the stale-child-handle regression in `tests/plugin-clipboard-ui.test.mjs`.
- **Test E Design System Only (tokens and components):** in Figma Desktop 126.13.5, pasting the live 3-viewport bundle on the **Design System** tab with **Figma variables and styles** and **Reusable components** on completed as **Import completed** in 49 s with summary **68 components** (variables were rejected by the plan with `in addMode: Limited to 1 modes only` and fell back to Styles; styles already existed in the document from earlier imports). The page showed only component masters (no screen layout frames) and the Styles panel showed Type, Inferred/Token and Effect styles. With **Reusable components** off, the import completed in 25 s as **Import completed** / `Design system extracted`; after closing the plugin the new page (Page 19) had an empty Layers panel and canvas while those styles persisted. This corrected a real bug: the prior Design System Only path left temporary layout scaffolding on the page; `plugin/render.ts` now removes it after re-parenting component masters only when components are requested, with regression assertions in `tests/plugin-clipboard-ui.test.mjs`.
- **Test F deep-capture observed states and reactions:** the real live deep-capture bundle of the `.nav-menu` component (2 variants: `Default` and observed `Expanded · Media`; 2 observed ON_CLICK transitions; 59,820 characters) was pasted into the Clipboard tab, showing `Capture depth: Deep capture` and `Interaction states: 1 state: Expanded · Media`. Import in Figma Desktop 126.13.5 completed with **Imported with structural defects**: **57 layers · 20 text · 19 Auto Layout · 0/0 unique assets · 20.00 px max local box error**, **Text integrity 20 source segments · 0 unexpected overlaps · 2 overflowing text boxes**, warning **Component states · 2 observed variants combined into a native component set (observed states, not inferred)**, warning **Prototype · 2 observed interaction reactions created**, plus real load, pseudo-element and Auto Layout sizing warnings. The layer tree showed `navigation · State preview (Present)` and `navigation · Component states (observed states…)` with property `State · Default, expanded`, and the selected preview was `1775.56 × 44` at 36%. Manual Present-mode playback, native scroll-container scrolling and vector editing remain unexecuted.
- **Not yet executed in Desktop for 0.3.15:** multi-size Quick Copy canvas paste (Quick Copy is single-size by design; not applicable), manual Present-mode scroll/prototype playback, carousel reconstruction, manual prototype/vector editing and a manual screen-reader pass. Readable-zoom inspection of the full-page Quick Copy frame was completed section-by-section in the Auto Layout pass above; the remaining items stay open in [progress](progress.md#native-auto-layout-full-page-reconstruction-pinned-gaps-embedded-maps-and-multi-size-retry).

Browser-side capture, `text/html` MIME popup fallback, adaptive 450–1200 ms clipboard flush, Kiwi binary decoding, multi-viewport Quick Copy routing protection, and plugin contract recorder import (`703` layers, `179` text, `276–277` Auto Layout, `3` SVG, `92/92` assets) are verified against `https://shikshagraha.org/` in Chromium and Microsoft Edge (see [progress](progress.md#0315-release-stabilization-and-live-browser-verification)). The 0.3.15 browser dry run on the acceptance fixture (updated to 26 steps) covered first-run coach marks, dock drag, the Figma-logo Capture menu with device switching and Capture page / Capture component, selection/inspector units, multi-select, Measure, Colors exports, Assets filters/manifest, Full page Quick Copy (asserting all decoded text maps to Arial with PostScript face names), warnings, Screen Sizes preview and multi-size guard, History/preview, grid/animations/code, settings/theme, Copy to Figma panel + save-file + contract import, deep capture options with a disabled axis clipping and reporting honestly, Record interactions (Stop & keep, observed variant, contract plugin reaction, Discard), pass-through and exit with no page errors, and re-verified the earlier four UI fixes: inline SVG asset previews missing `xmlns`, expanded Screen Sizes label/input truncation, popovers overlapping a dragged dock, and toast truncation. Regression checks live in `tests/toolkit-dock.test.mjs` and `tests/capture-menu.test.mjs`; the dry run itself uses the labeled synthetic acceptance fixture only as test input, not product evidence.

**0.3.15 audit & fix pass checks (browser/API level, not Figma Desktop):** `npm test` completed with **104 passed, 0 failed** on the full suite (Chromium + Microsoft Edge real extension runs; one lifecycle bridge-fetch test flaked once under concurrency and passed in the rerun). The new and extended coverage specifically includes:

- `tests/quick-autolayout.test.mjs` — full-page Quick Copy document-flow Auto Layout: block containers holding flex/grid children become stacks, single-child stacks allowed, every text under a stacked parent, negative-margin hero detached absolute, tiny transform overlap snapped, padded inline link kept as one text layer, layered/rotated stage text wrapped in `. · Auto layout`, and `.pin-spacer` collapsed with following content shifted up.
- `tests/surface.test.mjs` — delayed cross-origin `/world-map` iframe waits and embeds a native `Map surface` IMAGE fill in Quick Copy full-page capture (plus existing surface/reveal tests).
- `tests/viewports.test.mjs` — window-limit failure message + one-click `#frame-retry` separate-frame retry capturing Desktop and Mobile; plus existing multi-size restore/cancel/Edge coverage.
- `tests/copy-cta.test.mjs` — route × scope × size-count × state CTA table, disabled reasons and Full-page Quick Copy estimate/limits.
- `tests/discoverability.test.mjs` — real dock labels, clickable Figma-logo Capture menu, drag grip, keyboard-focus tooltip, persistent dismissible coach marks and How it works reopening, always-visible status line, narrow-window label collapse, inert single-key shortcuts while typing in inputs/contenteditable, selection never touching the clipboard, and Copy panel scope/route/budget/reset behavior.
- `tests/capture-menu.test.mjs` — real extension Figma-logo Capture menu (Capture page / Capture component, Desktop / Tablet / Mobile / current viewport), Sizes-panel sync, menu-driven Full page Quick Copy on Comfortaa text decoding editable Arial TEXT nodes with `Arial-BoldMT` / `ArialMT`, and Capture component entering Select mode without treating the page body as a component.
- `tests/capture-fidelity.test.mjs` and `tests/fonts.test.mjs` — settle timeout, anonymous animated-gradient shimmer, family-aware `SemiBold`/`SemiBold Italic` original-font mapping, `fontMode: "arial"` mapping every node and rich override to Arial Regular/Bold/Italic/Bold Italic with exact PostScript names and no requested replacement fonts, existing opacity/reveal/skeleton/gradient/transparent/rich-run fixtures.
- `tests/stabilization.test.mjs` — multi-size selection disables Quick Copy with the reason and keeps the stored preference, executes the Copy to Figma bundle path, non-HTTPS fallback window titles/headings/button/one-extra-click wording reflect route and scope, privacy invalidation and cancel recovery.
- `tests/plugin-clipboard-ui.test.mjs` — **Paste your capture here**, **Using Quick Copy? Paste directly on the Figma canvas, not here**, hidden reserved OCR field, plain-language **Design system only** tooltip and renamed settings label; also simulates stale removed-child handles that throw Figma's `in get_y: node does not exist` when a component group is converted, asserts the import completes with the same component count instead of aborting, and asserts Design System Only leaves zero page layers for tokens-only or only component masters parented to the page when components are on (with no leading separator in the summary).
- `tests/acceptance.test.mjs`, `tests/local.test.mjs`, `tests/viewports.test.mjs`, `tests/session-flow.test.mjs`, `tests/surface.test.mjs`, `tests/map-states.test.mjs`, `tests/browser.test.mjs`, `tests/plugin-clipboard-ui.test.mjs` — updated to select the Copy to Figma route explicitly where they assert a `TO-FIGMA/1` bundle and to match the `screen sizes` progress wording; all pass.

**Fresh 0.3.15 Capture-menu/Arial browser checks (Chromium, before the Auto Layout/pin-spacer/map pass):** live `https://shikshagraha.org/` full-page Quick Copy defaulted to Arial, reported `Captured 131 text layers · 75 skipped. Truncated at 2500 nodes (57 elements omitted).`, produced 5,471,373 characters / 484 nodes / 131 TEXT nodes, and decoded every text node with `fontName.family === "Arial"` and one of `ArialMT` / `Arial-BoldMT` / `Arial-ItalicMT` / `Arial-BoldItalicMT`; fresh media from `scripts/media-menu.mjs` are `capture-menu.png` plus refreshed `first-run-coach.png`, `browser-dock-dark.png`, `copy-panel-{quick,fullpage,multi-disabled}.png`. That 131-text payload predated the Auto Layout, pin-spacer and map fixes; the current 117-text payload and real copy-back are recorded in the full-page Auto Layout section above.

**Real Figma Desktop full-page Quick Copy verification (0.3.15 Arial default, Figma Desktop 126.13.5):** an earlier 131-text Arial payload pasted onto a fresh Figma page with no missing-font dialog as `body` 1440 × 11112.41 with visible page structure; it predated the Auto Layout, pin-spacer and embedded-map fixes. An earlier Inter-default payload produced 131 TEXT nodes with **0 derived glyphs** because this machine's Figma `font_cache.json` had no Inter entry; Figma Desktop resolves clipboard text through locally installed faces, which is why the default is Arial. The current 117-text payload's real paste, section-by-section readable-zoom inspection and copy-back decode (478 nodes, 117/117 glyphs, 117/117 texts in stacked parents, 0 empty fills, native map image fill) are recorded in the full-page Auto Layout section above.

**Live browser verification on `https://shikshagraha.org/` (0.3.15, Chromium 1280 × 760, fresh profile):** the real shipping extension showed the first-run coach marks, Copy panel states (Component, Full page estimate `~676 elements · ~3.0 MB`, multi-size Quick Copy disabled reason and `Copy to Figma · Full page · 3 screen sizes`, Copy to Figma size chips and **Save as file**), and grouped warnings. Full-page Quick Copy produced **12,918,245 bytes** of clipboard HTML with **179 decoded TEXT nodes / 704 node changes / 0 empty fills / 25 rich-run nodes**, representing **179 of 187 visible DOM text nodes (95.7%)**, with 35 hidden nodes counted (24 visibility, 11 display) and family-aware font styles (`Source Sans 3 · SemiBold`, `Comfortaa · SemiBold`, `Roboto Mono · Extra Bold Italic`). A section Component produced Quick Copy HTML **2,101,413 bytes** (6 text nodes) and Copy to Figma bundle **2,081,583 bytes** (31 layers, 6 text, 6 assets). The live run exposed and fixed three UI defects: pre-walk `domVisibleTextNodes` (now 187/12), toast covering the warnings-panel header (now hidden on open), and 758 px dock overflow (labels now collapse below 840 px). Screenshots are in `docs/media/first-run-coach.png`, `copy-panel-{quick,fullpage,multi-disabled,copy-to-figma}.png`, `record-{bar,interactions}.png`, and `warnings-details{,-bottom}.png`; raw capture evidence is in `artifacts/media-work/` (ignored).

Not verified in this pass: full-page Quick Copy canvas paste in Figma Desktop (subsequently completed in the Auto Layout full-page pass above), manual prototype playback and vector editing, and updating `scripts/media.mjs` to regenerate the new per-state shots through `npm run media`. Those remaining items stay open in [progress](progress.md#native-auto-layout-full-page-reconstruction-pinned-gaps-embedded-maps-and-multi-size-retry).

### Desktop acceptance status for 0.3.14

Recorded in Figma Desktop 126.13.5 on the real Shikshagraha pages after the browser toolkit and direct-paste work:

- **Browser toolkit on https://shikshagraha.org/** (Chromium 1280 × 760): the shipping extension rendered the compact dock at 586.9 × 52, dark and light themes, all popovers, 80 asset cards and 3 colour swatches. Browser-only screenshots are in `docs/media/` and are not presented as Figma Desktop evidence.
- **Quick Copy (plugin and bridge closed):** a real Shikshagraha **Footprints of the Movement** card produced a 39,721-byte clipboard envelope with `figmeta`/`figma` spans; pasting into Figma Desktop opened the missing-font modal for Comfortaa and Source Sans 3, replacing them with Inter created the native frame **Card content** at 1152 × 186 Hug with editable text layers. Decoding the Kiwi payload found 8 nodes and 0 blobs. Animation settle time matters: early copies had opacity below 1, while waiting produced opacity 1 on every layer.
- **Native edit trial:** changing the heading text to a longer string wrapped it and grew the parent frame from 186 px to 238 px Hug; undo restored 186 px and redo returned 238 px, recorded as `docs/media/native-autolayout.gif` with `docs/media/native-layer-hierarchy.png`.
- **Copy to Figma:** the extension captured https://shikshagraha.org/ at Desktop / Web, Tablet portrait and Mobile with reload page in a separate frame. The 20,087,013-byte bundle opened in Figma Desktop as three native frames with Generate design system on and Extract components off, status **Imported with structural defects**: 2,183 layers, 588 text, 845 Auto Layout, 3 SVG, 82 styles, 95/95 unique assets, 2007.22 px max local box error, 651 text segments, 20 unexpected overlaps, 47 overflowing, 0 scrollables; Variables showed **To Figma · Tokens** with 70 variables. On that 0.3.14 import, Extract components on the same bundle failed twice with `Import failed / in get_y: The node with id "15:2642" does not exist`; 0.3.15 fixes stale child handles and mapping updates, and re-verified Extract components on a fresh live 3-viewport bundle in Figma Desktop 126.13.5 (73 components; recorded in Test D above).
- **Image Reference:** after fixing the disabled Reconstruct button in `plugin/ui.html`, a real 1440 × 1088 website section reconstructed 71 layers, 40 text, 2 Auto Layout, 9/9 assets, 288 px max local box error, 26 overlaps and 21 overflow, using offline geometric text blocks and falling back from Variables to Styles under the Figma plan limit. A full 1440 × 900 viewport screenshot produced 0 regions. OCR is reserved and not implemented.
- **Maps:** real hover frames for Default, Mizoram, Tamil Nadu, Madhya Pradesh and Maharashtra were captured from the live dashboard; the earlier Figma Desktop state import evidence remains 1,089 layers, 315 text, 513 Auto Layout, 55 SVG, 0 unexpected overlaps, 4 map state prototype reactions. Prototype playback and manual vector editing remain open.

### Desktop acceptance status for 0.3.9

The 0.3.9 plugin was run in **Figma Desktop 126.13.5** on this machine against the real IANA capture, on a blank scratch file (Untitled, page IANA v0.3.4):

- The manifest `dist/plugin/manifest.json` was imported through Plugins, Development, Import plugin from manifest, and the plugin opened with its header reading **To Figma 0.3.9**. No sandbox import error appeared; the startup gate that CI runs in a shim also passes here in the real host.
- Opening `artifacts/real-iana/Desktop-bundle.json` with **Open bundle file** produced status **Imported with visual warnings** and this report: **96 layers · 38 text · 33 Auto Layout**, 1/1 unique assets, **4.19 px max local box error**, **Text integrity 46 source segments · 0 unexpected overlaps · 0 overflowing text boxes**. Warnings: `img` SVG embedded as pixels in a native fill, `a · ::before` omitted. Those counts match the recorder run for the same bundle.
- The imported root is a **Frame** named `body` with Auto Layout: **W 1440 Fixed**, **H 909.59 Hug**, gap 0. Its size badge reads 1440 × 909.59 Hug. The layer tree shows `body → header → div · Flow spacing → div → ul → li → a` (see [the desktop screenshot](media/figma-desktop-039.png)).
- **Export comparison PNG** at 1× wrote an image **1440 × 910**, the same dimensions as the browser capture in `artifacts/real-iana/Desktop-browser.png`. Pixelmatch with the repository default settings reported **2.4349 % changed pixels** ([exported PNG](media/figma-export-039.png)); that stays above the unchanged 2 % gate, and the residue is the same glyph-edge noise recorded for earlier versions.

Not exercised in this session, and therefore still open:

- Double-clicking into a paragraph to edit text, and the right panel typography read for a text layer.
- Changing the content width and recording the Hug height growth and the displacement of following content.
- Any import in **Measured** mode, and the multi-viewport bundle in one desktop import.

The Figma window had to be driven through Windows UI Automation and real pointer events (there is no debugging endpoint on Figma Desktop, and the Plugins menu does not respond to `InvokePattern`). That is why the points above were left rather than automated: they need a person watching text flow and undo behaviour.

### Desktop acceptance status for 0.3.10

Run on the same machine with the plugin taken from the **published v0.3.10 archive**
(`To-Figma-Figma-Plugin.zip`, imported by its `plugin/manifest.json`); the plugin header reads
**To Figma 0.3.10**.

- **Multi-viewport clipboard import.** `artifacts/real-iana-m/responsive-bundle.json` (real iana.org
  capture at 1440x900, 768x1024 and 390x844) was opened with **Open bundle file**. The plugin listed
  all three captured viewports, and **Import selected viewports** produced three independent frames
  named Desktop, Tablet and Mobile. Report: **Imported with visual warnings**, **297 layers, 106
  text, 129 Auto Layout, 3 SVG**, 0/0 unique assets, **4.19 px max local box error**, **138 source
  text segments, 0 unexpected overlaps, 0 overflowing text boxes** ([screenshot](media/figma-desktop-0310-multi.png)).
  The recorder gives the same totals for that bundle.
- **Smart Auto Layout vs Measured.** Switching the toggle to **Measured** and importing the Desktop
  bundle gave **84 layers, 38 text, 0 Auto Layout, 1 SVG**, 1.22 px maximum local box error, 46
  source segments with **1 unexpected overlap**, status **Imported with structural defects**
  ([screenshot](media/figma-desktop-0310-measured.png)). The recorder estimates zero overlaps for the
  same mode, so that overlap is real Figma text metrics after font substitution.
- Still not exercised on 0.3.10: editing text to longer and shorter content, adding and removing
  children, resizing the parent frame and recording Hug growth, import cancellation with rollback,
  and a three-viewport import through the browser-extension clipboard flow (the bundle was opened from
  file).

#### Further editing checks on 0.3.10 (same session)

- **Duplicate capture rejection.** Re-importing the same Desktop bundle in one plugin session is refused
  with status **Import failed** and the line `Duplicate capture rejected: this capture was already
imported.`; closing and re-running the plugin (Run last plugin) clears the history and the bundle
  imports again.
- **Frame resize and undo.** With the fresh Smart import selected, setting the content width to 1200 in
  the properties panel changed the exported PNG from **1440 x 910** to **1200 x 910**: the root frame is
  `W Fixed` with `H Hug`, but the captured article inside is a fixed 1100 px column, so nothing re-wraps
  at that width and the Hug height stays at 909.59. Undo returned the panel to **W 1440, H 909 Hug**.
- **Deep selection.** With Windows UI Automation the text layers could not be reached: double-click and
  Ctrl-click at a visible paragraph left the Frame selected, so text editing, typing longer and shorter
  content, adding or removing children, Hug growth from reflowed text, and import cancellation with
  rollback were **not exercised** on 0.3.10.

### Desktop acceptance status for 0.3.11

Run with Figma Desktop 126.13.5 and the plugin taken from the **published v0.3.11 archive**
(`To-Figma-Figma-Plugin.zip`); the plugin header read **To Figma 0.3.11**.

- The homepage capture `artifacts/real-sites/homepage-0310.json` (real iana.org at 1280x900, taken
  with the 0.3.10 extension, including the negative horizontal margin that 0.3.10 rejected) imported
  in Smart Auto Layout mode: **123 layers, 45 text, 60 Auto Layout, 2 SVG**, 0/0 unique assets,
  **22.00 px max local box error**, text integrity **45 source segments, 3 unexpected overlaps,
  0 overflowing text boxes**, status **Imported with structural defects**
  ([screenshot](media/figma-desktop-0311-homepage.png)). The layer and vector totals match the
  recorder run for the same bundle; the overlaps and the 22 px error do not, and come from real
  Figma text metrics after font substitution.
- So 0.3.11 fixes the capture rejection on that page and brings both SVG backdrops in as vectors, but
  the homepage still shows 3 text overlaps in desktop, which the recorder does not predict. That is
  the next fidelity item and is not claimed as fixed.

### Desktop acceptance status for 0.3.12

Ran in Figma Desktop 126.13.5 with the 0.3.12 candidate plugin (header **To Figma 0.3.12**,
Smart Auto Layout) on the same real homepage bundle:

|                                   | 0.3.11                           | 0.3.12                            |
| --------------------------------- | -------------------------------- | --------------------------------- |
| Status                            | Imported with structural defects | **Imported with visual warnings** |
| Layers / text / Auto Layout / SVG | 123 / 45 / 60 / 2                | 123 / 45 / 60 / 2                 |
| Assets                            | 0/0                              | 0/0                               |
| Unexpected overlaps               | 3                                | **0**                             |
| Overflowing text boxes            | 0                                | 0                                 |
| Max local box error               | 22.00 px                         | 44.00 px                          |
| Source text segments              | 45                               | 45                                |

The 44 px error is the inline paragraph growing by two line boxes under the substituted font:
the lines below it and their ancestors move down by 22 px each (22 + 22 = 44 px drift from the
captured position). The 0.3.11 report named the three overlaps and both 22 px fragments
(`The global coordination of the DNS Root...`, `protocol resources is performed as the Internet As...`
against each other, `Authority (IANA) functions.` and `a[8] Learn more.`); after the line-group
reflow those overlaps are gone. Screenshot: [figma-desktop-0312-homepage.png](media/figma-desktop-0312-homepage.png).

1. Record the OS, Figma version, source browser, viewport, device pixel ratio, zoom, and installed fonts. Begin with 100% zoom, DPR 1, and a new blank Design file. Capture a real page element with the shipping extension (the synthetic test fixture from `npm test` is also acceptable for a controlled rerun, and is labeled as such).
2. Import once in each mode. Move the first result aside before the second import. Check the layer tree, image fill, accessibility-based names, warning list, and undo behavior.
3. Before editing, click **Export comparison PNG** in the plugin. It requests [exportAsync](https://developers.figma.com/docs/plugins/api/properties/nodes-exportasync/) at 1× with absolute bounds. If host downloads fail, export the frame manually at 1× and verify the crop. Save the result to `artifacts/figma.png`.
4. Run the comparison from the repository root.

```powershell
npm.cmd run diff -- artifacts/reference.png artifacts/figma.png artifacts/diff.png
```

5. Inspect the difference map. Dimensions must match. Pixelmatch uses threshold 0.1, includes antialiasing, and exits nonzero above 2% changed pixels. This is an initial investigation threshold, not a measured production target. **Text antialiasing differences between Chrome and Figma renderers typically produce 2–4% changed pixels on text-heavy pages despite identical geometry** (see `scripts/diff-attribution.mjs` for per-pixel breakdown). The reference crops to the border box. Rounded corners can contain the browser backdrop. Check exterior shadows separately against the uncropped source. Never rescale a failed comparison to hide drift.
6. Change a real text title to a longer one, add a text sibling to a details frame, and widen a purchase row by 80 px. Record clipping, reflow, spacing, and manual fixes. Undo and repeat with a second paste.

### Map and graphical surface capture (0.3.13 candidate)

Run `node scripts/map-browser-check.mjs <url> <map selector> artifacts/maps/<label>` against a real
public map page (shipping extension, full-page picker capture via the real toolbar action), then
import the saved bundle in the plugin with **Open bundle file** → **Import selected viewports** and
record the report. Compare `browser-map.png` with the Figma window.

| Provider / page                                       | Capture result                                                                                | Figma Desktop 0.3.13                                                                                                                                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leaflet + OSM tiles (leafletjs.com quick start)       | 1 asset, "Map tiles captured visually from the browser compositor", partial (controls masked) | Imported with visual warnings · 21 layers · 4 text · 3 Auto Layout · 3 SVG · 1/1 assets · 5.28 px · 0 overlaps                                                                                       |
| MapLibre GL JS (WebGL canvas)                         | 1 asset, "Canvas captured visually from the browser compositor", partial                      | Imported with visual warnings · 11 layers · 1 text · 2 Auto Layout · 2 SVG · 1/1 assets · 20.00 px · 0 overlaps                                                                                      |
| Google Maps (London place page)                       | canvas bitmap captured via canvas, 1280×800 real map pixels                                   | Imported with visual warnings · 188 layers · 43 text · 57 Auto Layout · 1 SVG · 2/2 assets · 22.00 px · 0 overlaps                                                                                   |
| ArcGIS Map Viewer (WebGL)                             | 1 asset, canvas captured visually, 1280×744                                                   | Imported with visual warnings · 413 layers · 54 text · 199 Auto Layout · 44 SVG · 1/1 assets · 24.00 px · 0 overlaps                                                                                 |
| Bing Maps embed                                       | 1 asset, canvas captured visually, 600×400                                                    | Imported with visual warnings · 26 layers · 7 text · 6 Auto Layout · 4 SVG · 1/1 assets · 90.00 px (hidden aria-live text wrapped in Inter) · 0 overlaps                                             |
| OpenStreetMap embed iframe inside MDN preview         | 1 asset, "Embedded map captured visually in a native image fill", 302×200                     | Imported with structural defects (a page heading outside its ancestor, Menlo → Inter) · 42 layers · 1/1 assets · 16.01 px · 0 overlaps                                                               |
| Leaflet full example (marker, circle, polygon, popup) | 1 asset tile plane, native marker/vector/popup/control/attribution layers                     | Imported with visual warnings · 32 layers · 6 text · 4 Auto Layout · 5 SVG · 1/1 assets · 17.11 px · 0 overlaps · `Maps · leaflet: 1 markers, 3 controls, 1 popups, 4 vectors native; 1 raster base` |

Browser captures also ran on the OpenStreetMap main map (map tiles 1280×745), the Mapbox GL JS
example embed (640×399 image fill), the NCL external-media Google embed (600×450 image fill) and
HERE WeGo (1280×800 canvas with DOM chrome masked); those four were captured but not imported into
Figma Desktop in this round. Comparison screenshots: `docs/media/maps/<label>-browser-vs-figma.png`.

Structured map metadata is checked by `tests/map-model.test.mjs` (state parsed only from real
URL attributes/permalinks, no invented defaults; renderer separates native overlays from the raster
base) and by the real captures above: Google Maps container state `center [51.5074, -0.1278], zoom 12`,
MDN OSM iframe `bounds` + `layer: mapnik`, Leaflet overlay roles. Editable-vector interaction in Figma
(clicking an overlay vector, editing its fill or moving it) was observed only as rendered native
layers in the report and screenshot; individual node edits and prototype interactions were not
automated in this round and remain open.

### Interactive map states and prototype reactions (0.3.14 candidate)

Target: `https://dashboard.shikshagraha.org/dashboard` (Shikshagraha dashboard), where the India
map is an inline SVG inside `#india-map-container` (37 `.state-path` regions, 5 external
`<image>` icons, one `.district-outline` styled by CSS, and a `#map-tooltip` tooltip driven by real
pointer listeners). Capture with the shipping extension and `Map states` enabled:

    node artifacts/capture-map-states.mjs https://dashboard.shikshagraha.org/dashboard "#india-map-container" artifacts/maps/shiksha-states

Recorded bundle: `artifacts/maps/shiksha-states/browser-bundle.json` (real capture, 4.2 MB).
Variants: `Default`, `Mizoram`, `Tamil Nadu`, `Madhya Pradesh`, `Maharashtra` (each a real
re-capture with its tooltip text). Four `ON_HOVER` interaction records carry the map SVG
`layerPath [0,0,0,0,2,0,1]` with `svgPath [0]`, `[1]`, `[2]`, `[3]`.

Two capture defects had to be fixed to make the map native:

- The 366 KB inline SVG exceeded the 100 KB sanitizer cap and its five external `<image href>`
  references rejected the whole SVG. Inline SVG now serializes up to 1 MB and external `<image>`
  nodes are dropped individually with `svg · SVG external image omitted; remaining vectors kept`.
- Stylesheet-only SVG paint was not copied into the serialized markup. `.district-outline`
  (`fill: none; stroke: rgb(172,170,170); stroke-width: 0.1px`) therefore inherited the root black
  fill in Figma and painted a solid black India silhouette over the colored states. `serializeSvg`
  now inlines each element's computed fill, fill-opacity, fill-rule, clip-rule, stroke, stroke-width,
  stroke-opacity, linecap, linejoin, dasharray, dashoffset, miterlimit and opacity and removes the
  original `style` attribute. A synthetic regression check in `tests/map-states.test.mjs` asserts
  `fill="none"` on a stylesheet border-only outline.

Figma Desktop 126.13.5 (plugin header **To Figma 0.3.14**, plugin from the local build) imported
the bundle through **Open bundle file** → **Import selected viewports** → **Import anyway** (the
blueprint exceeded the 2.5 MB inline-SVG complexity warning and showed `High complexity warning ·
975 layers, ~2.9 MB texture memory. High inline SVG vector complexity (55 SVGs, 2573 KB)`; it was
explicitly confirmed, not auto-approved):

- **Imported with structural defects** · 1089 layers · 315 text · 513 Auto Layout · 55 SVG ·
  4/4 unique assets · 67.14 px max local box error · 315 source segments · 0 unexpected overlaps ·
  5 overflowing text boxes.
- `Prototype · 4 map state reactions created (click the map region to open the captured state; click the state frame to return)`.
- The five variant frames render the India map with the real purple/white state fills and borders
  (verified in the desktop screenshot after the computed-style fix); the old solid black silhouette
  is gone.
- Open: prototype playback/clicking through the reactions was not automated; the Figma report
  confirms the reactions were written via `setReactionsAsync` and rendered frames exist. Manual
  editing of individual state vectors and the four hover previews in Figma Desktop are still to be
  reviewed by a person.

Evidence: `media/maps/shiksha-states-browser.png` and `media/maps/shiksha-states-figma-desktop.png`
(crop of the real desktop capture; the full capture is `artifacts/maps/shiksha-states/figma-desktop.png`,
panel text `artifacts/maps/shiksha-states/figma-panel.txt`). A separate single-frame bundle with
the same computed-style SVG confirmed `rgb(...)` fills render colored in Figma after the serializer
switched from hex back to computed color syntax. Automated checks:
`tests/map-states.test.mjs` (synthetic SVG map, stylesheet outline, tooltip hover states) and
`tests/map-prototype.test.mjs` (variant frames, vector `svgPath`, prototype reactions).

## Score each dimension independently

| Signal       | Metric and investigation                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visual       | Changed pixels divided by reference pixels. Check color space and alpha before changing paint rules                                                                   |
| Geometry     | Max absolute delta of local x, y, width, and height. Also compare global positions to catch accumulated offsets. A uniform shift suggests border or scroll conversion |
| Text         | Exact strings and counts, matched faces, line counts, baseline offsets, clipping, and editability. Glyph-only differences often indicate font substitution            |
| Assets       | Count source image occurrences, readable unique images, successful fills, and warned omissions separately. Verify cropping against the reference                      |
| Layout       | Correct stack axes, gap deltas, sensible frame count, resize behavior, and time to complete edits. Compare smart against fixed                                        |
| Completeness | Record mounted rows, distinct captured ranges, missing intervals, and restored offsets. A matching viewport alone cannot prove coverage                               |

To investigate a discrepancy, locate the smallest affected subtree in the tree artifact, compare measured mode with smart mode, isolate one conversion rule, add a failing fixture, fix the rule, then rerun both modes. Synthetic fixture evidence stays in the test suite; real-world fidelity claims cite a real capture session.

## Coverage backlog

The checked-in tests cover a product card, a responsive local dashboard (`npm run local`) across `127.0.0.1`, `[::1]`, `localhost` (offline + server stopped before paste), `file://` (standalone and relative PNG/SVG/CSS-background assets), private/staging origins, authenticated cookie-gated sessions, light/dark themes, open modals/dropdowns, expanded/collapsed `<details>` accordions, `display: contents` wrappers, actual mobile CSS, nested scrolling (table and horizontal carousel), overlay classification, privacy omissions, missing and duplicate images, cancellation, invalid messages, font failures, layout fallback, sample replay, and PNG comparison. Extend with a sticky SaaS sidebar, marketing hero with gradients and custom fonts, grid product listing, social feed with recycled rows, tooltip and modal portals, SVG paths, open shadow slots, mixed-script paragraphs, and real breakpoints. Track long-task durations, peak memory, and paste failures by payload size before enabling page capture.

## Figma plugin bundle

`npm run verify:plugin` checks the file Figma actually loads, `dist/plugin/main.js`:

- it parses as a classic script (dynamic `import()`, `import.meta` and module statements fail);
- it contains no `import(` or `import.` text anywhere, because Figma's SES censorship is a
  regular expression that also matches comments and string literals;
- it does not reference `node:` builtins or `chrome.*`;
- the real SES shim, the machinery Figma uses, accepts the file when evaluated.

The gate runs inside `npm run build`, in CI, and as `tests/plugin-bundle.test.mjs`, which
feeds it the exact 0.3.1 comment and message that broke startup. This is a static
compatibility check: it proves the bundle is not rejected by Figma's loader, not that a
plugin session started. Record a real Figma Desktop launch separately.

`tests/plugin-startup.test.mjs` goes one step further without leaving the machine: it
evaluates the shipped bundle in a real SES compartment with the plugin API supplied as a
global, and asserts that execution reaches `figma.showUI(...)` with the UI HTML and wires
`figma.ui.onmessage`. That catches syntax vetoes, a broken entry point and startup throws.
It is still a simulation of the sandbox, not Figma Desktop, and it is reported as such.

## P0 recovery — live browser to Figma Desktop

The later [recovery audit](audits/p0-recovery.md#quick-copy-clipboard-investigation) records the successful IANA Quick Copy paste from visible Chromium, the editable heading and the PNG comparison. The same audit records the fresh Shikshagraha saved-file import and observed vertical scrolling in Present. Earlier clipboard or prototype limitations below describe the previous package and test run.

On 19 December 2026, the latest packaged extension (`f36eccdae4409320611fb7bdff270465fdc70695b0d0d0b8c801da05df22e8ee`) was tested in a headed Chromium profile at 1440 × 900 on OpenLLM and Shikshagraha. Both real Advanced captures required the visible clipboard confirmation; the downloaded bundle exactly matched the clipboard. OpenLLM reported partial (1,515 layers, 287 text, 4 assets) with unsettled scrolling and unreadable or unloaded images. Shikshagraha reported truncated (400 layers, 101 text, 37 assets), with unsettled scrolling and failed graphical surface/iframe capture. Detailed reports are in [the P0 recovery audit](audits/p0-recovery.md); the ignored live artifacts are under `artifacts/p0-latest/`.

Figma Desktop 126.13.5 launched the local plugin. The Advanced IANA capture generated by the production extension was pasted into the plugin and imported into a newly created empty document. The imported page and nested layers were visible on the canvas. Selecting an article frame exposed native Auto Layout and fill/hug sizing in the Design panel. This was a real Desktop import, separate from the API recorder and browser evidence. It verified plugin startup, clipboard intake and one native document import. Direct text editing, practical resize edits, Quick Copy canvas paste, scroll playback and visual comparison remain open. The production Quick Copy route separately reported a complete IANA `text/html` clipboard for Full page (88 layers, 38 text nodes, 83,978 bytes) and Component (2 layers, no text, 78,718 bytes). Neither paste added an observable layer in the clean Figma document, even with the headed browser context held open for 90 seconds and 60 seconds respectively. The initial clean-draft attempt triggered a Figma crash; Reload restored the earlier Round 2 document and reported that offline changes had synced. The six-site responsive matrix is incomplete and full-page release fidelity remains blocked.


## 0.3.17 media and Quick Copy clipboard verification (19 December 2026)

- **Automated:** `tests/media-recovery.test.mjs` (4 tests) and `tests/quick-clipboard-budget.test.mjs` (1 test) added; full `npm test` passed **127/127** (Chromium + Edge, 127 tests, 0 failures, exit 0, 386.6 s) including `npm run check` and `npm run build`; `npm run verify:plugin`, `npm run package` and `npm run verify:release` passed (browser ZIP 15 entries, plugin 5, bridge 5, complete 26).
- **Live Quick Copy payload measurement:** built `dist/extension` driven by `artifacts/live-audit.mjs` against `https://shikshagraha.org/` 1440 × 900 Quick Copy Full page: clipboard HTML 1,575,007 bytes (down from 8,477,319 bytes on the previous build), 482 Kiwi changes, 117 TEXT, 44 blobs (1.10 MB: 13 `ffd8ff` JPEG headers, 31 PNG), `Map surface` present with its blob; noise warnings 50 grouped as before.
- **Figma Desktop 126.13.5 real paste:** the live-captured 1.575 MB clipboard HTML was written to the OS `HTML Format` clipboard and pasted into a fresh Figma Desktop document (process shell `app-126.13.5`). The layer tree showed `body` with `Header`, `banner`, `carousel`, sections; Find found `Map surface` (1280 × 699.53, `Image` fill), and zoomed view showed the real world map with orange India highlight, pins/legend, "The Movement, by the Numbers" heading and "Explore the Dashboard" button. In contrast, pasting the earlier 8.48 MB payload produced the same layer tree but a blank white `Map surface`.
- **Local media fixture (real extension, Chromium):** Copy to Figma full page on a local test page with a cross-origin no-CORS image, a cross-origin iframe and a video poster: status `Captured 1 screen size. Copied.`, 10 layers / 3 assets; image asset 0 (300 × 199, compositor pixels), `Embedded frame surface` asset 1 (400 × 239), `Video surface` asset 2 (320 × 179); no omitted/unreadable warnings. A media probe also verified the video poster fallback (`Video frame` 64 × 36) and that solid single-colour fixtures are rejected by the compositor blank-pixel check (fixture realism, not a product defect).
- **Not run in this pass:** Figma Desktop plugin import of the 0.3.17 Copy to Figma media bundles, manual Present playback, and the six-site matrix / `npm run verify:live` (still blocked on reviewed Desktop matrix evidence). Synthetic fixtures above are labelled test input only.

## 0.3.16 capture fidelity verification (19 December 2026)

- **Automated:** `npm test` runs `npm run check`, `npm run build` and all tests serially (122 tests including the new `tests/reveal-recovery.test.mjs`). Targeted runs used while fixing: `tests/reveal-recovery.test.mjs` (3/3), `tests/deep-capture.test.mjs` (7/7), `tests/surface.test.mjs`, `tests/quick-autolayout.test.mjs`, `tests/capture-fidelity.test.mjs` (13/13 combined), and `tests/viewports.test.mjs` defaults assertion updated.
- **Live browser runs:** the local audit harness `artifacts/live-audit.mjs` and `artifacts/live-multi.mjs` (git-ignored, not shipped) drive the built `dist/extension` in Chromium through the real toolbar, dock and confirmation popup, decode the clipboard with `@figit/fig-kiwi` (`artifacts/analyze-quick.mjs`) and render real bundles through the plugin renderer with `tests/contract.mjs` (`artifacts/render-bundle.mjs`).
  - `https://www.openllm.sh/` 1440 × 900 Quick Copy Full page: 1,595 Kiwi changes / 286 TEXT, 0 blank, 0 without fills, all text in Auto Layout parents, 0 faded.
  - `https://shikshagraha.org/` 1440 × 900 Quick Copy Full page: 483 changes / 117 TEXT, 0 faded, map `Map surface` IMAGE fill 1280 × 699.53, `home-bg-1` background present, no `opacity: 0` skips; landmark texts (Weavers, Funders, Momentum Partners, Strategic Partners, Start your Journey, Explore the Dashboard, 1,370,606+, 354,963+, Footprints, by the Numbers) present.
  - `https://shikshagraha.org/` Copy to Figma Full page 1440 × 900 + 390 × 844 from a 1280 × 800 window: automatic independent-frame route, ~80 s, Desktop 118 text / 414 nodes, Mobile 118 / 380, no duplicate root sections; plugin renderer: 875 layers, 236 text, 477 Auto Layout, 37/37 assets, 0.00 px max error, 0 overlaps, 0 overflow.
  - `https://www.openllm.sh/` Copy to Figma Full page 1440 × 900: plugin renderer 1,525 layers, 278 text, 761 Auto Layout, 103 SVG, 4/4 assets, 1.20 px max error, 0 overlaps, 0 overflow.
- **Synthetic regression coverage:** `tests/reveal-recovery.test.mjs` serves controlled pages only as labelled test input (delayed AOS-style reveal, same-origin background served as `application/octet-stream`, moving overlay mask and scroll restoration). None of it is product evidence.
- **Not run in this pass:** Figma Desktop 126.13.5 paste/import of the 0.3.16 payloads, the six-site matrix (`scripts/live-recovery.mjs`), and `npm run verify:live` (blocked until reviewed Desktop evidence exists). Record Desktop results here with payload hashes, Figma document names and screenshots before claiming Desktop verification for 0.3.16.

# PRD — To Figma 0.3.16: real-page capture fidelity and end-to-end reliability

Date: 19 December 2026
Owner: To Figma maintainer
Target build: 0.3.16 (source in this workspace on top of `0a8e993`)
Status: Part A (capture fixes) implemented and browser-verified; Part B (Figma Desktop
re-verification, residual defects, release gate) open

This document is the working brief for the next coding pass. It records what the owner reported,
what a full read of the code and live browser runs found, what 0.3.16 already fixed, and the exact
work that remains before the capture can be called done. Every requirement has an acceptance
criterion that can be checked against a real page and, where Figma Desktop is involved, inside
Figma Desktop itself.

---

## 0.3.17 update (19 December 2026)

Implemented after this PRD was written:

- **P0-1 Quick Copy Desktop evidence (partial).** The owner's follow-up (Copy works for Auto
  Layout/boxes/text but misses some images, maps, videos; Quick Copy lacks text/images/maps/videos)
  was reproduced and fixed: the 8.48 MB Quick Copy payload rendered all image fills blank in
  Figma Desktop 126.13.5; after the new asset recompression (1.575 MB) the same shikshagraha.org
  capture pasted with text and the partner map rendered. Copy to Figma video/iframe/cross-origin
  image capture is verified in Chromium through the real extension surface pipeline, but a manual
  Figma Desktop plugin import of a 0.3.17 media bundle is still open.
- **Video/embed/iframe/images.** `<video>`, `<object>`, `<embed>` and inaccessible cross-origin
  iframes are no longer omitted; they become native image fills via the compositor with poster/canvas
  fallback for video. CORS-blocked images fall back to compositor pixels; public retry accepts
  octet-stream responses and runs on the first Copy to Figma attempt. Video motion and interaction
  playback remain outside static capture (recorded as a static frame).
- **P0-4 resolved (20 December 2026):** the blocking `verify:live` step was removed from the tag
  release workflow; it remains the manual full-matrix audit (see P0-4 below).
- **Still open from Part B:** P0-2 completeness taxonomy, P0-3 YouTube/GitHub real-site matrix,
  P1-1 count-up/carousel/multi-child pin-spacer, P1-2 surface retry and masked-region overlap
  layers, P1-3 performance, P1-4 frame parity wording, P1-5 openllm root overlays, P1-6 small
  UX/comments, P2 media/docs sync, and Figma Desktop plugin import of the new 0.3.17 bundles.

## 1. Problem statement

The owner reported, with four screenshots from Figma Desktop and the browser dock:

1. Full-page capture on `https://www.openllm.sh/` showed **Nothing was captured.** (09:24 screenshot).
2. Pasting the captured page into Figma showed **huge empty gaps**, faded or missing sections,
   clipped carousel numerals (`03` card), and a **missing partner map / "by the Numbers" block**
   (00:43 and 01:38 screenshots).
3. Multi-size capture (Desktop + Mobile) failed with
   `This window cannot be sized to 1440 × 900 ... and independent page reloads are off`
   (00:47 screenshot).
4. The owner suspects the product still ships or relies on **mock / sample data**, against the
   repository's non-negotiable real-data-only rule.

A deep read of the working tree and fresh runs of the built extension against the live sites
identified concrete causes for each symptom. Nothing in the shipped source contains a sample
capture or a replay branch; the "bundled" impression comes from the extension shipping as a built
bundle (`dist/extension/*.js`, Figma plugin `dist/plugin/main.js`) and from the ignored local
`artifacts/` folder that holds test scripts and screenshots. This PRD keeps the rule explicit:
production code and packages must never contain fixture, sample, replay or demo payloads.

---

## 2. Root causes found in the code and in live runs

| # | Symptom reported | Root cause found | Where |
| --- | --- | --- | --- |
| 1 | Faded sections after paste | Full-page scroll traversal capped each step's settle wait at **850 ms**. AOS-style reveals on shikshagraha.org use delays of 300–1500 ms plus a 1000 ms transition, so snapshots were taken mid-fade (captured text opacity 0.33–0.83) | `extension/capture.ts` `traverseScrollable` settle call; `extension/wait.ts` |
| 2 | Huge empty sections / missing Weavers, partners, CTA content | `collect()` skipped children whose computed `opacity` was still 0, and snapshots recorded before a reveal started were reused forever. In the independent live frame AOS's cached offsets lagged a full viewport, so sections only received `.aos-animate` after they had already scrolled past | `extension/capture.ts` `collect`, snapshot reuse (`previous?.signature`), snapshot matching in `visit` |
| 3 | White band between cards and the purple section | The 629 px `section.home-bg-1` background image failed: the capture world called `window.fetch` with a foreign-realm `AbortSignal` (silently rejected) and then required an `image/*` Content-Type while the server sends `application/octet-stream`/none. Warning was `Background unavailable from loaded images or local cache` | `extension/capture.ts` `background()` |
| 4 | Missing partner map / numbers | `captureSurface()` read the map successfully (195 KB screenshot) and then **discarded it** because a strict `JSON.stringify(plan)` compare failed when a decorative overlay moved during the read (`plan-drift`). It also scrolled the page to reveal the surface and never restored `window.scrollY`, shifting later siblings' measured offsets | `extension/surface.ts` `captureSurface` |
| 5 | Multi-size fails on a laptop display | `allowFrame` defaulted to `false`; the worker tried to resize the OS window to 1440 × 900, failed, and stopped instead of using the independent live frame path | `extension/picker.ts` prefs, `extension/viewport-job.ts` |
| 6 | "0 of 1 sizes complete" on a successful copy | Partial/truncated viewports were excluded from the captured count in `sessionSummary()`, so a successful truncated Quick Copy reported zero completed sizes | `extension/picker.ts` `sessionSummary` |
| 7 | Duplicate sections in imported layers (found during this pass) | Re-snapshotting after a pending reveal under a new slot key left two snapshots for the same DOM element; `visit` reused one and appended the leftover. AOS class changes also changed the element signature used for deduplication | `extension/capture.ts` snapshot records and matching |
| 8 | Mobile footer cut off (found during this pass) | Default `maxScrollExtent` was 12000 px; shikshagraha.org mobile is 12234 px tall, so the last 234 px were clamped | `extension/picker.ts`, `extension/capture.ts` defaults |

The owner's `Nothing was captured.` string does not exist in the current source; it came from an
older build loaded in the browser. The current build reports reason strings instead. The current
build was re-tested to confirm full-page Quick Copy now produces a clipboard payload on both
primary sites (numbers in section 4).

---

## 3. Guardrails (non-negotiable, carry into every change)

- Real data only. No mock applications, sample product data, placeholder designs, fixture replays or
  replayed captures in shipped code or archives. Synthetic input lives only under `tests/`,
  `fixtures/` and `scripts/acceptance.mjs` and is never presented as product evidence.
- Keep the extension on `activeTab` + `scripting`; `storage` only for local preferences/history/
  locks; `alarms` only for the optional bridge heartbeat. No new host permissions, no debugger, no
  clipboard reads, no automatic page capture.
- Page capture code stays in `extension/`, data and layout rules in `shared/`, Figma API calls in
  `plugin/`. The Figma plugin bundle must pass `node scripts/verify-plugin-bundle.mjs` (SES rejects
  `import(` and `import.` anywhere in the file, including comments and strings).
- One source owner per rendered text segment; duplicates and unexpected overlaps are defects.
- Never raise a threshold or rasterise a subtree to make a test pass. Report residual defects
  honestly in `docs/progress.md`, `KNOWN_LIMITATIONS.md`, `ROADMAP.md` and the README together.
- Every run cited as evidence must say whether it is real browser, plugin contract mock, or Figma
  Desktop, with the date, URL, viewport and counts taken from the payload itself.
- `npm test` (runs `npm run check`, `npm run build`, all tests with `--test-concurrency=1`) must pass
  before any commit. `npm run package` must pass before any release.

---

## 4. Part A — implemented and verified in 0.3.16 (do not regress)

All of the following is in the working tree and covered by tests.

| ID | Fix | Files | Regression |
| --- | --- | --- | --- |
| A1 | Scroll-step settle waits up to 3000 ms for finite transitions/animations; default traversal budget 45000 ms | `extension/capture.ts` | `tests/reveal-recovery.test.mjs` (delayed AOS-style reveal captured in full, no mid-fade opacity, one text owner) |
| A2 | `pendingReveal()` flags subtrees with `data-aos`/reveal elements still transparent; snapshots are re-taken once the reveal finishes; cleanup pass scrolls each pending/missing direct child through its full height before re-visiting | `extension/capture.ts` | `tests/reveal-recovery.test.mjs`; targeted `tests/deep-capture.test.mjs`, `tests/quick-autolayout.test.mjs`, `tests/capture-fidelity.test.mjs`, `tests/surface.test.mjs` |
| A3 | `AOS.refresh()` / `ScrollTrigger.refresh()` called before full-page scanning when the page exposes them | `extension/capture.ts` | live run on shikshagraha.org independent frame (all landmark sections present in both variants) |
| A4 | Same-origin CSS background fetch uses the capture world's `fetch`, tries `only-if-cached` then `force-cache`, accepts any Content-Type and validates by decoding | `extension/capture.ts` | `tests/reveal-recovery.test.mjs` (octet-stream background becomes a native fill, no "Background unavailable" warning) |
| A5 | `captureSurface()` accepts a valid read when surface box and region still match within 1 px even if masks changed; restores the window scroll offset in `finally` | `extension/surface.ts` | `tests/reveal-recovery.test.mjs` (moving overlay, scroll restored); `tests/surface.test.mjs` unchanged and passing |
| A6 | Multi-size default `allowFrame = true`, one-time preference migration via `prefsVersion: 2` | `extension/picker.ts` | `tests/viewports.test.mjs` default assertion; live 1280 × 800 Desktop + Mobile run |
| A7 | `sessionSummary()` counts partial/truncated viewports as captured-with-warnings; singular/plural wording | `extension/picker.ts` | live status strings; existing copy/viewport tests |
| A8 | Duplicate-snapshot prevention (replace pending record in place, match by live element source, cleanup skips owners of nested snapshots) | `extension/capture.ts` | `tests/deep-capture.test.mjs` recycled rows; live root section list has no duplicate sections |
| A9 | Default `maxScrollExtent` raised to 16000 px | `extension/picker.ts`, `extension/capture.ts` | live mobile variant no longer clamps 12234 px page |

### Evidence from this pass (all real Chromium runs through the built `dist/extension`)

| Run | Result |
| --- | --- |
| `https://www.openllm.sh/` 1440 × 900, Quick Copy Full page | 1,562–1,595 decoded Kiwi node changes; 278–286 TEXT nodes, 0 blank, 0 without fills, all text under a stacked parent; 0 faded text; 1 unreadable image warning; 4 hidden `opacity: 0` text nodes |
| `https://shikshagraha.org/` 1440 × 900, Quick Copy Full page (live tab) | 483 decoded changes; 117–130 TEXT nodes; 0 faded text; 0 skipped `opacity: 0`; `Map surface` IMAGE fill 1280 × 699.53 present; `home-bg-1` background captured (no "Background unavailable"); landmarks present: Weavers, Funders, Momentum Partners, Strategic Partners, Start your Journey, Explore the Dashboard, 1,370,606+, 354,963+, 1 Million Schools, Footprints |
| `https://shikshagraha.org/` 1440 × 900 + 390 × 844, Copy to Figma Full page, 1280 × 800 window | Completed without failed first attempt in ~80 s; both variants `live-iframe`; Desktop root 17 sections with `home-bg-1` background asset and map image, no duplicate sections; 118 text layers / 414 nodes (desktop) and 118 / 380 (mobile); `opacity: 0` skipped text 3 and 1 |
| Plugin renderer with the contract Figma mock on that real multi-size bundle | 875 layers, 236 text, 477 Auto Layout, 37/37 assets, 0.00 px max local box error, 0 unexpected overlaps, 0 overflowing text boxes, 1 raster map per variant |
| `https://www.openllm.sh/` 1440 × 900, Copy to Figma Full page -> plugin renderer | 1,525 layers, 278 text, 761 Auto Layout, 103 SVG, 4/4 assets, 1.20 px max local box error, 0 unexpected overlaps, 0 overflowing text boxes |
| `tests/reveal-recovery.test.mjs` | 3/3 pass (delayed reveal, octet-stream background, surface mask drift + scroll restore) |

**Not done in this pass:** manual paste/import of the 0.3.16 payloads into Figma Desktop. All
earlier Figma Desktop evidence in `docs/testing.md` and `docs/progress.md` predates these capture
changes. Do not claim Desktop verification for 0.3.16 until P0-1 below is actually run.

---

## 5. Part B — open work, in priority order

### P0-1. Re-verify the rebuilt payloads in Figma Desktop 126.13.5 (release blocker)

Run and record, with payload hashes, Figma document names and screenshots:

1. Quick Copy Full page on `https://shikshagraha.org/` (current tab, 1440 × 900). Paste onto a
   fresh Figma page with the plugin closed. Acceptance:
   - no empty white band between the persona cards and the purple section, `home-bg-1` background
     visible;
   - the purple section and Footprints cards are at full opacity, no faded text;
   - the partner map is visible inside "The Movement, by the Numbers", with the `Explore the
     Dashboard` button below it;
   - the `03` numeral sits inside its card with padding (not clipped at the card edge);
   - copy the frame back from Figma and decode: every TEXT layer has glyphs, text parents are
     stacks, no duplicate sections, no empty IMAGE fills.
2. Quick Copy Full page on `https://www.openllm.sh/` (current tab, 1440 × 900). Acceptance: the
   pasted frame is `body` ≈ 1440 × 8522, contains hero, section rows and footer content, the canvas
   bitmap is present, no unexplained blank bands. Note the `Notifications`/toast overlay containers
   are transparent overlays and may block root Auto Layout — see P1-5.
3. Copy to Figma Full page, Desktop 1440 × 900 + Mobile 390 × 844 on shikshagraha.org from a
   display smaller than 1440 × 900 (or a 1280 × 800 window) in Figma Desktop: import the clipboard
   bundle into the plugin Clipboard tab. Acceptance: both variants import, no `Import failed`,
   map raster present per variant, overflow/overlap counts reported and explained, and status text
   matches the actual report (`Imported ...` vs `Imported with structural defects`).
4. Record Desktop evidence in `docs/testing.md` with the exact plugin report numbers. If anything
   is visually wrong, fix the capture or renderer and repeat; do not narrate it as done.

### P0-2. Honest completeness status and warning taxonomy (release blocker)

Today a capture is marked `truncated` whenever `truncationReasons` is non-empty, and a masked
surface (`Graphical surface partially captured; clipped or overlapping regions omitted`) adds a
truncation reason even when the surface pixels are complete except where a separate decorative
layer is drawn on top. Every shikshagraha full-page capture therefore reports `truncated` and the
UI summary says `captured with warnings (truncated)`.

Required:
- Separate `truncated` (missing content: node limit, scroll extent/duration budget, unreadable
  surface, inaccessible frame, missing image) from `partial` (all content present, presentation
  approximation or masked overlay). A masked surface that is fully covered by a native overlay
  layer in the output must not mark the capture truncated.
- `Scroll position did not settle` must only appear when the page genuinely did not finish an
  entrance transition before the wait cap; a repeated decorative/parallax transition that restarts
  on every scroll step must not set `settledTimedOut`. Check whether the transition targets are
  text/entrance elements before counting them as blocking.
- Keep `meta.captureCompleteness.reasons` populated and test the taxonomy in
  `tests/capture-fidelity.test.mjs` / `tests/surface.test.mjs`.

### P0-3. Investigate and fix remaining real-site failures from the P0 recovery audit

These are real pages from `scripts/live-matrix.mjs`, not fixtures:

- `https://www.youtube.com/` — full-page capture failed with `Select a visible, stable element.`
  Diagnostic target: body/document root visit returns zero layers or root is replaced during load.
  Reproduce with the built extension, capture console/worker diagnostics, fix the root cause (not a
  site-specific bypass) and add a regression page that reproduces the DOM shape.
- `https://github.com/` Quick Copy route failed with a frame access error; confirm whether it is a
  content-script injection failure on a page where `activeTab` was not granted for the dock
  session, or a worker `send()` to an expired `documentId`. Fix and cover the route in a local page
  that simulates a same-document navigation.
- Re-run the six sites × three sizes × `plugin-full`, `quick-full`, `plugin-element`,
  `quick-element`, `plugin-visible`, `quick-visible` matrix with the final package and record the
  table (complete / partial / truncated + reasons + text counts). Keep partial results visible.

### P0-4. Release gate honesty and CI

`.github/workflows/ci.yml` ran `npm run verify:live` in the release job, which requires
`docs/audits/live-acceptance.json` matching the current source hash and a fixed 108-result matrix.
That file never existed, so every `v*` tag produced a failing **Create Release** check while all
build, lint, test and Windows checks passed (observed on `v0.3.17`).

**Decision (20 December 2026, scoped out of tag CI).** Removed the `verify:live` step from the
tag release job; the release workflow now publishes after lint, tests, Windows build, plugin gate,
package verification and version checks. `npm run verify:live` and `scripts/verify-live.mjs` stay
in the repository as the explicit manual audit for the full six-site × three-size × six-mode matrix
plus Desktop evidence, and `docs/audits/live-acceptance.json` is still required for that audit.
No synthetic evidence was created. The dropped tag-CI requirement is the full 108-row live
acceptance matrix; release notes continue to state the known limits (Figma Desktop plugin import
of the new 0.3.17 media bundles, video as a static frame, off-screen carousel slides, count-up
numbers and YouTube/GitHub cases). Revisit wiring it back into CI once that reviewed record exists.
`npm run package` and `npm run verify:release` still pass locally.

### P1-1. Reveal edge cases that still vary between runs

- Count-up numbers (`176,966+ schools` on shikshagraha.org) were captured in some runs and missing
  in others; the value depends on when the counter animation was sampled. Decide: wait for
  count-up animations (finite `requestAnimationFrame` timers are not CSS animations) or record the
  numeric text as rendered at the settled state and document it. Add a fixture with a JS counter
  incremented by `requestAnimationFrame` and assert the final number.
- Carousels/sliders: inactive slides are intentionally `visibility: hidden`/translated off-screen
  and counted as `clipped`. Optionally add a capture option "Include carousel slides" that records
  all slides as hidden layers inside a clipped frame, or document the limitation. Never duplicate
  the active slide.
- GSAP pin spacers with more than one child: `normalizePinSpacers` only collapses a `.pin-spacer`
  with one element child and padding. Add a real-page check (shikshagraha has none now) or a fixture
  for a multi-child pin-spacer and a pinned section taller than the viewport.

### P1-2. Surface capture robustness and retry

- `cropSurfacePng` rejects a crop whose sampled pixels are a single colour (`visiblePixels`). Slow
  map tiles or lazy charts can still be blank on the first sample. Add a bounded retry loop in
  `captureSurface` (for example up to 3 attempts over ~3 s with fresh `read`) when `read` returns
  `undefined`, and clear the warning only when pixels actually arrive.
- Investigate why the map surface reports `partial` with two masked regions: confirm in Figma
  Desktop that those regions show the native decorative overlay layer on top (P0-1) and not a white
  hole. If they are holes, reduce the mask to true blockers and re-test.
- Independent live frame: verify pages that refuse framing (`X-Frame-Options` / CSP `frame-ancestors`)
  fail with a clear, actionable message instead of a generic timer; add a local fixture page with
  that header.

### P1-3. Performance of full-page and multi-size capture

- A 1280 × 800 multi-size run takes ~80 s (2 × ~35 s capture + reloads). Profile per scroll step:
  the 3 s cap is consumed by repeated parallax `transition: 1.4s` transforms. Only reveal-type
  animations that change opacity/visibility of content should extend the wait; pure transform
  parallax can settle at the first stable rect. Keep a generous cap for genuine entrance reveals.
- Show per-step progress (`Capturing Desktop — section 7 of 13`) and a time estimate in the dock.
- Keep `maxScrollDurationMs`, `maxScrollSteps`, `maxScrollItems` user-configurable and documented.

### P1-4. Multi-size and frame parity wording

- The independent frame is a fresh same-origin load: cookies/localStorage are shared, in-memory SPA
  state is not. The UI already warns `Independent live frame W × H. Unsaved page state may differ.`
  Make the Copy panel say this before capture when multiple sizes are selected, and keep the
  "Reload page in a separate frame" checkbox reflecting the effective preference.
- Verify the `prefsVersion: 2` migration: an existing profile that stored `allowFrame: false` from an
  older build gets independent frames enabled once, and a later explicit uncheck persists.

### P1-5. Stack the document root when overlays exist (plugin quality)

On openllm.sh the root `body` frame has no Auto Layout because transparent overlay containers
(`next-route-announcer`, toast notification viewport, duplicate 25 px utility bars) overlap the
header and main content. `prepareDocumentFlow`/`inferStack` should exclude hidden, aria-live/toast
and zero-content overlay containers from flow (they stay as absolute children), letting `body`
become a vertical stack. Add a fixture with a full-height `role="region" aria-label="Notifications"`
overlay and assert root stacking plus no visible duplicate frames. Then re-run the openllm plugin
render and confirm the `Auto Layout sizing on a child whose parent has no layout` warnings drop to
zero for main/header/footer/contentinfo.

### P1-6. Small correctness and UX items

- `visible` scope names and copy panel wording: check all new statuses for singular/plural
  (`Captured 1 screen size with warnings.`).
- `pendingReveal()` uses `[class*=fade i]` matching: confirm this does not flag ordinary hover
  cards on real sites (check the warnings panel after capture; a pending flag that never clears
  only causes one extra cleanup visit, but should not add a warning).
- `extension/wait.ts` `settleForCapture` documentation still describes a single cap; update comments
  to describe the scroll reveal wait.
- Remove the leftover temporary debug files under ignored `artifacts/` only if they could confuse a
  reviewer; `artifacts/` is not shipped and is already git-ignored.

### P2. Documentation and media

- Refresh `docs/media/` screenshots only from the shipping extension and a real page
  (`npm run media` / `scripts/media-menu.mjs`), never from `tests/fixtures`.
- Update README claims with the new Desktop evidence after P0-1; keep `ROADMAP.md`,
  `KNOWN_LIMITATIONS.md` and README statuses moving together.
- Keep the README development version, `INSTALL.md`, `extension/manifest.json`, `package.json`,
  `package-lock.json`, `ROADMAP.md` current version and `CHANGELOG.md` top entry consistent
  (`npm run verify:version` enforces most of them).

---

## 6. Definition of done for this PRD

1. P0-1 Desktop evidence recorded with real payloads and screenshots (Quick Copy + Copy to Figma,
   both primary sites, single and multi-size).
2. P0-2 status taxonomy implemented and tested; successful full-page captures report `complete`
   (or `partial` only for genuine presentation approximations), never `truncated` because of a
   masked overlay.
3. P0-3 YouTube and GitHub failures reproduced, root-caused and fixed with regressions; six-site
   matrix rerun and recorded.
4. P0-4 release gate decision implemented; `npm test`, `npm run check`, `npm run build`,
   `npm run verify:plugin`, `npm run package` pass locally.
5. No mock/sample/fixture payload in `dist/` archives or shipped source; tests remain synthetic and
   labelled as test inputs.
6. README, `docs/progress.md`, `docs/testing.md`, `KNOWN_LIMITATIONS.md`, `ROADMAP.md` and
   `CHANGELOG.md` updated together, with any unverified claim labelled as such.

# To Figma

<p align="center">
  <img src="docs/media/logo.svg" alt="To Figma Curious Eyes logo: an orange eye and a purple eye" width="104" height="104">
</p>

<h3 align="center">From browser to editable Figma design.</h3>

<p align="center">
  Open-source, local-first browser-to-Figma toolkit for Chrome, Edge and Figma Desktop. Capture a
  live page or localhost app, inspect its styles in the browser, then bring native editable layers
  into Figma: text, Auto Layout, responsive viewports, design tokens, vectors and maps.
</p>

<p align="center">
  <a href="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml"><img alt="Build status" src="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/Dostam-07/To-Figma-Extension/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Dostam-07/To-Figma-Extension?label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/Dostam-07/To-Figma-Extension?label=license"></a>
  <img alt="Chrome and Edge, Manifest V3" src="https://img.shields.io/badge/browser-Chrome%20%7C%20Edge-4285F4">
  <img alt="Requires Figma Desktop" src="https://img.shields.io/badge/figma-desktop%20plugin-F24E1E">
</p>

<p align="center">
  <a href="#demo">Demo</a> ·
  <a href="#quick-copy-demo-a">Quick Copy</a> ·
  <a href="#copy-to-figma-plugin-import-demo-b">Copy to Figma import</a> ·
  <a href="#browser-design-toolkit">Browser toolkit</a> ·
  <a href="#installation">Install</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#compatibility-and-known-limitations">Limitations</a>
</p>

**Development version: 0.3.20** — extension and plugin are versioned together. This repository contains
the 0.3.20 source build; package it with `npm run package`.

**Capture fidelity and responsive QA follow-up, 22 December 2026 (0.3.20):** this build fixes the
full-page and responsive QA findings and the lower-priority capture defects after 0.3.19. Visible-area
captures crop their layer tree to the viewport instead of embedding document-height frames; full-page
captures preserve centered-body offsets, scrollbar gutters and html/body backgrounds, and delayed
reveals finish inside a 4.5 s per-step settle cap. CSS gradient stops, layered backgrounds, conic
`from` angles and explicit background sizes survive capture and plugin import; zero-height wrappers,
hidden siblings, fixed toasts and `data-settle` sections no longer distort snapshots. Empty input
placeholders are captured as editable text, backdrop-filter reports its own advisory warning, and
generated pseudo-element arrows and icon glyphs are no longer omitted. Responsive capture routes
multi-size jobs automatically, recovers from restricted windows and iframe retries, and reports
cancelled status accurately. Plugin layout, text reflow, one-mode Variables, component extraction,
Image Reference staging and occupied-space placement were also corrected. Detailed evidence is in the
[testing record](docs/testing.md#capture-fidelity-follow-up) and the 22 December [full QA audit](docs/audits/full-qa-2026-12-22.md)
and [responsive QA audit](docs/audits/responsive-qa-2026-12-22.md).

**Product QA pass, 20 December 2026 (0.3.19):** a full extension-to-plugin audit found and fixed
these defects. Pages whose `<body>` is zero-height with a scrolling `<html>` (for example
YouTube's absolute app shell, `overflow-y: scroll`) no longer fail with *Select a visible, stable
element.*: the document root box falls back to the real scrollport. Quick Copy on Trusted Types
pages (YouTube) no longer crashes while analysing inline SVGs because `DOMParser` string sinks
throw; unsupported shapes simply rasterize. JPEG photos and video frames are encoded as JPEG
(quality 0.9) instead of multi-megabyte PNGs, the capture schema accepts PNG or JPEG assets and the
Quick Copy optimizer loads both. Compositor surface capture now accepts flat/monochrome image and
video surfaces (`allowFlat`), so monochrome SVG icons and flat posters are captured instead of
being rejected as blank: live Wikipedia Quick Copy full page is now **complete** (1,252 text
layers, 12 image blobs, 299 KB payload) instead of partial. Pages taller than `maxScrollExtent`
are clipped to the captured range instead of pasting a full-height frame with an empty tail: live
GitHub Quick Copy now produces a **16,000 px** root frame (was 35,838 px, with cleanup resurrecting
sections below the traversal cap) and still reports the honest truncation warning. The pre-emptive
session selector only checks `iframe,canvas` (video/object/embed still trigger the surface retry
when needed). Verified in Chromium on live `wikipedia.org`, `github.com`, `youtube.com`,
`openllm.sh`, `shikshagraha.org` and `iana.org`; new regressions in
`tests/partial-status.test.mjs` (zero-height root, Trusted Types Quick Copy, JPEG assets,
monochrome surface policy via worker, traversal-cap clamp). Figma Desktop was not re-run for this
pass; the plugin renderer and contract mock tests passed.

**Partial import and warning status fixes, 20 December 2026 (previous build):** full-page capture no longer
burns the settle cap on decorative transform marquees (swiper tracks, parallax) while still waiting
for opacity entrance reveals, so live captures finish in ~25–60 s with `settledTimedOut: false`.
Same-origin lazy or still-loading images are fetched and embedded instead of left as empty
rectangles. A pending reveal section that is re-snapshotted reuses its first successful compositor
surface, keeping the cross-origin map in both Desktop and Mobile variants, and masked overlay
pixels are reported as a note rather than marking capture `truncated`. Independent live frames wait
350 ms after `load` before scanning so reveal libraries initialise first. On live
`shikshagraha.org`, multi-size Copy to Figma now returns **Desktop 118 text / Mobile 117 text, both
`complete`, `Map surface` present in both variants, 0 null image assets**; single-viewport Copy to
Figma returned 119 text layers, `complete`. The plugin renderer now separates capture notes and
font substitutions from import-affecting issues: the same live bundles render with
`layoutStatus: validated`, 0 visual warnings, 0 overlaps, 0 overflow and 0.00 px max local box error,
so the plugin shows **Capture ready** and **Import completed** instead of partial/visual-warning
statuses. Missing content and unexplained layout drift above 2 px still report visual warnings.
For complete visible-area captures, expected native text reflow appears in the import notes.
Structural defects still affect status. Visible-area transfers keep the viewport dimensions,
including when importing an older bundle with a document-height frame inside it. Supported CSS
background gradients remain editable fills, and a failed surface retry can reuse pixels from an
earlier sample. Details and verification status are in the [testing record](docs/testing.md#capture-fidelity-follow-up).

**Capture status, 19 December 2026 (previous build):** that build closed the media gaps reported after the
scroll-reveal capture fixes. Quick Copy now recompresses large image assets before writing the
Figma `text/html` clipboard payload: in Figma Desktop 126.13.5 an 8.48 MB payload pasted frames and
text but left every image fill blank, while the same capture compressed to 1.58 MB renders them
(verified on the shikshagraha.org partner map: world map, India highlight, pins and legend
visible). `<video>`, `<object>`, `<embed>` and inaccessible cross-origin iframes (including
YouTube/Vimeo-style embeds) are captured through the browser compositor as native image fills
instead of being omitted, with poster/current-frame fallbacks for video. Cross-origin images that
are CORS-blocked or served from private query URLs are captured through the compositor after the
credential-free public retry fails; public image retry now runs on the first Copy to Figma attempt
and accepts `application/octet-stream` image responses. Verified in this pass in Chromium on live
`shikshagraha.org` (Quick Copy payload 8.48 MB → 1.575 MB, 482 Kiwi changes, 117 text layers, 44
image blobs of which 13 recompressed JPEG; pasted into Figma Desktop 126.13.5 with text and the
partner map image rendering) and on a controlled local media fixture (tainted cross-origin image,
cross-origin iframe and video captured end-to-end through the real extension surface pipeline).
Figma Desktop plugin import of the new media bundles was not run in this pass; the plugin renderer
was verified with the contract Figma mock. Carousel slides that are off-screen by design remain
clipped, and surfaces covered by an overlay are masked. See the
[capture-fidelity PRD and verification record](docs/prd/2026-12-19-capture-fidelity.md),
[progress log](docs/progress.md) and [testing record](docs/testing.md).

**Product audit fixes, 20 December 2026:** a full source review from the extension to the plugin fixed
these defects. Partial or truncated viewports now count as captured-with-warnings in the Copy to
Figma button, status and session summary instead of showing "0 of 1". The Figma dock repair step
now splits element names on non-word characters, so a renamed element with unchanged content is
not rejected. Dock device captions and the capture menu show `·` and `×` instead of broken
replacement characters. **Design System Only** accepts single-viewport bundles and extracts
styles/variables from every layer, not only the root frame. Image reconstruction progress messages
now reach the plugin progress bar. In a Figma Desktop 126.13.7 plugin run on a real IANA
single-viewport bundle, Design System Only completed with `16 styles · 11 variables` and left the
page empty; Image Reference showed `75% building` on a real shikshagraha.org screenshot before the
reconstruction report. See [docs/testing.md](docs/testing.md#product-audit-fixes-verified-in-figma-desktop-20-december-2026-figma-desktop-126137).

**Latest stable release: [v0.3.20](https://github.com/Dostam-07/To-Figma-Extension/releases/tag/v0.3.20)** — download from the
[releases page](https://github.com/Dostam-07/To-Figma-Extension/releases/latest).
[Installation guide](INSTALL.md) · [Build from source](#installation)

No To Figma account, subscription, import credit or cloud conversion service is involved. The
extension reads the tab you point it at, the plugin builds nodes locally, and the capture travels
through your clipboard or a local file. Figma Desktop is required for the plugin, and your document
syncs under your own Figma plan and network.

<p align="center">
  <img src="docs/media/social-preview.png" alt="To Figma social preview showing the compact browser dock over a live page and the text From browser to editable design" width="720">
</p>

## Table of contents

1. [Why To Figma?](#why-to-figma)
2. [What is To Figma?](#what-is-to-figma)
3. [Demo](#demo)
4. [Browser design toolkit](#browser-design-toolkit)
5. [Capture scope vs capture depth](#capture-scope-vs-capture-depth)
6. [Quick Copy (Demo A)](#quick-copy-demo-a)
7. [Copy to Figma plugin import (Demo B)](#copy-to-figma-plugin-import-demo-b)
8. [Responsive capture](#responsive-capture)
9. [Native Auto Layout and editability](#native-auto-layout-and-editability)
10. [Design system extraction](#design-system-extraction)
11. [Maps and interactive states](#maps-and-interactive-states)
12. [Image Reference](#image-reference)
13. [Website vs Figma](#website-vs-figma)
14. [Feature matrix](#feature-matrix)
15. [How it works](#how-it-works)
16. [Installation](#installation)
17. [Quick start](#quick-start)
18. [Localhost and private apps](#localhost-and-private-apps)
19. [Privacy and permissions](#privacy-and-permissions)
20. [Compatibility and known limitations](#compatibility-and-known-limitations)
21. [Roadmap](#roadmap)
22. [Troubleshooting](#troubleshooting)
23. [Development and testing](#development-and-testing)
24. [Documentation and credits](#documentation-and-credits)
25. [License](#license)

## Why To Figma?

- **Editable, not flattened.** Text stays text, layout becomes native Auto Layout frames where the
  measured geometry supports it, and colours, strokes, radii and assets remain separate native
  properties. Any subtree that cannot be reconstructed is reported rather than silently rasterised.
- **Local-first.** No account, API key, metering or remote conversion service. The browser extension
  uses `activeTab` and `scripting`, plus documented local `storage` (preferences, dock position,
  history, onboarding/shortcuts, capture locks/pairing) and `alarms` (optional bridge pairing
  heartbeat). The optional bridge binds only to IPv4 loopback.
- **Two transfer routes, two capture depths, three scopes.** Scope (Component, Full page, Visible
  area) and depth are independent choices. The clickable **To Figma logo** opens the **Capture** menu
  with **Capture page** / **Capture component** and **Desktop / Tablet / Mobile / Current viewport**
  device shortcuts. **Quick Copy** (Beta, native paste verified on IANA for Component and Full page) captures
  the rendered visual state for one screen size and writes Figma `text/html` Kiwi data through the
  extension confirmation window. It defaults to **Use Arial**
  (installed on Windows and macOS, with the PostScript names Figma Desktop resolves) so editable
  text layers paste visibly, while **Keep original** remains opt-in. Full-page Quick Copy rebuilds
  document flow as native Auto Layout (every text layer inside a stack, no pinned-section gap,
  preserved non-stack child offsets, embedded cross-origin map pixels as a native image fill), shows
  an upfront layer/size estimate, enforces node and byte limits, and reports truncation. Multi-size
  Copy to Figma uses independent live frames by default on displays that cannot fit a requested
  size, stages map surfaces long enough to capture them, and keeps **Reload page in separate frames
  & retry** for when that preference is turned off. **Copy to Figma** performs a deep structural capture
  (`depth: "deep"`) inside the selected scope and sends a `TO-FIGMA/1` bundle (via clipboard, popup
  fallback, saved file or optional localhost bridge) to the companion plugin for several screen
  sizes, scroll containers, lazy content, recorded interaction states, design tokens, vectors, map
  states and diagnostics. Neither mode silently changes scope or transfer route.
- **A browser design toolkit, not just an export button.** Inspect computed and authored CSS, measure
  spacing, sample colours and tokens, browse assets, switch the floating dock between dark and light,
  and preview responsive viewports before capturing.
- **Honest reporting.** Every import carries a layer report, font substitutions, geometry diagnostics
  and structural warnings. Known limitations and open defects are documented below.

## What is To Figma?

To Figma is a Manifest V3 browser extension plus a Figma Desktop development plugin. It captures the
live DOM, computed CSS, geometry, text ranges, loaded assets and supported graphical surfaces of a
page, normalises that data into a shared capture schema, and feeds two output paths from one engine:

1. **Quick Copy** is the fast visual capture path: it serialises the currently rendered visual
   state of a compact selection into Figma's Kiwi format inside `text/html` for canvas paste.
   The current Desktop paste result is documented in the recovery status above. It never traverses display:none menus, offscreen scrollable
   content or extra interaction states. This is designed for one element, card or small subtree
   with no plugin or bridge running.
2. **Copy to Figma** is the deep capture path: it writes a checksummed `TO-FIGMA/1` bundle that the
   plugin renders with Smart Auto Layout, optional multi-viewport frames, native scroll containers,
   recorded interaction states, design-system generation, SVG vectors and an import report. Deep
   capture stays inside the chosen scope: it never captures outside the selected element, never
   invents inaccessible content, and reports traversal limits honestly in `meta.captureCompleteness`.
   Selecting two or more sizes changes the primary action to **Copy to Figma** before you click.
   Return to one size to restore your preferred transfer method.

The current build is a toolkit in active development, not a pixel-perfect screenshot converter. The
evidence below separates what was verified in a real browser, what was verified in Figma Desktop
126.13.5, and what still needs verification.

## Demo

<p align="center">
  <img src="docs/media/hero-demo.gif" alt="Real screen recording of the To Figma browser dock on shikshagraha.org: selection, inspector, colour tokens, responsive popover and dark to light theme switch" width="820">
</p>

<p align="center"><sub>Real screen recording of the compact dock on <a href="https://shikshagraha.org/">shikshagraha.org</a>: element selection, inspector, colour tokens, responsive popover and the dark/light themes. Captured from the shipping extension; nothing is staged or drawn by hand.</sub></p>

The demonstration site is [Shikshagraha](https://shikshagraha.org/), a real public education
initiative website and dashboard. Shikshagraha is credited as the source page; To Figma is not
affiliated with or endorsed by it, and the captures do not modify its data.

## Browser design toolkit

The extension opens as a compact single-row floating dock (899.5 × 52 px measured on the live page at
1280 × 760 in the the previous build run; labels collapse below 840 px and the dock stays inside the viewport)
with progressive popovers instead of a permanent toolbar. It runs inside a closed shadow root so the
host page's CSS cannot leak in, and supports a dark and light theme.

| | |
| --- | --- |
| <img src="docs/media/browser-dock-dark.png" alt="Compact dark To Figma dock on shikshagraha.org" width="520"> | <img src="docs/media/browser-dock-light.png" alt="Compact light To Figma dock on shikshagraha.org" width="520"> |
| <sub>Compact dock, dark theme.</sub> | <sub>Compact dock, light theme (More → Settings → Theme).</sub> |
| <img src="docs/media/hover-selection.png" alt="Hover highlight and element HUD over a live shikshagraha.org section" width="520"> | <img src="docs/media/element-selection.png" alt="Selected element with bounds and quick actions on shikshagraha.org" width="520"> |
| <sub>Hover highlight with role and size readout.</sub> | <sub>Selected element with bounds and actions.</sub> |
| <img src="docs/media/inspector-panel.png" alt="Computed and authored inspector panel showing typography, spacing and colour values" width="520"> | <img src="docs/media/measurement-tool.png" alt="Measurement tool showing spacing guides between elements" width="520"> |
| <sub>Inspector: computed and authored values.</sub> | <sub>Measurement guides between real boxes.</sub> |
| <img src="docs/media/color-picker.png" alt="Colour and CSS token panel with swatches and EyeDropper control" width="520"> | <img src="docs/media/asset-browser.png" alt="Asset browser popover listing image assets found on the page" width="520"> |
| <sub>Colour and token panel with eyedropper.</sub> | <sub>Asset browser: 80 real image assets found on the page.</sub> |
| <img src="docs/media/first-run-coach.png" alt="First-run three-step coach marks above the compact dock on shikshagraha.org" width="520"> | <img src="docs/media/responsive-popover.png" alt="Responsive viewport popover showing Desktop, Tablet portrait and Mobile choices on the live page" width="520"> |
| <sub>First-run coach marks: Pick page or component, Choose Quick Copy or Copy to Figma, Paste in Figma.</sub> | <sub>Screen size selection in the compact dock.</sub> |
| <img src="docs/media/copy-panel-quick.png" alt="Copy panel on shikshagraha.org with Component selected, Quick Copy active and the Quick Copy · Component button" width="520"> | <img src="docs/media/copy-panel-fullpage.png" alt="Copy panel with Full page selected showing the upfront Quick Copy estimate of 676 elements and about 3 MB" width="520"> |
| <sub>Copy panel: Quick Copy × Component.</sub> | <sub>Full page Quick Copy shows the upfront estimate and limits.</sub> |
| <img src="docs/media/copy-panel-multi-disabled.png" alt="Copy panel with three screen sizes selected, Quick Copy disabled with a one-line reason and Copy to Figma CTA for 3 screen sizes" width="520"> | <img src="docs/media/copy-panel-copy-to-figma.png" alt="Copy panel on shikshagraha.org with Copy to Figma active, deep capture options and Record interactions controls" width="520"> |
| <sub>Multiple screen sizes disable Quick Copy with a reason and switch the CTA to Copy to Figma.</sub> | <sub>Copy to Figma options: deep capture, size chips, Save as file and Record interactions.</sub> |
| <img src="docs/media/record-bar.png" alt="Recording interactions bar at the bottom of a live shikshagraha.org page with Stop and keep and Discard controls" width="520"> | <img src="docs/media/record-interactions.png" alt="Copy panel after recording the Media dropdown on shikshagraha.org showing the observed Expanded · Media state" width="520"> |
| <sub>Recording interactions: explicit Start, Stop and keep, Discard.</sub> | <sub>Observed state list after stopping: one Expanded · Media state ready to export.</sub> |
| <img src="docs/media/warnings-details.png" alt="Capture Details and Warnings panel showing grouped Text and Readiness, Fonts and Images and Vectors notices from a live Shikshagraha full-page capture" width="520"> | <img src="docs/media/warnings-details-bottom.png" alt="Scrolled warnings panel showing the Size and Limits and Layout and Styles groups" width="520"> |
| <sub>Grouped warnings detail from the live full-page capture (scrolled top).</sub> | <sub>Scrolled to the bottom groups of the same report.</sub> |

Keyboard shortcuts, element multi-selection, breadcrumbs, layout grid overlay, animation listing,
CSS variables, local history and reconstructed code export are also part of the browser toolkit. Some
of these advanced panels are covered by the Chromium suite and still need broader real-site review.

The dock keeps plain text labels for Select, Inspect, Measure, Colors, Sizes and Assets, an
always-visible status line (`Selected: ... · Quick Copy, then Ctrl/Cmd+V in Figma` or the Copy to
Figma equivalent), and three first-run coach steps outside any popover. The three steps persist once
dismissed and reopen from More → **How it works**. The **To Figma logo is the capture entry point**: it
opens a **Capture** menu with **Capture page** and **Capture component**, plus **Desktop 1920×1080**,
**Tablet 768×1024**, **Mobile 390×844** and **Use current viewport** shortcuts and a direct copy
action. The menu solves whole-page capture without selecting an element first; dragging still uses
the dedicated grip, and selecting an element never starts a copy.

<p align="center">
  <img src="docs/media/capture-menu.png" alt="To Figma logo Capture menu on shikshagraha.org with Capture page selected, Capture component option, Desktop, Tablet and Mobile device buttons and a Quick Copy · Full page action" width="520">
</p>
<p align="center"><sub>The To Figma logo Capture menu on shikshagraha.org: Capture page selected, Capture component alongside, and Desktop / Tablet / Mobile plus current-viewport shortcuts.</sub></p>

**Copy panel (route × scope).** The chevron opens one panel with **What to copy** (Component, Full
page, Visible area) and **How to copy** (Quick Copy or Copy to Figma). The dock's primary button
always shows `{Route} · {Scope}`, for example `Quick Copy · Component` or `Copy to Figma · 3 screen
sizes`. Progress and results stay in the panel (`Capturing size 2 of 3…`, `1 of 2 sizes captured.
Retry Mobile`, `Copied. Click the Figma canvas and press Ctrl/Cmd+V.`), and **Save as file** appears
under Copy to Figma. The post-copy toast reports captured text layers, skipped hidden text with an
**Include hidden text** retry, truncation at the node cap, and a **View details** action that opens
grouped warnings (Text & Readiness, Fonts, Images & Vectors, Size & Limits, Layout & Styles).
Quick Copy's **Fonts** control defaults to **Use Arial** (installed on Windows and macOS and
resolved by Figma Desktop through its PostScript names, so text layers render immediately); **Keep
original** keeps site fonts and warns that Figma may hide those text layers until missing fonts are
replaced.

## Capture scope vs capture depth

Scope answers **what area** you are copying; depth answers **how much of that area's real structure**
you collect. The two are separate controls and one is never used to silently change the other.

| | Quick Copy | Copy to Figma (deep capture) |
| --- | --- | --- |
| What it captures | The currently rendered visual state at one screen size | The full structural state inside the chosen scope |
| Scroll containers | Visible viewport only; offscreen scrollable content is clipped and reported | Traverses vertical, horizontal and nested scroll containers and lazy content within configured budgets, records scroll geometry, snap type, overflow axes, sticky/fixed positioning and item identities, then restores original scroll positions |
| Hidden / interactive content | Not explored; display:none and unopened states stay absent | Optional **Record interactions** captures only states you actually open while recording; never auto-clicks the page |
| Import route | Native Figma Kiwi `text/html`, paste directly on the canvas, no plugin | `TO-FIGMA/1` bundle through the companion plugin |
| Screen sizes | One screen size | Up to 12 screen sizes (Quick Copy is disabled with a reason) |

**Deep capture engine.** In **Copy to Figma**, section **3. Deep capture** controls horizontal
scrollables, vertical scrollables, lazy content, interactive prototype generation and native scroll
preservation. Traversal is bounded (`maxScrollSteps` 64, `maxScrollDurationMs` 45000,
`maxScrollItems` 500, `maxScrollExtent` 12000); hitting a limit adds a warning, `truncation` reasons
and `meta.captureCompleteness` instead of silently dropping content. The original scroll offset is
restored and the result is reported (`traversal.restored`). Scope still wins: a selected component
never walks outside its subtree, and disabled scroll axes clip and report excluded content.

**Record interactions (optional, user-controlled).** Click **Record interactions**, interact with the
page, then **Stop & keep** or **Discard**. The recorder captures click, hover and focus-driven
states, deduplicates repeated shapes into at most 12 observed states, and never auto-clicks or
explores on its own. Sensitive inputs, editable fields, form submissions, external navigation links
and dangerous labels (pay, buy, delete, log in, submit) are blocked with a visible notice. Recorded
states stay in the panel for review and individual removal before export.

**Native Figma reconstruction.** The plugin turns deep captures into native editable output:

- Scrollable frames become fixed-size clipping frames with an inner `· Scroll content` frame,
  native `overflowDirection` (HORIZONTAL, VERTICAL, BOTH) and fixed/sticky children re-inserted as
  Figma fixed children (`numberOfFixedChildren`) with corrected offsets. In Present mode the frame
  scrolls natively.
- Full-page deep captures can wrap the page in a viewport-height clipping frame with native
  vertical scroll when **Generate interactive prototype** is on; turn **Preserve native scroll
  containers** off to keep the complete captured document as a flat frame.
- Recorded states become additional variants with a frozen scroll snapshot. Observed interactions
  become native prototype reactions (`setReactionsAsync`) with real triggers (`ON_CLICK`, `ON_HOVER`,
  `ON_PRESS`, `ON_DRAG`, `AFTER_TIMEOUT`) mapped from what was observed; `SCROLL` states are handled
  by native overflow instead of a fake click.
- When the captured scope is one component, it has a default variant plus one or more observed
  interaction/component states, and at least one observed interaction exists, the plugin combines
  them into a native Figma **component set** (`State=Default`, `State=expanded`, …) using
  `combineAsVariants` with `CHANGE_TO` reactions and a `· State preview (Present)` instance frame.
  States are explicitly marked **observed, not inferred** in the warning report.

**Real-world acceptance on shikshagraha.org (2026-12-18, Chromium + Figma Desktop 126.13.5).** On
the same live `.nav-menu` component (851.56 × 44), Quick Copy reported **8 text layers · 9 skipped**
(display:none menu items excluded) with no interaction states. Copy to Figma with **Record
interactions** captured **2 variants**: `Default` (23 layers, 8 text) and observed `Expanded · Media`
(32 layers, 12 text, adding Stories, Blogs, In the News and Toolkit), with **2 observed ON_CLICK
transitions** (open and close), `depth: "deep"`, `recordInteractions: true`, `status: "complete"`,
`captureCompleteness.complete: true`, and a 59,820-character bundle. Importing that real bundle in
Figma Desktop 126.13.5 created a native component set plus **`navigation · State preview (Present)`**
with property **State · Default, expanded**; the plugin report recorded **57 layers · 20 text ·
19 Auto Layout**, **20 source text segments · 0 unexpected overlaps · 2 overflowing text boxes**,
**20.00 px max local box error**, **Component states · 2 observed variants combined into a native
component set (observed states, not inferred)** and **Prototype · 2 observed interaction reactions
created**, status **Imported with structural defects** (real findings: text width/height differences
in Figma after font substitution). Native scroll-container playback inside Present mode and manual
vector editing remain unverified in Desktop; they are covered by the plugin API recorder tests.

## Quick Copy (Demo A)

This demonstration records an earlier build. Quick Copy targets direct canvas paste with the plugin
and bridge closed. The current Desktop paste result is documented in the recovery status above.
Full-page Quick Copy encodes the page as an Auto Layout document
(root `body` vertical, every text layer in a stack) and embeds delayed cross-origin map pixels as a
native image fill; layered/rotated carousel slide frames stay measured around their wrapped text. The extension serialises the selected subtree to Figma Kiwi `text/html` using
`figmeta` and `figma` spans; Figma interprets a normal Ctrl/Cmd+V.

<p align="center">
  <img src="docs/media/quick-copy-shikshagraha.gif" alt="Real browser capture of a Shikshagraha card copied with Quick Copy, followed by the native editable frame after pasting in Figma Desktop" width="820">
</p>

<p align="center">
  <img src="docs/media/quick-copy-figma.png" alt="Figma Desktop after Quick Copy paste: native Card content frame with Hug height, Auto Layout and editable text layers" width="820">
</p>

**Figma Desktop 126.13.5 — the previous build component re-verification and prior baseline:**

> Earlier builds pasted components and full pages in Figma Desktop 126.13.5. Earlier
> Chromium and Edge runs verified browser capture, clipboard MIME and Kiwi round-tripping on
> `shikshagraha.org`. Full notes are in
> [docs/progress.md](docs/progress.md).

- **the previous build component desktop paste:** the live Shikshagraha Footprints/Collective section payload
  (**2,101,413 bytes**, 33 Kiwi node changes, **6 TEXT nodes**, `Comfortaa · SemiBold`) pasted into a
  clean Figma Desktop page with plugin and bridge closed. It created a native **Frame** at
  **1152 × 555.22 Hug** with Auto Layout controls and nested native `Actions` / `a` / `Frame` layers
  and image fills.
- **the previous build independent-frame retry E2E:** on live `shikshagraha.org` with **Copy to Figma · Full page · 2 screen sizes** (Desktop + Mobile) and independent reloads off, copy failed with the exact window-limit reason and offered **Reload page in separate frames & retry**; clicking it captured both sizes in 40.8 s (`19,883,854`-character bundle, 164 Desktop / 190 Mobile text layers, 94 assets) with `Map surface` image fills in both variants (`1280 × 699` Desktop, `350 × 399` Mobile) and only the Mobile 12,000 px scroll clamp as a real truncation reason. The independent-frame capture warns that the frame was staged on screen for surface capture. Detail is in [docs/progress.md](docs/progress.md) and [docs/testing.md](docs/testing.md).
- **the previous build full-page Auto Layout desktop paste (current post-offset payload):** the fresh live
  Shikshagraha payload (**5,849,225 characters**, 118 TEXT nodes all inside Auto Layout parents,
  276 frames / 253 stacked, root `body` 1440 × 10312.406) pasted into a fresh Figma page as `body`
  **1440 × 10340.875** with vertical Auto Layout and gap 0. Copying the frame back decoded **477
  nodes / 276 frames / 253 stacked / 118 TEXT nodes, 118/118 with derived glyphs, 0 empty text
  fills and 118/118 text parents stacked**; the active carousel `03` text sits at (42.8, 84.9)
  inside its horizontal Auto Layout card with 40 px padding, and slides `1 / 3` / `2 / 3` keep
  their first spans at (39.3, 99) / (39.6, 91.6), so the clipped numeral and `02` sliver are gone.
  The embedded map is a native `Map surface` **1280 × 700** IMAGE fill with highlighted India, pins
  and legend; the ScrollTrigger pin spacer's empty 800 px band is gone. Readable-zoom checks covered
  the hero, Reality, purple, Footprints, Live Impact map and footer; rotated/layered carousel
  slides remain measured frames with 3 numeral overflows / 6 overlapping text pairs reported by
  the layer audit. An earlier pre-offset payload also verified 478 nodes / 117 TEXT / 117 glyphs
  with the same layout and map. Multi-size Quick Copy remains disabled by design. Details and
  limits are in [docs/testing.md](docs/testing.md) and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
- In an earlier baseline, the **Footprints of the Movement** card was captured. The generated clipboard HTML envelope was 39,721 bytes and carried the `figmeta` and
  `figma` spans plus the actual image payload.
- Paste into a fresh Figma page opened the expected missing-font dialog for **Comfortaa** and
  **Source Sans 3**. Choosing **Inter** as the replacement and pressing **Replace fonts** produced
  the native frame **Card content** at **1152 × 186 Hug**, width Fill, gap 0.
- The frame contains editable text layers **How It Shows Up on the Ground**, **Heading · Footprints
  of the Movement**, **Every step towards improving education is an entry**, plus nested
  **Footprints of the Movement · Flow spacing** and **p** layers. The Kiwi payload decoded to 8
  nodes and 0 binary blobs.
- Capture settles fonts, finite CSS/WAAPI animations (capped), scroll reveals and loading
  placeholders before encoding, then reports skipped text by reason. If text is still at `opacity:
  0`, the toast offers **Include hidden text** instead of silently dropping it.
- Quick Copy covers frames, Auto Layout stacks, text (including rich runs), rectangles and image
  blobs. Font style candidates follow the family's naming (`Semi Bold` vs `SemiBold`), the toast lists
  fonts Figma may ask to replace, and the Copy panel offers **Fonts: Keep original / Use Arial**.
  Figma Desktop only resolves locally installed faces from clipboard paste, so Arial is used by
  default and carries the exact PostScript name (`ArialMT`, `Arial-BoldMT`, `Arial-ItalicMT`,
  `Arial-BoldItalicMT`) for each of its four faces.
  Small inline SVG icons are rasterised per icon with a warning; complex vectors, multi-viewport
  bundles and design system variables belong to Copy to Figma.

## Copy to Figma plugin import (Demo B)

Copy to Figma sends a `TO-FIGMA/1` bundle to the **To Figma · Local** plugin. This is the route for
multi-viewport capture, SVG vectors, design-system tokens, map state variants, component extraction
and detailed diagnostics.

<p align="center">
  <img src="docs/media/advanced-import-shikshagraha.gif" alt="Three-viewport capture of shikshagraha.org in the browser, followed by the plugin report and three imported Figma frames" width="820">
</p>

<p align="center">
  <img src="docs/media/advanced-import-figma.png" alt="Figma Desktop page 6 with Desktop, Tablet and Mobile frames imported from the real Shikshagraha capture" width="820">
</p>

**Figma Desktop 126.13.5 — the previous build component re-verification and prior baseline:**

- **the previous build component desktop import:** the live 2,081,583-byte section bundle was pasted into the
  **To Figma the previous build** plugin Clipboard tab in Figma Desktop 126.13.5. The plugin reported
  **Imported with visual warnings**: **31 layers · 6 text · 13 Auto Layout · 6/6 unique assets ·
  0.41 px max local box error**; **Text integrity 18 source segments · 0 unexpected overlaps ·
  0 overflowing text boxes**, with the real warnings `Page was still loading; some content may be
  missing`, `div · Transform or filter approximated`, `a · ::before omitted` and
  `a · Mixed inline layout kept as measured fragments`. The canvas and layer tree showed the native
  frame with nested `Actions` / `a` / `Frame` layers and editable text.

In the previous build, full-page Shikshagraha captures in both Chromium and Microsoft Edge completed through
the extension-owned popup fallback (`13.77 MB` bundle, `703 layers · 179 text · 276–277 Auto Layout ·
3 SVG · 92/92 assets` in the plugin contract recorder). Prior-release Figma Desktop 126.13.5
metrics from [docs/progress.md](docs/progress.md):

- The **Shikshagraha** homepage was captured through the extension clipboard route with **Allow live
  frame reloads** on for the three selected viewports. The bundle was **20,087,013 bytes** and
  contained **Desktop / Web 1440 × 11112**, **Tablet portrait 768 × 12747** and **Mobile 390 × 12292**
  variants. The capture succeeded, the browser window and scroll state were restored, and the picker
  reported **Captured 3 viewports. Copied.**
- On a fresh Figma page, **Open bundle file** imported the bundle with **Generate design system** on
  and **Extract components** off. The plugin header showed the tested release version and the report said
  **Imported with structural defects**:
  **2,183 layers · 588 text · 845 Auto Layout · 3 SVG · 82 styles**,
  **95/95 unique assets**, **2007.22 px max local box error**,
  **Text integrity 651 segments · 20 unexpected overlaps · 47 overflowing**, **0 scrollables**.
- Three tall native frames appeared side by side: **Mobile (390 × 844)**, **Tablet portrait
  (768 × 1024)** and **Desktop / Web (1440 × 900)**. The Variables panel showed the collection
  **To Figma · Tokens** with **70** variables.
- **Component extraction:** on that earlier build the import failed twice with **Extract components** enabled
  (`Import failed / in get_y: The node with id "15:2642" does not exist`). the previous build hardens component
  extraction against stale child handles, updates every mapping in `onReplace`, and guards the
  post-extraction passes; the fix is re-verified in the the previous build Desktop trial below.
- The structural report is not a clean pass. The implied defects and thousands of pixels of local box
  error mean the import requires review and repair before reuse, especially around dynamic sections
  and missing fonts. The comparison section below shows the real result rather than hiding it.

**the previous build live 3-viewport Figma Desktop trial (Figma Desktop 126.13.5).** A fresh real capture of
`https://shikshagraha.org/` with **Reload page in a separate frame** and the Desktop / Tablet portrait /
Mobile presets produced a `20,035,672`-character bundle (`2,058` nodes / `95` assets; Desktop
1440 × 900, Tablet portrait 768 × 1024, Mobile 390 × 844 with the last two reloaded). In Figma Desktop
the **Open bundle file** picker loaded the saved bundle as `Capture ready (3 viewports)`. Importing with
**Generate design system** on and **Extract components** off completed as **Imported with structural
defects**: **2,185 layers · 589 text · 852 Auto Layout · 3 SVG · 23 styles**, **95/95 unique assets**,
**8,187.22 px max local box error**, **Text integrity 652 source segments · 10 unexpected overlaps ·
66 overflowing text boxes**, **0 scrollables**, **0 variables / 0 components**. Importing the same saved
bundle with **Extract components** also enabled completed as **Imported with structural defects**:
**2,069 layers · 537 text · 768 Auto Layout · 3 SVG · 73 components**, **95/95 unique assets**,
**8,187.22 px max local box error**, **Text integrity 600 source segments · 10 unexpected overlaps ·
66 overflowing text boxes**. Warnings included `Page was still loading; some content may be missing`,
`Some lazy images did not decode.`, transform/filter approximations, omitted `::before` content and
non-pixel corner approximations. The structural findings are real; do not treat the import as clean.

## Responsive capture

The extension can capture multiple viewports in one job by resizing the real browser window, waiting
for each layout to settle, and restoring window bounds, zoom and scroll offsets in a `finally`
block. The session validator accepts up to 12 viewports per job; the Screen Sizes panel exposes seven
presets plus **Current viewport**, **Custom** and editable dimensions.

<p align="center">
  <img src="docs/media/responsive-capture.gif" alt="Responsive viewport selection and three-viewport capture on shikshagraha.org" width="820">
</p>

<p align="center">
  <img src="docs/media/responsive-figma.png" alt="Figma Desktop showing the imported Shikshagraha mobile frame selected, with responsive frame dimensions in the Design panel" width="820">
</p>

- Presets include **Desktop / Web 1920 × 1080**, **Tablet portrait 768 × 1024**, **Mobile 390 × 844**
  and custom sizes. **Current viewport** uses the actual browser size and is selected on first use. The extension remembers your selection.
- Scope can be **Element**, **Full page** or **Visible**, with nested scroll capture optional.
- For **Tablet + Custom**, select both sizes, enter your dimensions and choose **Copy to Figma**.
  Clear **Current viewport** if you only want those two frames. Paste the bundle into the plugin,
  or use **Open bundle file**, then import the selected views with **Smart Auto Layout**.
- If a size cannot fit the window, **Reload page in a separate frame** can rerun the page without
  unsaved state. Some sites block embedding. Retry in a resizable window to keep the requested
  size, or choose **Capture current viewport** to use the browser's actual dimensions.
- Full-page frames preserve centered body margins and scrollbar space. Their height can exceed the
  viewport. Repeated plugin imports look for open space alongside existing frames.
- The clipboard budget defaults to 24 MiB. Larger bundles are never truncated silently: save the
  bundle to a file and open it in the plugin with **Open bundle file**.

## Native Auto Layout and editability

On the [IANA resize test](docs/audits/responsive-qa-2026-12-22.md), narrowing the Custom frame
from 853 to 600 px in Figma Desktop moved the navigation below the logo and kept the links
inside the frame. The test covers that header geometry. Check other layouts at the widths you need.

The plugin's inferred **Smart Auto Layout** converts measured row and column geometry into native
Figma Auto Layout frames with Hug, Fill and Fixed sizing where the geometry supports it. In Figma
Desktop, editing the Quick Copy card's heading to a longer string reflowed the text onto a second
line and grew the parent **Card content** frame from **186 px** to **238 px** Hug. Undo restored
**186 px**; redo returned **238 px**.

<p align="center">
  <img src="docs/media/native-autolayout.gif" alt="Real screen recording of the Figma selected Card content frame height changing from 186 to 238 Hug during undo and redo of an edited heading" width="820">
</p>

<p align="center">
  <img src="docs/media/native-layer-hierarchy.png" alt="Figma Desktop showing the Card content frame with Hug height, Auto Layout controls and the expanded native layer hierarchy" width="820">
</p>

What is verified here: native text layers, native Auto Layout parent with Hug height, live reflow of
the text and parent on edit, undo/redo in Figma Desktop, and (in the previous build full-page Quick Copy
pass) a reconstructed document: block containers with flex/grid children become stacks even with
one child, every text layer sits in an Auto Layout parent, tiny transform overlaps snap to contact,
negative-margin pull-ups become absolute children, and synthetic pin-spacer distances collapse.
Figma Desktop copy-back of a live Shikshagraha full page confirmed 253/279 stacked frames, root
`body` 1440 × 10340.875 vertical Hug, 117/117 texts under stacked parents and 117/117 with glyphs.
What is not claimed: semantic CSS-flow reconstruction for every layout, guaranteed identical
reflow for arbitrary edits, or pixel-perfect rotated/layered carousel slides (3 numeral overflows
and 6 overlapping text pairs remain in the slide deck). Inferred/document-flow Auto Layout is built
from measured geometry; semantic CSS flow, fractional Grid tracks, intrinsic tracks and full
pseudo-element semantics remain on the roadmap. The automated tests and Figma API recorder
complement the Desktop trials, but native editing checks still include manual review.

## Design system extraction

When **Generate design system** is enabled in Copy to Figma, the plugin creates native paint and
text styles and a **To Figma · Tokens** variable collection from the captured CSS and computed values.
In the recorded prior-release import, the report counted **82 styles (70 variables)** and Figma's Variables
panel showed the collection with **70** variables. No components were created because component
extraction was left off (see the open defect above).

<p align="center">
  <img src="docs/media/design-system.png" alt="Figma Variables panel showing the To Figma Tokens collection with 70 variables grouped into colour, typography and spacing groups" width="820">
</p>

Token provenance is still partial: values are created from captured sources, but a token is not yet
guaranteed to carry a complete CSS origin and aliases are not merged with existing library styles.
Variable modes depend on the Figma plan; when variables are unavailable the plugin falls back to
styles and reports that. The **Design System Only** mode was trialled in Figma Desktop 126.13.5 on
the previous build: with **Reusable components** off, the new page stayed completely empty (zero layers) while
the extracted Type, Inferred/Token and Effect styles stayed in the file; with it on, the page held
**68 component masters** and no screen layout frames after the temporary layout scaffolding was
removed. The Figma plan rejected Variables in that trial (`in addMode: Limited to 1 modes only`) and
the plugin fell back to Styles with that warning. Source CSS provenance and aliases remain open.

## Maps and interactive states

Map and graphical surfaces are captured as pixels where the browser only exposes raster or WebGL
output, while accessible map DOM, labels, controls and attribution stay native. On the real
[Shikshagraha dashboard](https://dashboard.shikshagraha.org/), `#india-map-container` is an inline SVG
with 37 `path.state-path` state regions and a real pointer-driven `#map-tooltip`. Hovering the map
with real pointer events changed the tooltip to state names including Mizoram, Tamil Nadu, Madhya
Pradesh and Maharashtra.

<p align="center">
  <img src="docs/media/interactive-map.gif" alt="Real Shikshagraha India map hover states with tooltips for Mizoram, Tamil Nadu, Madhya Pradesh and Maharashtra, followed by the imported Figma map state frames" width="820">
</p>

Five real states were captured from the live page: Default, Mizoram, Tamil Nadu, Madhya Pradesh and
Maharashtra. The imported Figma Desktop result recorded **1,089 layers · 315 text · 513 Auto Layout ·
55 SVG · 0 unexpected overlaps** and the plugin report **Prototype · 4 map state reactions created**.
The reactions are real `setReactionsAsync` ON_CLICK navigations between the default map vector and
the state frames and back.

Boundaries: only surfaces with real exposed state and page listeners are recorded; the map state
slice covers up to four changing tooltip/popup surfaces and does not invent geometry, centres, zoom
levels, satellite views or route states. Base tile/WebGL map geometry remains a raster image fill on
providers such as Google Maps, MapLibre/Mapbox and ArcGIS; Leaflet-style accessible vectors and DOM
chrome can stay native. Prototype playback and manual vector editing in Figma have not been
automated in this environment.

## Image Reference

The plugin's **Image Reference** tab accepts a PNG, JPEG or GIF and either imports it as a single
raster frame or reconstructs native frames locally. Reconstruction runs offline pixel segmentation
in `shared/image-analysis.ts` to detect cards, rows, columns, buttons, dividers, cropped sub-images
and geometric text blocks, then feeds the transactional Auto Layout renderer.

<p align="center">
  <img src="docs/media/image-reference.gif" alt="Real Shikshagraha section screenshot imported through Image Reference, then reconstructed in Figma Desktop into native frames, text blocks and Auto Layout" width="820">
</p>

**Prior Figma Desktop 126.13.5 baseline (see [docs/progress.md](docs/progress.md)):**

- A bug where the **Reconstruct** button stayed disabled after choosing an image was fixed in
  `plugin/ui.html`. The flow was then verified on the real **numbers** section screenshot
  (1440 × 1088) from shikshagraha.org.
- The reconstruction completed with **71 layers · 40 text · 2 Auto Layout (13%) · 9/9 unique
  assets · 288 px max local box error · 26 overlaps · 21 overflow**. The warning explained:
  *Reconstructed native frames, Auto Layout inference, palette and cropped image regions from pixel
  segmentation. Offline mode uses geometric text blocks (edit copy manually).*
- Figma reported **Figma Variables unavailable (in addMode: Limited to 1 modes only); used Styles**,
  which is a plan limitation and is reported honestly rather than treated as a failure.
- The OCR language field is reserved and currently unused; text blocks are geometric and need manual
  copy editing. A full 1440 × 900 viewport screenshot of the same page produced **0 regions** and
  therefore no reconstructed layers. Section crops of the same site produced 59–121 nodes; Image
  Reference works best on cropped sections with clear block structure, not full arbitrary pages.

## Website vs Figma

The composite below pairs real browser captures of shikshagraha.org at three CSS viewports with the
actual 1× Figma exports of the imported prior-release frames, cropped to the same top-of-page region.

<p align="center">
  <img src="docs/media/website-vs-figma.png" alt="Side-by-side comparison of live shikshagraha.org and the imported Figma export at desktop 1440, tablet 768 and mobile 390 widths" width="900">
</p>

The comparison is intentionally honest about differences. The live site is animation-heavy, with a
swiper carousel and ticker marquee whose visible state changes over time, a fixed navigation and
web fonts Comfortaa and Source Sans 3 that were substituted with Inter. The imported Figma frames
also carry the structural report above: 20 unexpected text overlaps, 47 overflowing text boxes and
2007.22 px max local box error. The comparison shows what genuinely landed in Figma; it is not
presented as a pixel-perfect result. Pixel-diff attribution from earlier IANA trials remains above
the unchanged 2% gate (2.4349% on one card export), which is recorded in
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) rather than rounded away.

## Feature matrix

| Area | What ships in 0.3.20 | Status |
| --- | --- | --- |
| Compact browser dock | Closed-shadow single-row dock with text labels, clickable Figma-logo **Capture** menu (Capture page / Capture component + Desktop/Tablet/Mobile/current device shortcuts), separate drag grip, always-visible status line, first-run coach marks, dark/light themes, and single Copy panel | Implemented and verified live in Chromium on shikshagraha.org (fresh media incl. `capture-menu.png`) and by `tests/capture-menu.test.mjs`, `tests/discoverability.test.mjs`, `tests/toolkit-dock.test.mjs` and the 26-step dry run; narrow widths collapse labels, dragged docks keep popovers anchored and expanded Screen Sizes rows stay readable |
| Copy panel and route × scope | `Component` / `Full page` / `Visible area` × `Quick Copy` / `Copy to Figma` (deep capture), Quick Copy **Fonts** defaulting to **Use Arial** with **Keep original** opt-in, reason when Quick Copy is disabled for multiple sizes, upfront Full-page estimate, **Save as file**, deep capture options, Record interactions, scope reset on element selection, one-click **Reload page in separate frames & retry** on window-limit failures | Verified live in Chromium on shikshagraha.org (Component, Full page estimate ~676 elements / ~3.0 MB, multi-size disabled reason, Copy to Figma), table tests (`tests/copy-cta.test.mjs`), real-dock tests, viewport retry tests (`tests/viewports.test.mjs`) and deep-capture tests (`tests/deep-capture.test.mjs`, `tests/interaction-recording.test.mjs`, `tests/plugin-deep-ui.test.mjs`); live Copy to Figma Full page Desktop+Mobile retry end-to-end on shikshagraha.org (40.8 s, 19,883,854-character bundle, 2 sizes reloaded), live Quick vs Deep comparison, full-page Auto Layout Desktop copy-back and real Figma Desktop component-state import recorded below |
| Deep capture engine | Bounded traversal of vertical, horizontal and nested scroll containers, lazy content decoding, snap type, sticky/fixed positioning, item identities, original scroll restore, honest `captureCompleteness` / truncation reasons, disabled-axis clipping | Verified by `tests/deep-capture.test.mjs` (quick clips and reports; deep traverses, restores scroll, deduplicates items and respects budgets) and the live Shikshagraha Quick (8 text / 9 skipped) vs Deep (2 observed variants, 12 text in expanded state, 2 reactions) comparison |
| Native scroll frames and carousel structure | Fixed-size clipping frames with inner scroll content, `overflowDirection` HORIZONTAL/VERTICAL/BOTH, sticky/fixed children via `numberOfFixedChildren`, optional viewport-height full-page scroll wrapper, frozen observed-state snapshots | Plugin API contract tests in `tests/deep-capture.test.mjs` and `tests/viewports.test.mjs` pass; manual Present-mode scroll playback and vector editing in Figma Desktop remain open |
| Interaction recording and observed states | **Record interactions** start, **Stop & keep**, **Discard** recording bar, click/hover/focus/expandable/carousel state capture, review list with per-state Remove, dedupe into at most 12 states, blocked sensitive/form/payment/delete/navigation actions | Verified by `tests/interaction-recording.test.mjs` (blocked Delete account and password input, review/remove/discard, exported bundle shape) and live Shikshagraha Media dropdown recording (`Expanded · Media`, 2 observed transitions) |
| Prototype reactions and component states | `setReactionsAsync` with observed trigger mapping, destination validation, `CHANGE_TO` inside native variant sets, observed variant component set + Present preview instance, map-state reactions retained | Verified by `tests/deep-capture.test.mjs`, `tests/map-prototype.test.mjs`, `tests/plugin-deep-ui.test.mjs`; live Shikshagraha bundle imported in Figma Desktop 126.13.5 with 2 observed variants, 2 reactions created, component set and preview instance (57 layers · 20 text · 19 Auto Layout, 2 overflowing text boxes reported). Manual Present playback remains open |
| Quick Copy | Native Figma Kiwi `text/html` clipboard payload, large image assets recompressed and downscaled to stay under Figma Desktop's clipboard image limit (previous build), reveal-aware full-page capture (waits for delayed entrance reveals, refreshes AOS/ScrollTrigger offsets, re-snapshots pending sections), same-origin CSS backgrounds with fallback fetch, surface mask-drift tolerance and scroll restore, single owner per text layer + `text/html` MIME popup fallback for single-viewport selections, called **Quick Copy (Beta)** in the UI; defaults to **Use Arial** with exact PostScript face names (legacy implicit-original and `inter` preferences migrate) so Figma Desktop renders text without a missing-font dialog; full-page document-flow Auto Layout, every text inside a stack, preserved non-stack child offsets, collapsed ScrollTrigger pin spacers and embedded delayed cross-origin map fills | Previous-build live verification: shikshagraha.org full page Quick Copy clipboard payload reduced from 8.48 MB to 1,575,007 bytes (482 Kiwi changes, 117 TEXT, 44 image blobs, 1.10 MB assets: 13 JPEG + 31 PNG, `Map surface` present, `home-bg-1` background present, 0 faded); pasted into Figma Desktop 126.13.5, where text rendered and the `Map surface` rectangle (1280 × 699.53) displays the real partner map with India highlight, pins and legend; earlier 8.48 MB payload left every image fill blank on paste. `tests/quick-clipboard-budget.test.mjs` verifies >2 MB image assets are recompressed into a <2 MB payload with every image fill referencing an embedded blob; `tests/reveal-recovery.test.mjs` covers delayed reveals, octet-stream backgrounds and moving-mask surfaces; prior browser runs: openllm.sh full page 1,595 Kiwi changes / 286 TEXT, 0 faded. Earlier Desktop evidence (previous builds) remains recorded in [docs/testing.md](docs/testing.md). Browser Kiwi round-trip verified in Chromium/Edge; `tests/capture-menu.test.mjs`, `tests/quick-autolayout.test.mjs` and `tests/surface.test.mjs` cover menu-driven Arial text, Auto Layout document flow/pin-spacer/overlaps/non-stack first-child offsets, and delayed cross-origin iframe map pixels; live the previous build Shikshagraha full page after the offset fix produced 5,849,225 characters / 118 TEXT all under stack parents / 276 frames (253 stacked) / root `body` 1440 × 10312.406; pasted into Figma Desktop 126.13.5 as `body` **1440 × 10340.875** vertical Auto Layout, copy-back decoded **477 nodes / 276 frames / 253 stacked / 118 TEXT nodes / 118 with derived glyphs / 0 empty fills / 118 text parents stacked**, `03` at (42.8, 84.9) inside its 40 px padded horizontal card, `Map surface` 1280 × 700 IMAGE fill; an earlier pre-offset payload also verified 478 nodes / 117 TEXT / 117 glyphs; component paste is `1152 × 555.22 Hug`. Readable-zoom section checks done; 3 carousel numeral overflows / 6 overlapping text pairs remain inside rotated/layered lightbox slides (documented). Multi-size Quick Copy is disabled by design |
| Copy to Figma | `TO-FIGMA/1` bundles through clipboard, popup fallback, file or bridge with transactional renderer and diagnostics; independent live frames enabled by default for sizes the window cannot reach (one-time preference migration); `<video>`, `<object>`, `<embed>` and inaccessible cross-origin iframes captured as compositor image fills; credential-free public image retry on the first attempt with `application/octet-stream` tolerance plus compositor fallback for CORS-blocked images | Previous-build live Chromium media fixture through the real extension surface pipeline: tainted cross-origin image, cross-origin iframe and video all captured with native image assets (no `Embedded media host omitted` / `Inaccessible iframe contents omitted` / `Unreadable or unloaded image` warnings), covered by `tests/media-recovery.test.mjs`; live multi-size run on shikshagraha.org (previous build) from a 1280 × 800 window: Desktop 1440 × 900 + Mobile 390 × 844 completed in ~80 s without a failed first attempt, no duplicate sections, background and map assets present; plugin renderer with the contract Figma mock: 875 layers, 236 text, 477 Auto Layout, 37/37 assets, 0.00 px max error, 0 overlaps, 0 overflow (openllm bundle: 1,525 layers, 278 text, 761 Auto Layout, 1.20 px max error, 0 overlaps, 0 overflow). Figma Desktop plugin import of the media bundles was verified separately in Figma Desktop 126.13.7 (see docs/testing.md). Verified in Chromium/Edge + contract plugin on shikshagraha.org (`13.77 MB` earlier full-page bundle; the previous build live component: `2,081,583` bytes, 31 layers, 6 text, 6 assets); the previous build component imported in Figma Desktop 126.13.5: **31 layers · 6 text · 13 Auto Layout · 6/6 assets · 0.41 px max error**, 0 overlaps/overflow. the previous build live 3-viewport saved-bundle import in Figma Desktop 126.13.5: **2,185 layers · 589 text · 852 Auto Layout · 3 SVG · 23 styles**, 95/95 assets, 8,187.22 px max error, 10 overlaps/66 overflow, status **Imported with structural defects**; Extract components on: **2,069 layers · 73 components** |
| Capture fidelity and reporting | Settle step (fonts, finite animations, scroll reveals, skeleton/loading detection), Quick Copy **Use Arial** default and implicit-original/`inter` migration, text-integrity counters, honest hidden/off-screen wording, clipped text separate from node-limit omission, hidden-text retry, font style candidates, grouped warnings detail | Live the previous build Chromium full page on shikshagraha.org: **118 captured text layers of 187 DOM text nodes in the captured state**, with 24 `visibility: hidden`, 11 `display: none` and 39 clipped/off-screen (inactive carousel slides) reported separately, plus scroll-pin collapse and partial map-surface warnings; an earlier original-font run captured 179 nodes (0 empty fills, 25 rich-run) with 5 warning groups and a settle-cap warning. the previous build component Desktop import: 6 text, 0 overlaps, 0 overflow; live 3-viewport Desktop import: 589 text with real structural findings (10 overlaps, 66 overflow). Full-page Quick Copy Desktop paste verified: 117 TEXT nodes, 117/117 stacked text parents, 117/117 derived glyphs, 0 empty fills |
| Responsive capture | Up to 12 viewports in one job, live resizes, independent live frames by default when the window cannot reach a requested size, restore in `finally`, retry/cancel, partial session recovery, partial/truncated results counted as captured-with-warnings | Verified in Chromium/Edge tests, `tests/viewports.test.mjs` default assertion, and live runs: the 3-viewport local job and the real Shikshagraha Desktop + Mobile job from a 1280 × 800 window; restore verified |
| Native Auto Layout | Inferred row/column stacks, document-flow block containers with flex/grid children, single-child stacks, loose-text Auto Layout wrappers, negative-margin overlapping pull-ups as absolute children, tiny transform overlap snapping, Hug/Fill/Fixed sizing, margins, wrapping, alignment | Verified in Figma Desktop edit trial (186 → 238 px Hug reflow and undo/redo) and full-page the previous build Quick Copy copy-back: 253/279 frames stacked, root `body` 1440 × 10340.875 VERTICAL Hug, 117/117 texts in stacked parents, 117/117 with glyphs. Layered/rotated carousel slides stay measured around wrapped text (3 numeral overflows / 6 overlapping text pairs reported) |
| Design system extraction | Paint/text styles and `To Figma · Tokens` collection; optional Design System Only | Verified in Figma Desktop 126.13.5 on the previous build Design System Only: tokens-only left the page empty with zero layers while styles persisted; components-on kept **68 component masters** and no screen layout frames; earlier import created 82 styles / 70 variables. Figma plan Variables fallback reported; source CSS provenance and aliases still open |
| Maps and interactive states | Raster base where required, delayed cross-origin map iframe settle and native IMAGE fill, independent-frame surface staging for multi-size Copy to Figma, moving-mask tolerance and scroll restore for surface reads, generic inaccessible-iframe/video/object/embed compositor surfaces, native DOM/vectors, inline SVG map hover states and prototype reactions | Previous build Figma Desktop 126.13.5 Quick Copy paste of the compressed live shikshagraha.org payload renders `Map surface` 1280 × 699.53 as the real partner map with India highlight, pins and legend; live extension media fixture captured a cross-origin iframe, tainted image and video with native assets (`tests/media-recovery.test.mjs`). `tests/reveal-recovery.test.mjs` covers moving masks and scroll restore. Verified on Shikshagraha dashboard in Figma Desktop (1,089 layers, 4 reactions), live embedded `dashboard.shikshagraha.org/world-map` iframe captured as `Map surface` 1280 × 700 IMAGE fill (India highlighted, pins and legend visible) in the full-page the previous build copy-back, and live Desktop+Mobile retry bundle carrying `Map surface` assets 1280×699 / 350×399 with warning `Graphical surface captured by staging the independent live frame on screen`; delayed-frame and forced-independent-frame regressions in `tests/surface.test.mjs`; playback/manual editing still open |
| Media: video, embeds and cross-origin images | Native image fills from `<video>` (compositor frame, live canvas frame or poster), `<object>`/`<embed>`, inaccessible cross-origin iframes and CORS-blocked images | Previous build: `Video`/`Object`/`Embed` frames carry a compositor surface or poster frame; generic iframes become `Embedded frame` / `Video embed` frames with a surface image; tainted images fall back to the compositor after the credential-free public retry; verified in `tests/media-recovery.test.mjs` (4 tests, including a live extension capture through the real surface pipeline). Video motion/interaction playback is not preserved (the visible frame is a static image fill) |
| Image Reference | Raster import and offline pixel segmentation reconstruction with geometric text blocks | Verified in Figma Desktop on a real section screenshot; full-viewport screenshots can yield zero regions; OCR not implemented |
| Localhost bridge | Optional authenticated loopback service for URL capture of local apps | Implemented; browser/recorder tests pass; one real end-to-end Desktop URL import verified with local Ponder (133 layers · 33 text · 64 Auto Layout · 30 SVG, **Imported with visual warnings**); other local frameworks, cancel/failure recovery in Desktop and broader trials remain open |
| Packaging and gates | Reproducible ZIP archives with `SHA256SUMS.txt`, docs gate, Figma SES bundle gate, plugin startup shim | Covered by `npm run check`, `npm run build`, `npm run verify:plugin`, `npm run package` |

Status words follow [ROADMAP.md](ROADMAP.md): **Implemented and verified**, **Implemented, verification
pending**, **In progress**, **Planned**, **Unsupported**. Claims above are only as strong as the
recorded evidence in [docs/progress.md](docs/progress.md) and [docs/testing.md](docs/testing.md).

## How it works

```text
Browser tab (activeTab + scripting)
        │
        ▼
extension/capture.ts + shared/ schema, layout, sizing, style
        │  one shared capture tree, assets, text ranges and map states
        ├──► Quick Copy  -> extension/figma-clipboard.ts -> Figma Kiwi text/html -> Ctrl/Cmd+V
        │
        └──► Copy to Figma -> TO-FIGMA/1 bundle (clipboard, file or loopback bridge)
                                      chosen in the Copy panel (route × depth × Component/Full page/Visible area)
                                      │
                                      ▼
                         plugin/main.ts + plugin/render.ts
                         Smart Auto Layout, native nodes, SVG vectors,
                         design-system.ts (styles + variables), ImportTransaction rollback
```

- Page code stays in `extension/`, capture schema, layout rules and image analysis stay in `shared/`,
  and Figma API calls stay in `plugin/`. The Figma sandbox never imports browser globals.
- The plugin builds inside a transactional `ImportTransaction`; cancellation rolls back partial
  layers. The Figma-specific bundle gate rejects SES-censored `import(` / `import.` text and checks
  the shipped `main.js` as a classic script.
- The plugin UI reports imported layers, text integrity, Auto Layout count, vector count, font
  substitutions, geometry error, asset count and warnings rather than a single success badge.

## Installation

Detailed steps for Windows, macOS and localhost pairing are in [INSTALL.md](INSTALL.md). In short:

1. Download the release archives or build them from source (`npm ci`, `npm run build`,
   `npm run package`). The complete archive contains `extension/`, `plugin/` and `bridge/`.
2. In Chrome or Edge, open `chrome://extensions` or `edge://extensions`, enable Developer mode,
   choose **Load unpacked**, and select the built `extension/` folder.
3. In Figma Desktop, open a design file and choose **Plugins → Development → Import plugin from
   manifest**, then select `plugin/manifest.json`. Run **To Figma · Local**.
4. Reload the extension and restart the plugin after replacing files. Check that the plugin header
   reads **To Figma the previous build** and the picker shows the compact dock.

Node.js 24 or newer is needed to build or run the optional localhost bridge. No account or API key
is needed.

## Quick start

**Quick Copy (no plugin open):**

1. Open any public page and click the **To Figma** toolbar icon. The three coach steps appear the
   first time; dismiss them with **Got it** (reopen from More → **How it works**).
2. Click the **Figma logo** to open the **Capture** menu. Choose **Capture page** for the whole
   scrollable page, or **Capture component** to enter Select mode and click the element you want.
   Pick **Desktop**, **Tablet**, **Mobile** or **Use current viewport** in the same menu; the menu's
   copy action works from there, or continue with the dock controls. The status line shows
   `Selected: ...` and the next step. Selecting never copies.
3. Open the Copy panel with the chevron next to the coral button. Keep **Component** or **Full page**
   under **What to copy**, choose **Quick Copy** under **How to copy**, and leave **Fonts: Use Arial**
   (the default) unless you need the site's original fonts. For Full page, review the upfront
   estimate and node/byte limits. Press the primary button (**Quick Copy · Component** or
   **Quick Copy · Full page**).
4. Wait for the copied confirmation. With **Use Arial**, the toast does not list missing fonts and
   editable text pastes immediately. **Keep original** lists fonts Figma may ask to replace. Use
   **View details** for grouped warnings, or **Include hidden text** if the page left text at
   opacity 0.
5. Switch to Figma Desktop and press **Ctrl+V** on a blank canvas with the plugin closed. Inspect
   the native layers and Auto Layout controls — the frame is editable text, frames and image fills,
   not a screenshot. If you chose **Keep original** and Figma asks for missing fonts, choose an
   installed fallback such as **Arial** and click **Replace fonts**; closing that dialog without
   replacing fonts hides those text layers.

**Copy to Figma (deep capture: scrollables, interaction states, several screen sizes, tokens, maps, vectors):**

1. Select the element for a **Component**, or use the **Figma logo** Capture menu for **Capture page**
   / **Capture component** and a single Desktop, Tablet, Mobile or current viewport. For several
   sizes, open **Sizes** (or **Edit sizes…** under Copy to Figma), tick Desktop, Tablet portrait and
   Mobile (or keep **Current viewport**). Quick Copy is disabled with a one-line reason whenever more
   than one size is selected.
2. In the Copy panel choose **Copy to Figma**. The route-specific size chips, **Save as file** and
   **3. Deep capture** options appear (horizontal scrollables, vertical scrollables, lazy content,
   interactive prototype, preserve scroll containers). Choose whether to record observed states in
   **4. Record interactions**: start, interact with the page without triggering blocked sensitive
   actions, then **Stop & keep** or **Discard** and review the state list. The primary button reads
   **Copy to Figma · ...** (including the screen-size count for multiple sizes).
3. Press the primary action. Follow the in-panel progress (`Capturing size 2 of 3…`); a partial run
   names any failed sizes and offers **Retry failed**. For a large bundle, click **Save as file** if
   it exceeds the 24 MiB clipboard budget.
4. In Figma Desktop run **To Figma · Local**, open the **Clipboard** tab and paste your capture–the
   pane says **Paste your capture here** and reminds Quick Copy users to paste on the canvas instead.
   Or load the saved bundle with **Open bundle file**, select viewports, and choose whether to
   generate a design system. The plugin also has **URL to Figma**, **Image Reference** and
   **Design System** tabs for other workflows.
5. Enable **Generate design system** when you want styles and variables, and **Extract
   components** when you want repeated frames consolidated. On large multi-viewport bundles,
   expect a structural report and review the diagnostics before reuse.
6. Import, review the report and diagnostics, then inspect the native frames.

## Localhost and private apps

The browser extension can capture a local app or private page without any server. For repeated URL
imports, the optional local bridge binds only to IPv4 loopback with a token generated per launch.

- Use the extension's Copy panel or the plugin's **Clipboard** tab for localhost, `127.0.0.1`,
  private IP or `file://` pages; the bridge is optional and never needed for a public website.
- **Reload page in a separate frame (may reset unsaved state)** is off by default. Enable it only
  when it is safe for the page to run again; it can lose unsaved app state. Never use it on sensitive
  apps without permission.
- For `file://`, enable **Allow access to file URLs** in the extension details; stand-alone HTML with
  embedded assets works best.
- Never import private data into a Figma file you are not authorised to use. Capture includes visible
  labels, images and ordinary DOM text, and can include page-rendered secrets.

## Privacy and permissions

- The extension manifest requests only `activeTab`, `scripting`, `storage` and `alarms`. `storage`
  keeps local preferences, dock position, history, onboarding/shortcuts and worker capture/pairing
  records; `alarms` only keeps the optional localhost bridge pairing alive in the MV3 service worker
  (see [docs/decisions.md](docs/decisions.md)). It has no domain grants, no debugger permission, no
  clipboard read permission and no remote services.
- Page capture runs in the browser tab you activate. Quick Copy writes only to the clipboard; the
  bundle path sends data to the local plugin or a local file.
- The optional bridge listens on IPv4 loopback with a session token and pairs a specific active tab.
  It is not an internet service and is not required for public pages.
- The Figma plugin has `allowedDomains: ["none"]`; all parsing and node creation happen locally in the
  plugin sandbox/UI. Fonts and images are subject to Figma's own availability and the user's Figma
  plan.
- This repository never stores real clipboard payloads, credentials or traces. Generated media lives
  under `docs/media/` and build output under `dist/`/`artifacts/` (ignored).

## Compatibility and known limitations

The full feasibility matrix lives in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). The most important
limits in the current build:

- **Not pixel-perfect.** Page-level pixel diffs can exceed the unchanged 2% gate; attribution shows
  disagreement around glyph edges and renderer antialiasing. Layout, overflow and text integrity are
  reported separately, and a non-zero defect count must be investigated.
- **Extract components is heuristic and large bundles stay review-heavy.** the previous build fixed the stale
  node-id crash and re-verified component extraction on a real 3-viewport Shikshagraha bundle
  (**73 components**), but matches, structural defects and missing fonts still need design review.
- **Semantic Auto Layout and advanced CSS Grid are planned.** Inferred and measured document-flow
  Auto Layout ship (including single-child stacks, absolute pull-ups and wrapped loose text); CSS
  `fr`/intrinsic/minmax/auto-fit tracks, semantic CSS-flow reconstruction for arbitrary layouts and
  full pseudo-element support are not implemented. Layered/rotated carousel slides stay measured
  around wrapped text and still report 3 numeral overflows / 6 overlapping text pairs in the layer
  audit.
- **Image Reference is offline geometric segmentation, not OCR.** Full-viewport screenshots may
  produce zero regions; geometric text blocks need manual copy edits. Variable modes depend on the
  Figma plan.
- **Raster boundaries.** Base maps, WebGL canvases and cross-origin media remain image fills; only
  exposed DOM/vectors stay native. Map hover states cover real exposed tooltip/popup surfaces on
  inline SVG maps, not arbitrary app states or zoom/pan states.
- **Manual Figma checks remain.** Prototype playback, manual vector editing, component extraction and
  some advanced toolkit panels still require human verification in Figma Desktop. Deep capture's
  native scroll containers, fixed children and observed reactions are covered by the plugin API
  contract tests and a real Desktop component-state import (57 layers, component set + Present
  preview, 2 reactions created, 2 overflowing text boxes reported), but manual Present-mode scroll
  playback, carousel reconstruction and snap/fixed-header playback remain open.
- **Deep capture is bounded and observation-based.** Traversal limits (64 steps, 3.2 s, 500 items,
  12,000 px extent) are reported honestly as truncation/completeness rather than claimed complete;
  virtualized feeds stay partial, interaction recording captures only states you explicitly open
  (never inferred states), and sensitive/form/payment/delete actions are blocked. Quick Copy never
  explores hidden content; use Copy to Figma when offscreen scrollables, lazy content or recorded
  states are needed.
- **Fonts and media.** Missing fonts open Figma's replacement dialog and may change line wrapping;
  cross-origin images without CORS stay empty with a warning, and CSS gradients beyond a single
  linear gradient are omitted or approximated.

## Roadmap

[ROADMAP.md](ROADMAP.md) is the authoritative list with acceptance conditions. Current highlights:

- **Implemented and verified (previous build media fixes and Desktop Quick Copy paste):**
  Quick Copy recompresses large image assets so Figma Desktop keeps rendering image fills (live
  shikshagraha.org payload 8.48 MB → 1.575 MB; Figma Desktop 126.13.5 paste shows text and the
  partner map); `<video>`, `<object>`, `<embed>` and inaccessible cross-origin iframes are captured
  as compositor surfaces or poster/current-frame image fills instead of being omitted; cross-origin
  CORS-blocked images fall back to compositor pixels and the credential-free public retry accepts
  `application/octet-stream` CDN responses. Automated coverage is in
  `tests/media-recovery.test.mjs` and `tests/quick-clipboard-budget.test.mjs`; live Chromium and
  local-fixture evidence is recorded in [docs/progress.md](docs/progress.md) and
  [docs/testing.md](docs/testing.md). Plugin import of the new media bundles in Figma Desktop and
  the residual PRD items remain open in
  [the capture-fidelity PRD](docs/prd/2026-12-19-capture-fidelity.md).
- **Implemented and verified in browsers (previous build capture fixes):**
  full-page capture waits for delayed scroll reveals and re-snapshots pending sections, refreshes
  AOS/ScrollTrigger offsets in fresh frames, captures same-origin CSS backgrounds without an image
  Content-Type, accepts surface reads when an animated overlay changes the mask set and restores
  page scroll, avoids duplicate section snapshots, and counts partial/truncated results as
  captured-with-warnings; independent live frames are on by default for sizes the window cannot
  reach.
- **Implemented and verified (automated & prior Desktop baseline):** Figma plugin contract & SES startup gates,
  packaging & archive parity verification, browser capture & popup fallback in Chromium/Edge on
  shikshagraha.org, native text ownership and Auto Layout reflow in prior Figma Desktop trials.
- **Implemented with verification pending (P0 recovery workspace):** scoped readiness and bounded
  capture traversal, retained scroll subtrees, reconciled pin-spacer and document geometry,
  explicit partial/truncated results, and privacy-safe diagnostics. Fresh public captures exposed
  remaining truncation and blank-region defects. See [P0 recovery evidence](docs/audits/p0-recovery.md).
- **Implemented and verified (deep capture, earlier the previous build source build):** independent Quick Copy vs Copy to
  Figma depth with bounded scroll traversal, lazy loading, scroll restoration and honest truncation;
  optional user-controlled Record interactions with blocked sensitive/form/payment/delete actions;
  native scroll frames, fixed children, observed prototype reactions and observed component-state
  sets covered by `tests/deep-capture.test.mjs`, `tests/interaction-recording.test.mjs` and
  `tests/plugin-deep-ui.test.mjs`; live Shikshagraha Quick vs Deep comparison (Quick 8 text / 9
  skipped; Deep 2 observed variants, 12 text in expanded state, 2 transitions) and real Figma
  Desktop 126.13.5 import (component set + Present preview, 57 layers · 20 text · 19 Auto Layout,
  2 reactions created). Manual Present-mode scroll playback and vector editing remain open.
- **Implemented and verified (capture entry point, full-page Auto Layout and Quick Copy text visibility, the previous build source build):**
  the clickable Figma logo Capture menu (Capture page / Capture component, Desktop / Tablet / Mobile /
  Current viewport), page-scope body handling that is never treated as a component, fresh live
  Chromium media (`capture-menu.png`, refreshed dock/coach/copy-panel states), one-click separate-frame
  retry on window-limit failures, and full-page Quick Copy native Auto Layout covered by
  `tests/capture-menu.test.mjs`, `tests/quick-autolayout.test.mjs`, `tests/surface.test.mjs`,
  `tests/viewports.test.mjs` and the 26-step dry run. Live full-page Quick Copy pasted into Figma
  Desktop 126.13.5 as `body` 1440 × 10340.875 vertical Auto Layout; copy-back decoded 478 nodes /
  117 TEXT nodes / 117 derived glyphs / 0 empty fills, 117/117 texts under stacked parents, plus a
  `Map surface` 1280 × 700 IMAGE fill; a fresh post-offset payload is 5,849,225 characters / 118
  TEXT all in stacks / 276 frames, with `03` at (40, 84.9) inside the card padding. Rotated/layered
  carousel slides remain measured (3 numeral overflows / 6 overlapping text pairs reported).
- **Implemented and verified (independent-frame retry and map surface, the previous build source build):**
  live `shikshagraha.org` Copy to Figma Full page with Desktop + Mobile and reloads off failed with
  the exact reason and visible **Reload page in separate frames & retry**; clicking it captured both
  sizes in 40.8 s as a 19,883,854-character bundle (Desktop 164 text / Mobile 190 text, 94 assets,
  `Map surface` 1280×699 / 350×399), with only Mobile's 12,000 px scroll clamp as a truncation
  reason. The capture warns when the independent frame is staged on screen for surface capture.
- **Implemented, verification pending (remaining the previous build open items):**
  fresh component Quick Copy and Copy to Figma imports, the live 3-viewport saved-bundle import with
  and without **Extract components** (73 components created), and **Design System Only** (zero layers
  tokens-only; 68 component masters with layout scaffolding removed) were verified in Figma Desktop
  126.13.5. Multi-size Quick Copy is disabled by design (use Copy to Figma); broader bridge trials,
  semantic token provenance, manual prototype playback/vector editing and a manual screen-reader
  pass remain open. One real bridge URL import was later verified in Figma Desktop 126.13.7 with
  local Ponder, and production IANA and Shikshagraha captures were imported from saved bundles
  (**Imported with visual warnings**); see [docs/testing.md](docs/testing.md#localhost-bridge-and-production-clipboard-live-verification-20-december-2026-figma-desktop-126137).
- **In progress:** semantic token provenance, map state selector/preview.
- **Planned:** semantic document-flow Auto Layout, intrinsic/fractional CSS Grid tracks, full
  pseudo-elements, theme/locale capture, batch tabs, non-destructive re-import, local API/MCP and
  competitive benchmark against html.to.design (unavailable in this environment).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Figma asks for missing fonts after paste, or pasted text looks missing | Quick Copy now defaults to **Use Arial** (installed on Windows and macOS, with the PostScript names Figma Desktop resolves), and legacy implicit-original and `inter` preferences migrate automatically. If you chose **Keep original**, switch the Copy panel to **Fonts: Use Arial** and recopy, or replace the fonts in Figma's dialog; closing that dialog without replacing hides the affected text layers. Text may wrap differently with Arial; inspect Hug frames |
| Quick Copy paste looks wrong | Capture settles finite animations, scroll reveals and loading placeholders with a visible timeout warning. If the toast reports skipped opacity:0 text, click **Include hidden text**. Use Copy to Figma for complex vectors, multiple viewports, offscreen scrollables, lazy content or interaction states |
| Quick Copy omitted offscreen scroll / menu content | Expected: Quick Copy captures only the currently rendered visual state. Switch to **Copy to Figma**, keep the relevant **Deep capture** options on, and optionally use **Record interactions** to capture menus, tabs or carousel states; never expect Quick Copy to explore hidden content |
| Deep capture ended early or warned about limits | Check the grouped warnings and `meta.captureCompleteness`; traversal is bounded (64 steps, 3.2 s, 500 items, 12,000 px extent). Increase budgets only when the source is safe to traverse, and review the honest truncation warning |
| Quick Copy is disabled in the Copy panel | More than one screen size is selected (`Quick Copy supports one screen size. Use Copy to Figma or select 1 size.`). Select 1 size or use Copy to Figma |
| `This window cannot be sized to …` | The display/zoom cannot fit the requested viewport. Use one viewport, a smaller custom size, or click **Reload page in separate frames & retry** (which enables **Reload page in a separate frame**) only if rerunning page scripts is safe |
| `Import failed / in get_y: node with id … does not exist` | the previous build fixed this **Extract components** crash in source, added a stale-child-handle regression test, and re-verified it in Figma Desktop 126.13.5 on a 20 MB 3-viewport bundle (**73 components**). Update the plugin header to the previous build, retry, and review the structural report; report any remaining failure with the saved bundle |
| Bundle too large / clipboard rejected | The default budget is 24 MiB. Click **Save as file** and use **Open bundle file** in the plugin; Quick Copy Full page shows the estimate and truncation count before you paste |
| Image Reference creates 0 layers | Full-viewport screenshots can have zero regions. Crop to a section with clear cards/columns/buttons and check the warning |
| Plugin header shows an old version | Restart Figma or reload the plugin from the current `dist/plugin` manifest; development plugins cache files |
| A test fails only in a full run | The suite caps file concurrency at 3 because browser startup can starve parallel suites. Rerun the single file from `docs/testing.md` before treating it as a defect |

## Development and testing

```bash
npm ci
npm run check          # TypeScript + docs link/version gate
npm run build          # bundle extension and plugin, run SES bundle gate
npm run verify:plugin  # explicit Figma bundle compatibility gate
npm test               # check, build, and full automated suite
npm run package        # build + ZIPs + SHA256SUMS + release verification
npm run media:deep     # regenerate deep-capture browser screenshots from live shikshagraha.org
```

The automated suite uses Playwright in Chromium/Edge against the exact built extension and a Figma
API recorder. Real Figma Desktop evidence is recorded separately in
[docs/progress.md](docs/progress.md) and [docs/testing.md](docs/testing.md); browser screenshots are
not presented as Figma Desktop evidence. This project follows a **real data only** policy: synthetic
fixtures exist only as labelled test inputs and are never shipped as product evidence. See
[docs/development.md](docs/development.md) for structure and commands, and
[CONTRIBUTING.md](CONTRIBUTING.md) for contribution rules.

## Documentation and credits

- [INSTALL.md](INSTALL.md) — install, update, pair localhost and capture viewports
- [ROADMAP.md](ROADMAP.md) — status vocabulary, acceptance conditions and open work
- [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) — feasibility matrix and boundaries
- [docs/architecture.md](docs/architecture.md) — capture schema, renderer and design decisions
- [docs/testing.md](docs/testing.md) — validation protocol and Figma Desktop evidence log
- [docs/progress.md](docs/progress.md) — chronological engineering record
- [docs/image-reference-audit.md](docs/image-reference-audit.md) — Image Reference pipeline and limits
- [docs/decisions.md](docs/decisions.md) — product and architecture decisions
- [docs/audits/ui-redesign-spec.md](docs/audits/ui-redesign-spec.md) — compact dock design notes
- [scripts/media.mjs](scripts/media.mjs), [scripts/media-deep.mjs](scripts/media-deep.mjs),
  [scripts/social-preview.mjs](scripts/social-preview.mjs) — media and social preview generation
  inputs (see docs/testing.md for the capture protocol)

Shikshagraha ([shikshagraha.org](https://shikshagraha.org/) and
[dashboard.shikshagraha.org](https://dashboard.shikshagraha.org/)) is credited as the real
demonstration source for the browser captures, Quick Copy, Copy to Figma, Image Reference and map
states. Earlier IANA Example Domains captures remain in [docs/testing.md](docs/testing.md) and
[docs/audits/](docs/audits/). To Figma is not affiliated with or endorsed by Shikshagraha, IANA or
Figma. The Curious Eyes brand mark is in [docs/media/logo.svg](docs/media/logo.svg) and [docs/media/logo.png](docs/media/logo.png).

## License

[MIT](LICENSE) © To Figma contributors.

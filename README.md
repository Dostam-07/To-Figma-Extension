# To Figma

<p align="center">
  <img src="docs/media/logo.svg" alt="To Figma: a browser window with a stack of editable layers" width="104" height="104">
</p>

<h3 align="center">From the web to editable design.</h3>

<p align="center">
  Open-source, local-first website-to-Figma converter for Chrome, Edge and Figma Desktop. Capture a
  live page or localhost app and import native Figma layers: editable text, Auto Layout, responsive
  viewports, maps and optional design-system tokens.
</p>

<p align="center">
  <a href="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml"><img alt="Build status" src="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/Dostam-07/To-Figma-Extension/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Dostam-07/To-Figma-Extension?label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/Dostam-07/To-Figma-Extension?label=license"></a>
  <img alt="Chrome and Edge, Manifest V3" src="https://img.shields.io/badge/browser-Chrome%20%7C%20Edge-4285F4">
  <img alt="Requires Figma Desktop" src="https://img.shields.io/badge/figma-desktop%20plugin-F24E1E">
</p>

**Get it:** [download a release](https://github.com/Dostam-07/To-Figma-Extension/releases/latest) ·
[build from source](#build-from-source) · [full install guide](INSTALL.md)

<a href="#what-it-does">What it does</a> ·
<a href="#see-it">See it</a> ·
<a href="#features">Features</a> ·
<a href="#how-it-works">How it works</a> ·
<a href="#installation">Install</a> ·
<a href="#roadmap">Roadmap</a> ·
<a href="#known-limitations">Limitations</a> ·
<a href="#development-and-contributing">Development</a>

Built for designers and developers who need editable Figma layers from a real page without sending
that page to a cloud conversion service. It is not a screenshot-to-pixel importer and it does not
promise pixel-perfect CSS reproduction; it reconstructs the DOM, text, layout and paint it can
measure as native Figma nodes and reports what it could not reconstruct.

No To Figma account, subscription, import credit or cloud conversion service is involved. The
extension reads the tab you point it at, the plugin builds the nodes locally, and the capture moves
between them through your clipboard or a file. Figma Desktop is still required for the plugin, and
your file syncs under your own Figma plan and network.

**Current version: 0.3.14** — extension and plugin are versioned together.

**Status at a glance:** the website capture, clipboard handoff, native renderer and
package pipeline work and are covered by automated checks; Figma Desktop evidence is recorded in
[docs/progress.md](docs/progress.md) and [docs/testing.md](docs/testing.md). Several acceptance
checks still need a human in Figma Desktop, and some advanced features are planned rather than
shipped. The [roadmap](#roadmap) lists every item, what is done and what remains.

## What it does

| Area | What ships | Status |
| --- | --- | --- |
| Live website capture | Pick an element, multi-selection, full page or visible region; capture up to 12 viewports in one job; read computed styles, text, paint, assets, scroll content and map surfaces | Implemented; browser tests pass, some desktop acceptance pending |
| Native Figma output | Frames, rectangles, editable text with range styles and links, inferred Auto Layout, vectors, image fills, strokes, radii and effects, with an import report | Implemented; Figma Desktop trials recorded, editing acceptance still open |
| Text integrity | One source element owns its text; inline fragments, links and per-run line height are preserved; substituted-font wrapping is repaired | Verified on the recorded IANA desktop trial: 0 unexpected overlaps |
| Maps and graphical surfaces | Map, canvas and WebGL surfaces become scoped image fills where pixels are required; accessible markers, vectors, popups, controls, attribution and text stay native; structured provider/role/state metadata | Implemented; real provider captures and Figma Desktop candidate evidence recorded; published-release verification pending |
| Map hover states | Inline SVG map tooltip/popup hover states become labeled variants, with real Figma prototype navigation reactions between the default and state frames | Implemented; candidate desktop import created 4 reactions; playback and manual vector editing open |
| Responsive capture | Desktop, Tablet, Mobile, other presets and custom sizes; real window resize, review before copy, retry failed, cancel and full window/scroll restore | Implemented; browser workflow tested; desktop acceptance pending |
| Design system extraction | Opt-in paint/text styles, a `To Figma · Tokens` variable collection, component extraction and Design System Only bundle import | Implemented; desktop acceptance pending; token provenance and aliases open |
| Localhost bridge | Optional `127.0.0.1` token-authenticated bridge for repeated URL capture of localhost/loopback apps only | Implemented; verification pending |
| Dual transfer & Quick Copy | Quick Copy writes native Figma Kiwi `text/html` directly to the clipboard (plugin and bridge closed) for frames, Auto Layout, text, rectangles and images; Copy to Figma writes `TO-FIGMA/1 ` bundles for the companion plugin | Implemented; Chromium Kiwi round-trip tested, live Figma Desktop paste verification pending |
| Browser design toolkit dock | Floating Graphite/Coral dock with Select toggle, Computed vs Authored Inspector, distance Measurement, Colors & CSS Tokens, Asset Browser, Layout Grid, Animations and Reconstructed Code Export | Implemented; Chromium unpacked extension suite passes |
| Image Reference | Raster import verified; offline pixel segmentation (`shared/image-analysis.ts`) reconstructs native frames, Auto Layout stacks, palette and cropped sub-images into the plugin builder | Implemented; automated plugin recorder test passes, Figma Desktop verification pending |
| Packaging and gates | Reproducible ZIP archives with `SHA256SUMS.txt`, documentation link/version gate, Figma SES bundle gate, plugin startup shim and release verifier | Verified in CI and local checks |

## See it

<p align="center">
  <img src="docs/media/picker-element-selection.webp" alt="The To Figma picker over the live IANA Example Domains page with the h1 heading selected and its measured size shown" width="820">
</p>

<p align="center"><sub>The shipping floating design dock on a live public page: element selected, floating action bar, measured size, and single-row viewport selector.</sub></p>

The pair below alternates a real browser capture of the [IANA Example Domains page](https://www.iana.org/help/example-domains)
at 390 px with the frame the plugin built and Figma exported at 1×. Text stayed editable and the
layout stayed native. The desktop trial reported 96 layers, 38 text layers, 33 Auto Layout frames,
46 source text segments, 0 unexpected overlaps and 0 overflowing text boxes.

<p align="center">
  <img src="docs/media/iana-mobile-comparison.gif" alt="Alternating screenshots of the IANA page as captured in the browser and as the imported frame after Figma exported it" width="390">
</p>

<p align="center"><sub>Browser capture and imported frame exported from Figma. <a href="docs/media/iana-mobile-figma.png">Static export</a></sub></p>

| | |
| --- | --- |
| <img src="docs/media/picker-responsive-viewports.webp" alt="Viewport panel with Desktop / Web, Tablet portrait and Mobile selected and the Capture 3 Viewports button ready" width="520"> | <img src="docs/media/picker-copy-confirmation.webp" alt="The picker reporting that the capture was copied, with the selected heading highlighted on the page" width="520"> |
| <sub>Three viewports selected in one job. Sizes stay editable.</sub> | <sub>A completed capture, ready to paste into the plugin.</sub> |

### Native Figma output

| | |
| --- | --- |
| <img src="docs/media/figma-desktop-039.png" alt="Figma Desktop showing the imported IANA help page frame, layer tree, Smart Auto Layout controls and import report with 96 layers, 38 text layers and 0 unexpected overlaps" width="540"> | <img src="docs/media/figma-export-039.png" alt="One-times Figma export of the imported IANA help page used for pixel-difference attribution" width="400"> |
| <sub>Recorded Figma Desktop import of the IANA help page: 96 layers, 38 text, 33 Auto Layout, 1/1 asset, 4.19 px max box error, 0 unexpected overlaps.</sub> | <sub>1× Figma export at 1440 × 910. Pixelmatch reported 2.4349 % changed pixels, above the unchanged 2 % gate; attribution places the residue beside glyph edges rather than in layout.</sub> |
| <img src="docs/media/figma-desktop-0310-multi.png" alt="Figma Desktop showing three imported IANA frames named Desktop, Tablet and Mobile side by side" width="540"> | <img src="docs/media/figma-desktop-0312-homepage.png" alt="Figma Desktop showing the imported IANA homepage with 123 layers, 45 text layers, 60 Auto Layout frames and 0 unexpected overlaps" width="540"> |
| <sub>Real three-viewport IANA bundle imported as three independent frames: 297 layers, 106 text, 129 Auto Layout, 3 SVG, 0 unexpected overlaps, 4.19 px max box error.</sub> | <sub>Recorded desktop import of the IANA homepage after inline-fragment reflow: 123 layers, 45 text, 60 Auto Layout, 2 SVG, 0 unexpected overlaps, 44.00 px max box error from substituted-font line growth.</sub> |

### Maps and graphical surfaces

Each composite pairs the real browser capture (left) with the recorded Figma Desktop import
(right). Raster map bases are shown as captured image fills; native chrome, text, controls and
overlays stay separate layers. Raster base geometry is not claimed as editable vectors.

| | |
| --- | --- |
| <img src="docs/media/maps/leaflet-full-browser-vs-figma.png" alt="Leaflet full example: browser capture left and Figma Desktop import right, showing the raster tile base with native marker, circle, polygon, popup, zoom controls and attribution" width="540"> | <img src="docs/media/maps/google-browser-vs-figma.png" alt="Google Maps London place page: browser capture left and Figma Desktop import right with the map canvas captured as an image fill and surrounding UI as native layers" width="540"> |
| <sub>Leaflet full example: tile plane as one scoped image fill; marker, circle, polygon, popup text, controls and attribution as native layers.</sub> | <sub>Google Maps place page: real canvas pixels as a raster base, with 188 layers and 43 native text layers in the recorded desktop import.</sub> |
| <img src="docs/media/maps/arcgis-browser-vs-figma.png" alt="ArcGIS Map Viewer: browser capture left and Figma Desktop import right showing the Map Viewer chrome, layers panel, basemap and attribution" width="540"> | <img src="docs/media/maps/iframe-osm-browser-vs-figma.png" alt="OpenStreetMap embed iframe inside an MDN preview wrapper: browser capture left and Figma Desktop import right with the scoped map image fill" width="540"> |
| <sub>ArcGIS Map Viewer: WebGL surface as a raster base, with the real Map Viewer chrome, text and attribution in native layers.</sub> | <sub>OpenStreetMap embed iframe inside a same-origin wrapper: captured through the top viewport with the nested-frame crop fix.</sub> |

### Map hover states and prototype reactions

| | |
| --- | --- |
| <img src="docs/media/maps/shiksha-states-browser.png" alt="Browser capture of the Shikshagraha dashboard with the India choropleth map colored in purple and white states, legend and statistics cards" width="520"> | <img src="docs/media/maps/shiksha-states-figma-desktop.png" alt="Figma Desktop showing the imported Shikshagraha map-state frames with colored purple and white India maps, the To Figma 0.3.14 plugin report and 1089 layers" width="520"> |
| <sub>Real Shikshagraha dashboard capture: inline 366 KB SVG map with 37 state paths, external icon images, a CSS-styled district outline and a pointer-driven tooltip.</sub> | <sub>Figma Desktop import of five variants (`Default`, `Mizoram`, `Tamil Nadu`, `Madhya Pradesh`, `Maharashtra`): 1089 layers, 315 text, 513 Auto Layout, 55 SVG, 0 unexpected overlaps; report `Prototype · 4 map state reactions created`.</sub> |

Screenshots are generated from the shipping extension on live pages by
[`scripts/media.mjs`](scripts/media.mjs), and Figma-side screenshots and measurements come from
recorded Figma Desktop sessions logged in [docs/testing.md](docs/testing.md) and
[docs/progress.md](docs/progress.md). They are not mockups.

## Features

### Capture

- **Element, multi-selection, full page or visible region** — pick a subtree, the whole document,
  or exactly what the current viewport shows. Large selections respect configurable node and scroll
  budgets.
- **Real rendered DOM and CSS** — computed styles, box geometry, margins, colour, opacity, readable
  assets, pseudo-element omissions and font substitutions come from the live document.
- **Hover inspection** — parent and child arrows, breadcrumbs, role, padding, margin and gap
  readouts while you choose.
- **Shadow DOM and same-origin frames** are traversed. Closed roots and cross-origin documents are
  reported, never bypassed.
- **Responsive capture** — up to twelve selected viewports in one job. The window is really resized,
  the page settles, then it is captured. Completed viewports are reviewed before copy; failed sizes
  are named and can be retried; the window bounds, state, zoom and every scroll position are restored
  in `finally`, including after cancel. A window size the browser cannot reach is reported, never
  substituted.
- **Authenticated and private pages** work through the tab grant you give by clicking the toolbar
  icon. The extension requests no host patterns and no permanent site access.
- **Local files** work through the `file://` route with clipboard capture; local images can be
  matched by filename in the picker when needed.

### Maps, canvas and WebGL surfaces

Map content is painted in ways an ordinary DOM walk cannot read: cross-origin map iframes, WebGL or
tainted canvases and cross-origin map tile images. To Figma handles those paths explicitly:

- **Readable canvases** import as image fills. **Blank, tainted or cleared-WebGL canvases**,
  **unreadable image-tile planes** and **identifiable map iframes** are captured as a scoped visible
  surface PNG inside a native map frame, with diagnostics and masking for private fields and
  overlapping overlays.
- **Accessible map DOM stays native** — markers, vector overlays, popups, search and zoom controls,
  attribution and text remain editable layers. The report lists native overlays and raster bases per
  map provider.
- **Structured map metadata** — `Layer.map` records provider, semantic role and state only when the
  page actually exposes it (for example OSM embed `bbox`/`marker`/`layer`, or OSM, Google and Mapbox
  URL position fragments). Missing state stays missing; no centre, zoom, coordinate or geometry is
  invented.
- **Real provider coverage** — Leaflet + OSM tiles, OpenStreetMap, MapLibre GL JS, Mapbox GL JS,
  Google Maps page and embed, ArcGIS Map Viewer, Bing Maps, HERE WeGo and an OpenStreetMap iframe
  inside a same-origin wrapper were captured. Figma Desktop candidate imports are recorded for
  Leaflet, MapLibre, Google Maps, ArcGIS, Bing and the embedded OSM iframe.
- **Base geometry stays raster where it has to** — roads, labels and in-canvas markers painted only
  into Google Maps, MapLibre/Mapbox WebGL, ArcGIS, Bing, HERE or a cross-origin iframe canvas are
  pixels in the raster base and are not claimed as editable. Converting them to invented vectors
  would violate the real-data rule.

### Map hover states and prototype reactions

For inline SVG maps whose tooltip or popup changes when map regions are hovered:

- The picker's **Map states** option records the default state plus up to four real re-captured hover
  states (`Default`, `Mizoram`, `Tamil Nadu`, ...). State labels use the changed tooltip/popup's
  first visible line; each state is a real capture of the live page listeners, not a simulated
  zoom or invented data.
- The plugin resolves each interaction back to the imported map vector child in the default frame
  and writes a real Figma `setReactionsAsync` navigation reaction to the destination state frame,
  plus a return reaction on each state frame. Unresolved layers or paths are reported as warnings,
  never claimed as wired.
- The reaction is click-triggered in Figma and the report says so. Live hover playback, zoom, pan,
  satellite, route or alternate-position states on canvas/WebGL maps are not simulated or claimed.
  Prototype playback was not automated in this environment and remains open in the roadmap.

### Editable Figma output

The plugin does not paste a picture of a website. Inside a cancellable import transaction it builds
native Figma nodes:

- Frames, rectangles, text, images and vectors as native layer types.
- **Text that reflows when you edit it**, with styled ranges and links preserved where the
  browser's own ranges allow. Compatible inline formatting contexts produce one editable text layer;
  per-run line height, explicit breaks and ordinary whitespace are kept.
- **Inferred Auto Layout for normal document flow**, sized Hug / Fill / Fixed from measured
  geometry and recorded margins, so a button that grows because of its label can behave that way in
  Figma. Compatible wrapping uses native Wrap where row packing matches; incompatible packing stays
  measured and says why.
- **SVG images and CSS SVG backgrounds import as editable vectors** when the markup can be read and
  sanitized; otherwise the layer keeps a raster fill and reports it. Inline SVG keeps computed
  styles, including computed `fill` and `stroke` for stylesheet-only outline paths.
- Independent fills, strokes, radii and effects rather than a flattened group.
- A **report** with layer and text counts, font substitutions, omitted assets, clipping, the largest
  geometry deltas, structural audit findings and map/prototype summaries, so a mismatch is visible
  instead of silent.

Visual fidelity is measured, not asserted. On the recorded IANA desktop trial the page-level pixel
diff was 2.4349 %, above the unchanged 2 % gate; attribution places 95.99 % of the difference beside
ink edges. That measurement explains the gap; it does not prove the remaining difference is
harmless. Read [known limitations](KNOWN_LIMITATIONS.md) for the full numbers and method.

### Design system extraction

Opt-in and off by default:

- **Paint and text styles** built from values the page actually uses.
- **Variables** in a `To Figma · Tokens` collection, bound where they apply.
- **Component detection** for structures that repeat clearly enough to be judged equivalent, plus a
  **Design System Only** bundle mode that imports tokens without page layers.
- Tokens keep their source CSS names where the CSS exposes them, so explicit and inferred values
  stay distinguishable.

Token provenance, aliases, cross-page reuse and component variants still have open acceptance work;
the [roadmap](ROADMAP.md) tracks each one.

### Image Reference

The plugin's **Image Reference** tab has two levels of capability:

- **Raster reference import — implemented and verified.** Upload, drag and drop, or paste a PNG,
  JPEG, GIF, WebP or AVIF image. The plugin validates the image, resamples anything above 4096 px,
  and imports one native frame with an image fill. The report says
  `Pipeline B · Raster image reference only` because the pixels are not editable DOM layers.
- **Image-to-design reconstruction — in progress, not shipped.** The tab exposes four mode controls
  (`Smart Auto Layout`, `Visual Fidelity`, `Design System Only`, `Image Only`), progress and OCR
  language controls, and the repository contains shared reconstruction plan types plus local worker
  modules for preprocessing, OCR with Tesseract.js, region detection, classification, layout
  inference, style extraction and plan assembly. The plugin orchestrator currently returns
  `Not yet implemented`, creates no editable reconstruction nodes, and has no Figma Desktop
  acceptance evidence yet. No cloud service or external API key is involved. See the
  [implementation audit](docs/image-reference-audit.md) and
  [architecture](docs/image-reconstruction-architecture.md).

## How it works

```
Website  →  Capture  →  Clipboard or bundle  →  Figma plugin  →  Editable layers
```

1. Click the toolbar icon on the tab you want. The picker reads that tab through the `activeTab`
   grant you just gave it, so no site is pre-authorised.
2. Choose an element, a multi-selection, the full page or the visible region, and your viewports.
   Turn on **Map states** when an inline SVG map changes a tooltip or popup on hover.
3. The extension renders each viewport, serialises the document, and measures fonts, boxes, paint,
   assets, scroll content and graphical surfaces.
4. Small captures go to the clipboard; large ones are saved as a bundle file the plugin opens.
   The optional bridge changes only this handoff, and only for localhost/loopback URLs.
5. The plugin unpacks and validates the bundle inside a transaction you can cancel or roll back,
   rebuilds native nodes, applies Auto Layout, vectors, styles and prototype reactions, and reports
   what it imported and what stayed approximate.

The same shared capture engine drives the picker and the bridge: responsive jobs resize the real
window, restore state in `finally`, and keep an exclusive session lock with heartbeat and stale-job
recovery so an interrupted capture cannot leave Chrome or Edge resized.

## Installation

Two packages are needed: the browser extension and the Figma plugin. The bridge is optional and only
required for direct URL import of **localhost/loopback** apps. Full setup, troubleshooting and macOS
notes are in [INSTALL.md](INSTALL.md).

### Download a published release

Get the archives from [the latest release](https://github.com/Dostam-07/To-Figma-Extension/releases/latest).
Each archive contains its own folder, and `SHA256SUMS.txt` on the same release covers all four.

| Archive | Contains | Use it for |
| --- | --- | --- |
| `To-Figma-Browser-Extension.zip` | `extension/` | Capture in Chrome or Edge |
| `To-Figma-Figma-Plugin.zip` | `plugin/` | Import in Figma Desktop |
| `To-Figma-Local-Bridge.zip` | `bridge/` | Optional localhost URL capture |
| `To-Figma-Complete.zip` | all of the above plus `INSTALL.md` | One download for everything |

### Install the browser extension

1. Extract `To-Figma-Browser-Extension.zip` anywhere you can keep it.
2. Open `chrome://extensions` or `edge://extensions`.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select the extracted `extension` folder — the one containing
   `manifest.json`.
5. Pin **To Figma · Local** to the toolbar.

### Install the Figma plugin

1. Extract `To-Figma-Figma-Plugin.zip`.
2. Open Figma Desktop (development plugins are not available in the browser app).
3. Choose **Plugins → Development → Import plugin from manifest…**
4. Select `plugin/manifest.json` from the extracted archive.
5. Run **To Figma · Local**, then paste your capture into **Clipboard**, or use **Open bundle
   file**.

<a id="build-the-project"></a>

### Build from source

Node.js 24 or newer.

```bash
npm ci
npm run package
```

That produces `dist/extension`, `dist/plugin`, `dist/bridge`, the four archives in `dist/`, and
`dist/SHA256SUMS.txt`. Load `dist/extension` and import `dist/plugin/manifest.json` exactly as with
the release archives. `npm run build` alone builds without packaging; `npm run verify:docs`,
`npm run verify:plugin` and `npm run verify:release` cover documentation, the Figma bundle and the
archives.

### Quick start

1. Open the page you want in Chrome or Edge and click **To Figma · Local**.
2. Pick an element, or press **Full page**, and choose your viewports.
3. For an inline SVG map with hover states, enable **Map states** before copying.
4. Click **Copy to Figma**, or **Save bundle** for large captures.
5. In Figma Desktop, run the plugin, paste into **Clipboard**, and import.
6. Read the report: fonts, assets, geometry warnings, map summary, prototype reactions and any
   structural defect.

## Localhost and private applications

The extension is not limited to public sites. Because it works from the active tab, the same path
covers `localhost`, a staging URL, an authenticated dashboard or a design review build. It asks for
no host patterns and no permanent site access; the grant is the click you make on that tab.

For repeated URL-driven capture of **localhost/loopback URLs** there is an optional loopback bridge.
Start it, pair the extension once, and the plugin can request a capture for a permitted localhost
page instead of you copying and pasting. It listens on `127.0.0.1` with a per-session token and
rejects published internet URLs. See
[the install guide](INSTALL.md#pair-and-import-localhost) for setup.

**For published websites, you never need the bridge.** Use guided browser capture directly from the
extension.

## Privacy and permissions

The extension requests four permissions and nothing else. There are no host patterns, no
`<all_urls>`, no `debugger` access and no optional API permissions.

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Temporary access to the tab whose toolbar icon you clicked. It expires when you navigate away or close the tab, so no site is pre-authorised. |
| `scripting` | Injects the picker and the capture walk into that one tab, and reads the measurements back out. |
| `storage` | Remembers your capture preferences (selected viewports, scope, budgets, Map states) between sessions. |
| `alarms` | Wakes the service worker to clear an interrupted capture's lock and restore the window, so a crashed job cannot leave the browser resized. |

- **The page is read when you ask.** Nothing is captured in the background, and nothing is uploaded:
  there is no To Figma server to upload to.
- **Capture content leaves the browser only through your clipboard or a file you save.**
- **Form values are excluded** by selector. Visible text, images and rendered secrets are not
  filtered — the exact boundary is in [known limitations](KNOWN_LIMITATIONS.md).
- **The bridge is loopback-only** and token-authenticated; it is off unless you start it.
- **No conversion service is called.** The current raster reference import validates and resamples
  the image locally. The in-progress OCR workers use Tesseract.js; its worker, core and language
  assets would need to be bundled locally before that pipeline can ship because the plugin manifest
  allows no remote hosts.

## Roadmap

[ROADMAP.md](ROADMAP.md) is the authoritative list, with an acceptance condition for every item
and the evidence behind each checked box. The tables here mirror it so the README shows the whole
picture: what is done and verified, what ships but still needs its acceptance pass, what is in
progress, and what is still planned.

**How to read the status column**

- **Implemented and verified** — ships, and an automated check, packaging parity result or
  recorded Figma Desktop trial passed. A checked box means the acceptance condition passed.
- **Implemented, verification pending** — ships and is exercised by tests, but the acceptance
  pass (usually a real Figma Desktop editing or import session) is still open.
- **In progress** — actively being built; not safe to rely on yet.
- **Planned** — designed or scoped, not built.

### Done and verified today

- [x] Figma plugin development import on a real bundle, with the distributed manifest
- [x] Clipboard transfer with a checksummed envelope
- [x] Reproducible packaging: archives rebuild byte-for-byte across Linux and Windows
- [x] CI green on both platforms, including the Figma bundle gate and the documentation gate
- [x] Local-first architecture: no cloud service, account or API key required
- [x] Text overlap elimination on the recorded IANA desktop trial
- [x] Pixel-diff attribution tooling separating flat-colour error from glyph-edge disagreement
- [x] Image Reference raster import: one native frame with an image fill and a raster-only warning

Everything below that is unchecked remains open, including features that already work but still
need their recorded acceptance pass.

### Foundation

| Status | Item | Acceptance condition and current evidence |
| --- | --- | --- |
| Implemented, verification pending | [ ] Browser extension (Chrome, Edge, MV3) | Installed build captures a real public site in both browsers with the distributed manifest; automated browser runs use Chromium and Edge |
| Implemented and verified | [x] Figma plugin development import | Published desktop trial imported the distributed plugin manifest and a real IANA bundle: 96 layers, 38 text, 33 Auto Layout, 0 unexpected overlaps |
| Implemented and verified | [x] Clipboard transfer | Automated browser tests copy a checksummed envelope and the plugin parses it |
| Implemented, verification pending | [ ] Optional loopback bridge | Authenticated bridge captures a real localhost tab end to end in the current build; published URLs are rejected |
| Implemented, verification pending | [ ] Responsive capture (up to 12 viewports) | Three viewports captured on a real site, restored, and imported; cancelled jobs restorable |
| Implemented and verified | [x] Reproducible packaging | Consecutive package runs produce identical SHA-256 and every archive entry matches the built files |
| Implemented and verified | [x] CI stability | Consecutive runs on `main` are green, including the Figma bundle gate and the docs gate |
| Implemented, verification pending | [ ] Windows developer path | `npm run check`, `build` and the Figma bundle gate pass on a Windows runner |
| Implemented and verified | [x] Local-first architecture (no cloud services) | Core features work without internet, external API keys or accounts |

### Native conversion quality

| Status | Item | Acceptance condition and current evidence |
| --- | --- | --- |
| Implemented, verification pending | [ ] Element, full-page and visible-region capture | Region capture verified against a real page at a non-zero scroll offset |
| Implemented, verification pending | [ ] Editable text ownership | One source element produces exactly one text layer, reflows on edit, no duplicate extraction |
| Implemented and verified | [x] Text overlap elimination | Recorded desktop import reported 46 source text segments, 0 unexpected overlaps and 0 overflowing text boxes on the IANA page |
| Implemented, verification pending | [ ] Accurate text wrapping | Native wrap matches the browser's line count within tolerance at three widths |
| Implemented, verification pending | [ ] Font mapping and substitution reporting | Missing faces are reported with the resolved fallback and never abort silently |
| Planned | [ ] Semantic document-flow Auto Layout (CSS flow, not measurement) | A layout rule derived from CSS flow reproduces reflow the measured geometry cannot predict. This is not built and is not the same as inferred Auto Layout |
| Implemented, verification pending | [ ] Inferred Auto Layout from measured flex geometry, with CSS margins | Normal flow reconstructs as nested native Auto Layout from measured geometry and recorded margins, and an inserted node reflows its siblings |
| Implemented, verification pending | [ ] Hug / Fill / Fixed sizing | A label grows its button in Figma exactly as in the browser |
| Implemented, verification pending | [ ] Flex wrapping and gaps | Native wrap is used only where packing matches; otherwise the layout stays measured and says why |
| Implemented, verification pending | [ ] CSS Grid pixel tracks and spans (subset) | Disjoint cell placements map to native Grid with fixed pixel tracks and spans |
| Planned | [ ] Intrinsic and fractional Grid tracks | `fr` units, auto tracks and padded grids reproduce the browser's track sizing |
| Implemented, verification pending | [ ] Maps, canvas and WebGL surfaces | Readable canvases stay image fills; blank or tainted canvases, unreadable tile grids and map iframes capture a scoped compositor PNG with diagnostics, keeping DOM, SVG and layout native. Figma Desktop candidate evidence covers Leaflet, MapLibre, Google Maps, ArcGIS, Bing and an embedded OSM iframe; published-release verification pending |
| Implemented, verification pending | [ ] Map hover states and prototype reactions | Inline SVG map tooltip/popup hover states become up to four real re-captured variants and the plugin writes ON_CLICK prototype navigation reactions between state frames. Candidate desktop import verified 4 reactions created on the Shikshagraha dashboard; prototype playback, manual vector editing and non-map states remain open |
| Implemented, verification pending | [ ] Nested scroll capture | Nested scrollable content keeps its offsets and mounted rows through import |
| Implemented, verification pending | [ ] Geometry validation and repair | Box error is reported per import; repair never rasterises a subtree to pass a threshold |
| Implemented and verified | [x] Pixel-diff attribution | Diff CLI separates flat-colour error from glyph-edge disagreement |

### Competitive parity

| Status | Item | Acceptance condition |
| --- | --- | --- |
| Planned | [ ] Advanced typography (variable fonts, shaping, vertical writing) | Native text matches measured metrics for the tested scripts |
| Planned | [ ] Theme and locale capture | Captures in light/dark and a non-default locale with the state restored after capture |
| Planned | [ ] Batch import across tabs | Explicitly selected tabs import in one reviewed queue |
| Planned | [ ] HTML, MHTML and archive import | Local file import in an isolated rendering context with asset resolution |
| Planned | [ ] High-resolution asset extraction | Source-density assets import at full resolution with readable provenance |
| Planned | [ ] Matched benchmark against html.to.design | Same page, same viewports, same export settings, published with method |

### Design system intelligence

| Status | Item | Acceptance condition and current evidence |
| --- | --- | --- |
| Implemented, verification pending | [ ] Paint and text style extraction | Styles created in a real file match measured values one to one |
| Implemented, verification pending | [ ] CSS custom property and variable creation | Values land in a named collection and rebind on change |
| Implemented, verification pending | [ ] Design System Only mode | Tokens import with zero page layers |
| In progress | [ ] Semantic token provenance | Every token carries its CSS origin or is marked inferred |
| Planned | [ ] Variable aliases and existing style reuse | Re-import maps to existing styles instead of duplicating |
| Planned | [ ] Component variants | Repeated structures with state differences produce a component set |
| Planned | [ ] Shared foundations across pages | Two pages of one product reuse one token set |
| Implemented and verified | [x] Image Reference raster import | PNG, JPEG and GIF uploads import as one native frame with an image fill; files over 4096 px are resampled and report a raster-only warning; covered by the plugin image-tab browser test |
| Implemented, verification pending | [ ] Image Reference reconstruction pipeline | `shared/image-analysis.ts` performs offline canvas pixel segmentation (cards, rows/columns, buttons, dividers, geometric text blocks, cropped sub-images) into `plugin/render.ts`; automated test passes, Figma Desktop verification pending |

### Advanced workflows

| Status | Item | Acceptance condition |
| --- | --- | --- |
| Planned | [ ] Interactive state capture (hover, focus, open menu) | States are recorded by explicit user action, never simulated. The map-only hover tooltip/popup slice is tracked under Native conversion quality; general component states remain planned |
| Planned | [ ] Native prototype connections | Documented interactions become supported Figma reactions. Map state navigation reactions are tracked under Native conversion quality; general prototype wiring remains planned |
| Planned | [ ] Non-destructive re-import | Re-import reconciles with manual edits and never overwrites them |
| Planned | [ ] Design synchronisation | A source change is reviewable as a diff before it is applied |
| Planned | [ ] Local developer API | Authenticated, loopback-only, documented and opt-in |
| Planned | [ ] Optional MCP integration | Built on the local API after the bridge reliability gates pass |

## Known limitations

To Figma is under active development and reconstruction is not pixel-perfect. The full capability
matrix, per-feature boundaries and measurement method are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

- **Visual diff is above the 2% gate** on the recorded IANA desktop trial: 2.4349 % changed pixels,
  of which 95.99 % sits beside ink edges. Attribution explains the gap; it does not prove the
  remaining differences are harmless.
- **Not every CSS feature maps to a native node.** Radial and conic gradients, masks, filters, 3D
  transforms, multiple background layers and offset crops are approximated or omitted with a warning.
- **Text shaping is partial.** Mixed styles, links and per-run line height are preserved; vertical
  writing, RTL normalisation and some generated content differ. Unavailable fonts resolve to
  reported fallbacks, usually Inter, and the substituted metrics can grow lines.
- **Maps keep a raster base where the pixels are not accessible.** Canvas/WebGL and cross-origin
  iframe base maps are image fills; map hover states are limited to four changing tooltip/popup
  surfaces on inline SVG maps, labels come only from the changed surface, and Figma prototype
  reactions are click-triggered navigation, not hover playback or simulated zoom.
- **Image Reference text recognition uses offline geometric blocks.** `shared/image-analysis.ts`
  reconstructs frames, Auto Layout containers, buttons, colors and cropped image regions locally
  without network OCR; detected text lines emit editable geometric text placeholders to edit manually.
- **Design system provenance is partial.** Styles and variables come from measured CSS names where
  available, but aliases, cross-page reuse, variants and re-import binding are planned.
- **Virtualised lists only capture mounted rows.** Nothing is force-loaded, and lazy content can
  change during a slow traversal.
- **Viewport presets depend on window bounds.** A size the browser cannot reach is reported by name,
  never faked; opt-in live-frame reloads can reload app state.
- **Figma Desktop is required** for the plugin, and desktop WebGL memory is Figma's limit, not ours.
- **Some desktop editing checks remain open.** Text editing, adding/removing children, reflow-driven
  Hug growth, cancellation with rollback and the browser-extension clipboard route have automated
  coverage or partial desktop observations, but not a completed human acceptance pass in Figma
  Desktop.

## Development and contributing

Contributions are welcome — bug reports with a real page and viewport are especially useful.

```bash
npm ci
npm run build      # extension and plugin
npm test           # typecheck, documentation gate, build, automated tests
npm run package    # four archives plus SHA256SUMS.txt, verified
```

- [CONTRIBUTING.md](CONTRIBUTING.md) — workflow, scope and review expectations.
- [docs/testing.md](docs/testing.md) — what each test proves and the native acceptance protocol.
- [docs/architecture.md](docs/architecture.md) — module boundaries and data flow.
- [docs/decisions.md](docs/decisions.md) — why the build is shaped this way.
- [docs/image-reconstruction-architecture.md](docs/image-reconstruction-architecture.md) — planned
  Image Reference pipeline design and current status.
- [docs/image-reference-audit.md](docs/image-reference-audit.md) — what the Image Reference tab does
  today and what remains.
- [docs/REQUIREMENTS_MATRIX.md](docs/REQUIREMENTS_MATRIX.md) — master requirements traceability matrix.
- [docs/progress.md](docs/progress.md) — recorded desktop evidence and engineering notes.
- [CHANGELOG.md](CHANGELOG.md) — released changes.
- [SECURITY.md](SECURITY.md) — reporting a vulnerability.

The project follows a **real data only** rule: no demo applications, fabricated captures or mock
product evidence. Test fixtures live in the regression suite and never appear in a package or a
product screenshot.

## License

[MIT](LICENSE). Third-party notices ship with every archive.

# To Figma

<p align="center">
  <img src="docs/media/logo.svg" alt="To Figma: a browser window with a stack of editable layers" width="104" height="104">
</p>

<h3 align="center">From the web to editable design.</h3>

<p align="center">
  Open-source, local-first website-to-Figma converter. Capture a rendered page or a localhost app
  and get native Figma layers: editable text, Smart Auto Layout, responsive viewports and optional
  design system extraction.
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

<a href="#see-it">See it</a> ·
<a href="#capture">Capture</a> ·
<a href="#responsive-capture">Responsive</a> ·
<a href="#editable-figma-output">Figma output</a> ·
<a href="#design-system-extraction">Design systems</a> ·
<a href="#installation">Install</a> ·
<a href="#roadmap">Roadmap</a> ·
<a href="#known-limitations">Limitations</a>

No To Figma account, subscription, import credit or cloud conversion service is involved. The
extension reads the tab you point it at, the plugin builds the nodes locally, and the capture moves
between them through your clipboard or a file. Figma itself is still Figma: the plugin runs in Figma
Desktop and your file syncs under your own plan and network.

**Current version: 0.3.13** — extension and plugin are versioned together.

## See it

<p align="center">
  <img src="docs/media/picker-element-selection.webp" alt="The To Figma picker over the live IANA Example Domains page with the h1 heading selected and its measured size shown" width="820">
</p>

<p align="center"><sub>The picker on a live public page: element selected, measured size, capture scope and viewport panel.</sub></p>

The pair below alternates a live browser capture of the [IANA Example Domains page](https://www.iana.org/help/example-domains)
at 390 px with the frame the plugin built and Figma exported at 1×, recorded during the native trial
logged in [the progress record](docs/progress.md). Text stayed editable and the layout stayed native.

<p align="center">
  <img src="docs/media/iana-mobile-comparison.gif" alt="Alternating screenshots of the IANA page as captured in the browser and as the imported frame after Figma exported it" width="390">
</p>

<p align="center"><sub>Browser capture ↔ imported frame exported from Figma. <a href="docs/media/iana-mobile-figma.png">Static export</a></sub></p>

| | |
| --- | --- |
| <img src="docs/media/picker-responsive-viewports.webp" alt="Viewport panel with Desktop / Web, Tablet portrait and Mobile selected and the Capture 3 Viewports button ready" width="520"> | <img src="docs/media/picker-copy-confirmation.webp" alt="The picker reporting that the capture was copied, with the selected heading highlighted on the page" width="520"> |
| <sub>Three viewports selected in one job. Sizes stay editable.</sub> | <sub>A completed capture, ready to paste into the plugin.</sub> |

Screenshots are regenerated from the shipping extension on a live page by
[`scripts/media.mjs`](scripts/media.mjs). Figma-side measurements — the layer tree, Auto Layout
properties, per-import diagnostics — are produced by the plugin's own import report; screenshots of
those panels are added after the next desktop trial rather than mocked today.

## Capture

- **Element, multi-selection, full page or visible region** — pick a subtree, the whole document, or
  exactly what the current viewport shows.
- **Real rendered DOM and CSS** — computed styles, box geometry, colour, opacity and readable assets
  come from the live document.
- **Hover inspection** — parent and child arrows, breadcrumbs, role, padding, margin and gap
  readouts while you choose.
- **Shadow DOM and same-origin frames** are traversed; closed roots and cross-origin documents are
  reported, never bypassed.
- **Maps and graphical surfaces** — readable canvases import as image fills; blank or tainted
  canvases, unreadable tile grids and map iframes capture the visible surface as a scoped image fill
  inside a native map frame, with diagnostics. Accessible map markers, vector overlays, popups,
  controls, attribution and text stay native and editable; the report lists native overlays per map
  provider and the state discovered in DOM attributes or permalinks. Base geometry painted only into
  WebGL or a cross-origin frame stays raster and is not claimed as editable.
- **Authenticated and private pages** work through the tab grant you give by clicking the toolbar
  icon. Pages that block injection, live in cross-origin frames, or render through WebGL have the
  limits listed in [known limitations](KNOWN_LIMITATIONS.md).

## Responsive capture

Select the presets you need and the extension runs them as one job:

- **Current viewport, Desktop / Web, Tablet, Mobile and custom sizes**, up to twelve viewports.
- Each viewport is a real render: the window is resized, the page settles, then it is captured.
- **Review before import**: completed viewports are listed with their sizes; retry only the ones
  that failed, recapture the set, or discard it. A bundle is never auto-copied while a viewport is
  missing.
- **State is restored afterwards** — window bounds, state, zoom and every scroll position, in
  `finally`, including after a cancel or a worker restart.
- **Unreachable sizes are named**, never substituted. On a small display the documented fallback is
  the browser's Device Toolbar with a **Current viewport** capture.

## Editable Figma output

The plugin does not paste pictures of a website. It builds Figma nodes:

- Frames, rectangles, text, images and vectors as native layer types.
- **Text that reflows when you edit it**, with styled ranges and links preserved where the browser's
  own ranges allow.
- **Auto Layout for normal document flow**, sized Hug / Fill / Fixed from measured geometry, so a
  button that grows because of its label still behaves that way in Figma.
- Independent fills, strokes, radii and effects rather than a flattened group.
- A **report** with node counts, font substitutions, omitted assets, clipping, the largest geometry
  deltas and any structural defect the audit found, so a mismatch is visible instead of silent.

Visual fidelity is measured, not asserted. The page-level pixel diff on the recorded trials is still
above the 2% gate; attribution puts the residue beside glyph edges rather than in layout. That
measurement explains the gap, it does not prove the remaining differences are harmless — read
[known limitations](KNOWN_LIMITATIONS.md) for the current numbers and method.

## Design system extraction

Opt-in and off by default:

- **Paint and text styles** built from the values the page actually uses.
- **Variables** in a `To Figma · Tokens` collection, bound where they apply.
- **Component detection** for structures that repeat clearly enough to be judged equivalent, plus a
  **Design System Only** mode that imports tokens without page layers.
- Tokens keep their source CSS names where the CSS exposes them, so explicit and inferred values
  stay distinguishable.

Token provenance, aliases, cross-page reuse and component variants still have open acceptance work;
the [roadmap](ROADMAP.md) tracks each one.

## How it works

```
Website  →  Capture  →  Clipboard or bundle  →  Figma plugin  →  Editable layers
```

1. Click the toolbar icon on the tab you want. The picker reads that tab through the `activeTab`
   grant you just gave it, so no site is pre-authorised.
2. Choose an element, a multi-selection, the full page or the visible region, and your viewports.
3. The extension renders each viewport, serialises the document, and measures fonts, boxes, paint and
   assets.
4. Small captures go to the clipboard; large ones are saved as a bundle file the plugin opens.
5. The plugin rebuilds the page as native nodes inside a transaction you can cancel or roll back.

The optional bridge changes step 4 only: the plugin asks a local service for a queued capture from
your authorised tab.

## Installation

Two packages are needed: the browser extension and the Figma plugin. The bridge is optional.

### Download a published release

Get the archives from [the latest release](https://github.com/Dostam-07/To-Figma-Extension/releases/latest).
Each archive contains its own folder, and `SHA256SUMS.txt` on the same release covers all four.

| Archive | Contains | Use it for |
| --- | --- | --- |
| `To-Figma-Browser-Extension.zip` | `extension/` | Capture in Chrome or Edge |
| `To-Figma-Figma-Plugin.zip` | `plugin/` | Import in Figma Desktop |
| `To-Figma-Local-Bridge.zip` | `bridge/` | Optional automated URL capture |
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
3. Click **Copy to Figma**, or **Save bundle** for large captures.
4. In Figma Desktop, run the plugin, paste into **Clipboard**, and import.
5. Read the report: fonts, assets, geometry warnings and any structural defect.

## Localhost and private applications

The extension is not limited to public sites. Because it works from the active tab, the same path
covers `localhost`, a staging URL, an authenticated dashboard or a design review build. It asks for
no host patterns and no permanent site access; the grant is the click you make on that tab.

For repeated URL-driven capture there is an optional loopback bridge. Start it, pair the extension
once, and the plugin can request a capture for a permitted page instead of you copying and pasting.
It listens on `127.0.0.1` with a per-session token. See
[the install guide](INSTALL.md#pair-and-import-localhost) for setup.

## Privacy and permissions

The extension requests four permissions and nothing else. There are no host patterns, no
`<all_urls>`, no `debugger` access and no optional API permissions.

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Temporary access to the tab whose toolbar icon you clicked. It expires when you navigate away or close the tab, so no site is pre-authorised. |
| `scripting` | Injects the picker and the capture walk into that one tab, and reads the measurements back out. |
| `storage` | Remembers your capture preferences (selected viewports, scope, budgets) between sessions. |
| `alarms` | Wakes the service worker to clear an interrupted capture's lock and restore the window, so a crashed job cannot leave the browser resized. |

- **The page is read when you ask.** Nothing is captured in the background, and nothing is uploaded:
  there is no To Figma server to upload to.
- **Capture content leaves the browser only through your clipboard or a file you save.**
- **Form values are excluded** by selector. Visible text, images and rendered secrets are not
  filtered — the exact boundary is in [known limitations](KNOWN_LIMITATIONS.md).
- **The bridge is loopback-only** and token-authenticated; it is off unless you start it.

## Roadmap

[ROADMAP.md](ROADMAP.md) is the authoritative list, with an acceptance condition per item. Milestones
in this order: verified work first, then what ships but still needs its acceptance pass.

**Verified and delivered**

- [x] Clipboard transfer with a checksummed envelope
- [x] Reproducible packaging: archives rebuild byte-for-byte across Linux and Windows
- [x] CI green on both platforms, including the Figma bundle gate and the documentation gate
- [x] Figma plugin imports the distributed manifest — recorded desktop trial, see [the progress record](docs/progress.md)
- [x] Element and full-page capture, image fills, borders and radii

**Implemented, acceptance pending**

- [ ] Editable text ownership and per-run line height on a fresh desktop trial
- [ ] Auto Layout wrapping, Hug / Fill / Fixed behaviour and parent reflow on a real page
- [ ] Three real viewports captured in one job, restored, and imported
- [ ] Design system extraction in a real Figma file: styles, variables, components
- [ ] Optional bridge capture end to end on an authenticated localhost app

**In progress**

- [ ] Text overlap elimination with zero unexplained overlaps on the acceptance page
- [ ] Token provenance: every token carries its CSS origin or is marked inferred

**Planned**

- [ ] Semantic document-flow Auto Layout beyond the current measured-geometry rules
- [ ] Full CSS Grid and Flexbox track behaviour
- [ ] Theme and locale capture, batch import, HTML/MHTML import, high-resolution assets
- [ ] Interactive state capture, prototype links, non-destructive re-import
- [ ] Local developer API and optional MCP integration

## Known limitations

To Figma is under active development and reconstruction is not pixel-perfect.

- **Visual diff is above the 2% gate** on the recorded trials; attribution points at text
  antialiasing rather than layout, which explains the gap but does not excuse it.
- **Not every CSS feature maps to a native node.** Radial and conic gradients, masks, filters, 3D
  transforms, multiple background layers and offset crops are approximated or omitted with a warning.
- **Text shaping is partial.** Mixed styles and links are preserved; vertical writing, RTL
  normalisation and some generated content differ.
- **Virtualised lists only capture mounted rows.** Nothing is force-loaded.
- **Viewport presets depend on window bounds.** Unreachable sizes are reported, not faked.
- **Figma Desktop is required**, and desktop WebGL memory is Figma's limit, not ours.

The full capability matrix, per-feature boundaries and the measurement method are in
[known limitations](KNOWN_LIMITATIONS.md); engineering evidence is under [docs](docs/).

## Development and contributing

Contributions are welcome — bug reports with a real page and viewport are especially useful.

```bash
npm ci
npm run build      # extension and plugin
npm test           # typecheck, documentation gate, build, 69 automated tests
npm run package    # four archives plus SHA256SUMS.txt, verified
```

- [CONTRIBUTING.md](CONTRIBUTING.md) — workflow, scope and review expectations.
- [docs/testing.md](docs/testing.md) — what each test proves, and the native protocol.
- [docs/architecture.md](docs/architecture.md) — module boundaries and data flow.
- [docs/decisions.md](docs/decisions.md) — why the build is shaped this way.
- [CHANGELOG.md](CHANGELOG.md) — released changes.
- [SECURITY.md](SECURITY.md) — reporting a vulnerability.

The project follows a **real data only** rule: no demo applications, fabricated captures or mock
product evidence. Test fixtures live in the regression suite and never appear in a package or a
product screenshot.

## License

[MIT](LICENSE). Third-party notices ship with every archive.

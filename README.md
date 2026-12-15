# To Figma

<p align="center">
  <img src="docs/media/logo.svg" alt="To Figma: a browser window with a stack of editable layers" width="112" height="112">
</p>

<h3 align="center">From the web to editable design.</h3>

<p align="center">
  An open-source, local-first website-to-Figma converter. Capture rendered websites and
  localhost applications as native editable Figma layers, with responsive viewports, Smart
  Auto Layout and optional design system extraction.
</p>

<p align="center">
  <a href="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml"><img alt="Build status" src="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/Dostam-07/To-Figma-Extension/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Dostam-07/To-Figma-Extension?label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/Dostam-07/To-Figma-Extension?label=license"></a>
  <img alt="Chrome and Edge, Manifest V3" src="https://img.shields.io/badge/browser-Chrome%20%7C%20Edge-4285F4">
  <img alt="Requires Figma Desktop" src="https://img.shields.io/badge/figma-desktop%20plugin-F24E1E">
</p>

<p align="center">
  <a href="#installation">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#responsive-capture">Responsive capture</a> ·
  <a href="#editable-figma-output">Figma output</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#known-limitations">Limitations</a> ·
  <a href="INSTALL.md">Full install guide</a>
</p>

The capture and conversion workflow needs no To Figma account, subscription, commercial import
credit or cloud conversion service. The browser extension reads the page it is pointed at, the
local plugin builds Figma nodes, and the result travels between them through your clipboard or a
local file. Figma itself is still Figma: the plugin runs inside Figma Desktop and your file syncs
according to your own Figma plan and network.

**Current version: 0.3.7** — extension and plugin are versioned together.

## See it

<p align="center">
  <img src="docs/media/picker-element-selection.webp" alt="The To Figma picker over the live IANA Example Domains page, with the h1 heading selected and its measured size shown" width="820">
</p>

<p align="center"><sub>The picker on a live public page: element selected, measured size, capture scope and viewport panel.</sub></p>

The comparison below alternates a live browser capture of the [IANA Example Domains page](https://www.iana.org/help/example-domains)
at 390 px with the frame the plugin built for it and Figma exported at 1×. This pair comes from the
native trial recorded in [the progress log](docs/progress.md): text stayed editable and the layout
stayed native.

<p align="center">
  <img src="docs/media/iana-mobile-comparison.gif" alt="Alternating screenshots of the IANA page as captured in the browser and as the imported frame after Figma exported it" width="390">
</p>

<p align="center"><sub>Browser capture ↔ imported frame exported from Figma. <a href="docs/media/iana-mobile-figma.png">Static export</a></sub></p>

| | |
| --- | --- |
| <img src="docs/media/picker-responsive-viewports.webp" alt="Viewport panel with Desktop / Web, Tablet portrait and Mobile selected and the Capture 3 Viewports button ready" width="520"> | <img src="docs/media/picker-copy-confirmation.webp" alt="The picker reporting that the capture was copied, with the selected heading highlighted on the page" width="520"> |
| <sub>Three viewports selected in one job. Sizes stay editable.</sub> | <sub>A completed capture, ready to paste into the plugin.</sub> |

Screenshots come from the shipping extension on a live site via
[`scripts/media.mjs`](scripts/media.mjs); nothing in them is mocked.

## Features

Status labels are the project's own and are kept honest: **Verified** means an automated or recorded
check passes, **Implemented** means it ships but its acceptance pass is still open, and **Partial**
names a real boundary. The full matrix is in [known limitations](KNOWN_LIMITATIONS.md).

### Capture

- **Full page, element and visible-region capture** — pick a subtree, the whole document, or what
  the viewport actually shows. *Verified* for element and full page.
- **Multi-select and hover inspection** — parent and child arrows, breadcrumbs, role, padding,
  margin and gap readouts. *Implemented.*
- **Real rendered DOM and CSS** — computed styles, box geometry, colour, opacity and readable
  assets come from the live document, not from markup guesses. *Verified.*
- **Authenticated and private pages** — through the active-tab permission you grant by clicking the
  toolbar icon on that tab. *Implemented.*
- **Localhost applications** — the same active-tab path works on `localhost`, staging hosts and
  private apps. It is not a guarantee for every site: pages that block injection, live inside
  cross-origin frames, or render through WebGL behave differently, and those boundaries are listed
  in [known limitations](KNOWN_LIMITATIONS.md). *Implemented, with the limits documented.*
- **Shadow DOM and same-origin frames** — open shadow roots and readable iframes are traversed;
  closed roots and cross-origin documents are reported, never bypassed. *Verified.*

### Responsive capture

- **Current viewport, Desktop / Web, Tablet, Mobile and custom sizes** — up to twelve viewports in a
  single job. *Implemented.*
- **Genuine re-rendering per viewport** — the extension resizes the real browser window, waits for
  the page to settle, captures, then restores window bounds, state, zoom and scroll in `finally`.
- **Review before import** — completed viewports are listed with their sizes; you can retry only the
  ones that failed, recapture the set, or discard it. A bundle is never auto-copied while a viewport
  is still missing.
- **Honest failure reporting** — a viewport that cannot be reached is named with the reason instead
  of being silently substituted. On a small display, the documented fallback is the browser's own
  Device Toolbar plus **Current viewport**.

### Editable Figma output

- **Editable text** — compatible inline formatting becomes one text layer with native style and
  hyperlink ranges. *Implemented.*
- **Native frames and Auto Layout** — row and column Smart Auto Layout with measured gaps and
  Hug / Fill / Fixed sizing where the geometry supports it. *Implemented.*
- **Images, SVG and canvas** — image fills for readable assets, sanitised inline SVG through
  `createNodeFromSvg`, and readable `<canvas>` rasterised to a fill. *Verified.*
- **Borders, radii, shadows** — inside strokes, per-corner radii and native effects where CSS and
  Figma agree. *Verified.*
- **Grid and wrapping** — disjoint cell placements map to native Grid with pixel tracks and spans;
  compatible flex wrapping uses native Wrap. *Partial.*

### Design system extraction

Opt-in and off by default:

- **Colour and text styles** built from the values the page actually uses. *Implemented.*
- **Variables** inside a named collection, bound to fills and spacing. *Implemented.*
- **Component detection** from repeated structures, plus a **Design System Only** mode that imports
  tokens without page layers. *Implemented, verification pending.*
- Tokens keep their source CSS names where the CSS exposes them, so explicit and inferred values
  stay distinguishable.

### Local-first workflow

- **Clipboard transfer** by default, over a checksummed capture envelope.
- **Saved capture bundles** for anything above the configurable clipboard budget (24 MiB by
  default): the picker writes a file and the plugin's **Open bundle file** reads it.
- **Optional loopback bridge** (`127.0.0.1` plus a session token) for URL-driven capture. A
  convenience, never a requirement.
- **No server, no account, no import credits.** The limits are yours: memory, clipboard capacity
  and Figma's own constraints.

## How it works

```
Website  →  Capture  →  Clipboard or bundle  →  Figma plugin  →  Editable layers
```

1. **Point the extension at a page.** Click the toolbar icon on the tab you want. The picker reads
   that tab through the `activeTab` grant you just gave it, so no site is pre-authorised.
2. **Choose what to capture.** An element, a multi-selection, the full page, or just the visible
   region — plus one or more viewports.
3. **Capture.** The extension renders each viewport, serialises the document, and measures fonts,
   boxes, paint and assets into a capture envelope.
4. **Hand it over.** Small captures go to the clipboard; large ones are saved as a bundle file.
5. **Import in Figma.** The plugin rebuilds the page as native nodes — frames, text, Auto Layout,
   fills — inside a transaction you can cancel or roll back.

The optional bridge changes only step 4: instead of a paste, the plugin asks the local bridge for a
queued capture from your authorised tab.

## Responsive capture

Sites are usually judged at more than one width. Select the presets you need and the extension runs
them as one job:

- Each viewport is a real render: window resized, page settled, then captured.
- Partial results survive a failure or a cancel; **Retry failed** resumes only those viewports.
- The same bundle is reviewed in the plugin, where you can import selected viewports only.
- Window bounds, zoom and every scroll position are restored afterwards, including when the job is
  cancelled or the worker restarts.

Some sizes cannot be reached on some displays — a 1440 × 900 window on a 1280 × 720 screen, for
example. The picker says so per viewport. The documented workaround is the browser's Device Toolbar
with **Current viewport** capture; a same-origin live frame is available behind an explicit opt-in
because it reloads the page.

## Editable Figma output

The plugin does not paste pictures of a website. It builds Figma nodes:

- Frames, rectangles, text, images and vectors as native layer types.
- Text that reflows when you edit it, with styled ranges and links preserved where the browser's own
  ranges allow.
- Auto Layout for normal document flow, sized Hug / Fill / Fixed from measured geometry, so a button
  that grows because of its label still behaves that way in Figma.
- Independent fills, strokes, radii and effects rather than a flattened group.
- A diagnostic report: node counts, font substitutions, omitted assets, clipping and the largest
  geometry deltas, so a mismatch is visible instead of silent.

Visual fidelity is measured, not asserted. The page-level pixel diff on the recorded trials still
exceeds the 2% gate, and attribution shows the residue sitting beside glyph edges rather than in
layout. Numbers and method are in [known limitations](KNOWN_LIMITATIONS.md).

## Design system extraction

Enable it before importing and the plugin also creates:

- **Paint styles** for the colours the page uses.
- **Text styles** for its typography.
- **Variables** in a `To Figma · Tokens` collection, bound where they apply.
- **Components** for structures that repeat clearly enough to be judged equivalent.

**Design System Only** skips the page layers and imports the tokens alone, which is useful for
adopting a site's palette and type scale into an existing file. Token provenance, aliases,
cross-page reuse and component variants still have open acceptance work — see the
[roadmap](ROADMAP.md).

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
5. Read the report at the bottom of the plugin: fonts, assets and geometry warnings.

## Localhost and private applications

The extension is not limited to public sites. Because it works from the active tab, anything your
browser can already render can be captured: `localhost`, a staging URL, an authenticated dashboard,
a design review build. It asks for no host patterns and no permanent site access; the grant is the
click you make on that tab.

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

The authoritative, evidence-linked roadmap is [ROADMAP.md](ROADMAP.md). A summary:

| Area | Verified | Implemented, verification pending | In progress | Planned |
| --- | --- | --- | --- | --- |
| Foundation | Clipboard transfer, packaging parity, CI | Chrome and Edge on real sites, bridge, responsive worker recovery | — | — |
| Native conversion | Element and full-page capture, image fills, borders, diff attribution | Editable text ownership, Auto Layout wrapping, Grid spans, nested scroll | Text overlap elimination | Semantic flow Auto Layout, full CSS Grid and Flexbox |
| Design system | Paint and text styles | Variables, component detection, Design System Only | Token provenance | Aliases, variants, cross-page reuse |
| Workflows | — | Optional bridge | — | Batch import, MHTML import, re-import sync, local API, MCP |

Nothing above is a promise of a date. The project moves when the acceptance checks move.

## Known limitations

To Figma is under active development and reconstruction is not pixel-perfect. The short version:

- **Visual diff is above the 2% gate** on the recorded trials; the residue is dominated by text
  antialiasing differences between two renderers rather than layout error.
- **Not every CSS feature maps to a native node.** Radial and conic gradients, masks, filters, 3D
  transforms, multiple background layers and offset crops are approximated or omitted with a
  warning.
- **Text shaping is partial.** Mixed styles and links are preserved, but vertical writing, RTL
  normalisation and some generated content differ.
- **Virtualised lists only capture mounted rows.** Nothing is force-loaded.
- **Viewport presets depend on window bounds.** Unreachable sizes are reported, not faked.
- **Figma Desktop is required** for the plugin, and desktop WebGL memory is Figma's limit, not ours.

The full capability matrix, per-feature boundaries and the measurement method are in
[known limitations](KNOWN_LIMITATIONS.md); historical engineering evidence is under [docs](docs/).

## Development and contributing

Contributions are welcome — bug reports with a real page and viewport are especially useful.

```bash
npm ci
npm run build      # extension and plugin
npm test           # typecheck, documentation gate, build, 55 automated tests
npm run package    # four archives plus SHA256SUMS.txt, verified
```

- [CONTRIBUTING.md](CONTRIBUTING.md) — workflow, scope and review expectations.
- [docs/testing.md](docs/testing.md) — what each test proves, and the native protocol.
- [docs/architecture.md](docs/architecture.md) — module boundaries and data flow.
- [docs/decisions.md](docs/decisions.md) — why the build is shaped this way.
- [CHANGELOG.md](CHANGELOG.md) — released changes.
- [SECURITY.md](SECURITY.md) — reporting a vulnerability.

The project follows a **real data only** rule: no demo applications, fabricated captures or mock
product evidence. Test fixtures live in the regression suite and are never presented as product
results.

## License

[MIT](LICENSE). Third-party notices ship with every archive.

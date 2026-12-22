# Install To Figma 0.3.20

To Figma ships as a browser extension plus a Figma Desktop development plugin. The optional local
bridge is only needed for repeated URL imports of localhost applications. No account, API key or
cloud conversion service is involved.

## What you need

- Chrome or Edge with Manifest V3 support.
- Figma Desktop for the companion plugin.
- Node.js 24 or newer only if you build from source or run the optional localhost bridge.
- The built or extracted `extension/` and `plugin/` folders. Keep them in a stable place; both
  browsers and Figma remember the folder you select.

The current source build is **0.3.20**. In a Git checkout, run `npm ci` and `npm run package` to create
archives in `dist/`. From the portable source ZIP, run `npm ci`, `npm run build`, and
`node scripts/package.mjs`. The full regression suite and documentation checks require a Git checkout.
You can also download the latest published release archive from the
[releases page](https://github.com/Dostam-07/To-Figma-Extension/releases/latest).
Each archive contains its own folder: `extension/`, `plugin/` or `bridge/`. The matching
`SHA256SUMS.txt` covers all four archives.

| Package | Contains | Select when registering |
| --- | --- | --- |
| `To-Figma-Browser-Extension.zip` | `extension/` | The folder containing `manifest.json`, `worker.js` and `picker.js` |
| `To-Figma-Figma-Plugin.zip` | `plugin/` | `manifest.json` beside `main.js` and `ui.html` |
| `To-Figma-Local-Bridge.zip` | `bridge/` | The launcher for your operating system |
| `To-Figma-Complete.zip` | All three folders | Extract once and use the folders above |

Never load the source `extension/` folder or a test build under `artifacts/` into the browser. The
compiled files live in `dist/extension` (or the extracted release folder).

## Install the extension

### Windows and macOS

1. Extract the release archive, keeping the `extension/` folder together.
2. Open `chrome://extensions` or `edge://extensions`, enable **Developer mode**, choose **Load
   unpacked**, and select the `extension/` folder.
3. Pin **To Figma** to the toolbar. On updates, click **Reload** in the extensions page and reopen
   the picker; the compact dock replaces the older full-width toolbar.
4. Open any page and click the To Figma icon. A compact single-row dock appears at the bottom center
   with three first-run coach steps (Pick page or component, Choose Quick Copy or Copy to Figma,
   Paste in Figma). Dismiss them with **Got it**; reopen from More → **How it works**. Click the
   Figma logo for the Capture menu (Capture page / Capture component, Desktop / Tablet / Mobile /
   Use current viewport).

The dock supports dark and light themes through **More → Settings → Theme**. It needs only
`activeTab`, `scripting`, `storage` and `alarms`; no host permissions are granted. `storage` holds
local preferences, dock position, history, onboarding/shortcuts and worker capture/pairing records;
`alarms` only keeps the optional localhost bridge pairing heartbeat alive in the MV3 service worker
(see [docs/decisions.md](docs/decisions.md)).

## Install the Figma plugin

1. Open Figma Desktop and open a blank Design file.
2. Choose **Plugins → Development → Import plugin from manifest**.
3. Select `plugin/manifest.json` from the extracted release or `dist/plugin`.
4. Run **Plugins → Development → To Figma · Local**. The plugin header should read **To Figma
   0.3.20**.
5. After updating plugin files, close the plugin, restart Figma if the old version remains cached,
   and run the plugin again.

The plugin has four tabs: **Clipboard**, **URL to Figma**, **Image Reference** and **Design System**
(the Design System tab includes the **Design system only** option). Quick Copy does not need the
plugin open at all. The Clipboard tab says **Paste your capture here** and notes **Using Quick Copy?
Paste directly on the Figma canvas, not here**.

## Quick Copy: paste directly onto the canvas (Beta, no plugin needed)

Use Quick Copy (Beta) for one selected element, card or small subtree, or for an explicitly reviewed
Full page with its size estimate (single screen size only). Component paste was re-verified in Figma
Desktop 126.13.5 for the previous build; a Quick Copy payload was pasted into Figma Desktop 126.13.5 with text and the partner map rendering, and the same live captures were imported from bundles in Figma Desktop 126.13.7 (see docs/testing.md), while broader Desktop matrix coverage remains open (docs/prd/2026-12-19-capture-fidelity.md).

1. Open a public page or localhost app and click the To Figma toolbar icon. Click the **Figma logo**
   for the Capture menu, choose **Capture page** or **Capture component**, and pick Desktop, Tablet,
   Mobile or the current viewport; or click the element you want directly. The status line confirms
   **Selected: ...**; selecting never starts a copy.
2. Open the Copy panel with the chevron beside the coral button. Under **What to copy** choose
   **Component** (shows the selected element name and size), **Full page**, or **Visible area**.
3. Under **How to copy** choose **Quick Copy** (Beta). For Full page, review the upfront layer and
   size estimate; if it exceeds the node or clipboard limit, switch to Copy to Figma. Leave
   **Fonts: Use Arial** (the default) so text pastes visibly without a missing-font dialog, or
   choose **Keep original** to preserve the site's typefaces.
4. Press the primary button labelled `Quick Copy · Component` (or the chosen scope). Wait for the
   confirmation toast. With **Use Arial** the toast does not list missing fonts; with **Keep
   original** it lists fonts Figma may ask to replace. **View details** opens grouped warnings and
   **Include hidden text** retries opacity:0 text.
5. In Figma Desktop, close the plugin panel and press **Ctrl+V** on a blank canvas. Editable text
   pastes immediately with **Use Arial**.
6. If you chose **Keep original** and Figma says fonts are missing (for example Comfortaa or Source
   Sans 3), choose an installed fallback such as **Arial** and click **Replace fonts**; closing the
   dialog without replacing hides those text layers. Font style candidates follow each family's
   naming (`Semi Bold` vs `SemiBold`).
7. Inspect the native frame, text layers and Auto Layout controls. Quick Copy creates editable
   frames, text (including rich runs), rectangles and image fills, not a screenshot.

Quick Copy handles small inline SVG icons by rasterising them individually with a warning. For
complex vector sites, multiple screen sizes, design tokens or map states, use Copy to Figma.

## Copy to Figma: bundle, viewports and design system

1. Open the page and click the To Figma toolbar icon.
2. Open the Copy panel with the chevron. Under **What to copy** choose **Component**, **Full page** or
   **Visible area**. Leave nested scroll enabled in More → Settings if you need scrollable content
   captured.
3. Under **How to copy** choose **Copy to Figma**. Size chips and **Save as file** appear only for
   Copy to Figma. Open **Edit sizes…** (or **Sizes** in the dock) and select screen sizes: **Desktop /
   Web 1440 × 900**, **Tablet portrait 768 × 1024**, **Mobile 390 × 844**, **Current viewport**,
   extra presets or custom sizes (the session layer accepts up to 12 viewports per job). Selecting more than one size disables Quick Copy with a
   one-line reason and switches the CTA to `Copy to Figma · ... · N screen sizes`.
4. Press the primary action. The panel reports progress per size (`Capturing size 2 of 3…`), resizes
   the real browser window for each size, captures that render, then restores window bounds, zoom
   and scroll offsets. A partial run names the failed size and offers **Retry failed**; only the route
   preference is remembered, while scope resets to Component when you pick an element.
5. If a size cannot be captured, the panel names it instead of substituting another size. Use one
   size, a smaller custom size, or enable **Reload page in a separate frame (may reset unsaved
   state)** only when it is safe to rerun the page's scripts.
6. If the bundle exceeds the default 24 MiB clipboard budget, click **Save as file** instead. The
   picker writes a `.json` bundle; in the plugin use **Open bundle file**.
7. In Figma Desktop run **To Figma · Local**, open **Clipboard**, paste your capture and choose the
   viewports, or use **Open bundle file**.
8. Turn **Generate design system** on if you want native styles and the `To Figma · Tokens` variable
   collection. the previous build fixed the stale-node-id crash in **Extract components** (`survivingMappings` in
   `onReplace`) and covers it in regression tests; a fresh desktop re-verification on large
   multi-viewport bundles is still pending, so keep it off there.
9. Review the report before editing. It lists layers, text segments, Auto Layout frames, SVG
   vectors, assets, styles, font substitutions, max local box error, overlaps and overflow. A
   non-zero defect count means the import needs repair.

The plugin defines `open bundle file` file uploads for saved captures; pasting raw JSON into the
Clipboard field is rejected on purpose.

## Optional localhost bridge

The bridge is only for repeated URL capture of localhost or loopback apps
(`http://localhost:3000`, `http://127.0.0.1:5173`). Public websites never need it.

1. Start the local app and open its exact URL in Chrome or Edge.
2. In the `bridge/` folder run the launcher for your system (`Start Bridge.cmd` on Windows,
   `Start Bridge.command` on macOS) or run `node bridge.mjs`. Keep its window open.
3. Add the printed address and token in the extension's **Bridge** setup, choose **Pair this page**,
   and keep the picker open.
4. In Figma, open **Bridge & Setup**, enter `http://localhost:4179` and the same token, then
   **Connect / Test**.
5. Use **URL to Figma** with the tab URL and select **Current tab** or explicit viewport sizes.
6. Stop the bridge with Ctrl+C. A new launch creates a fresh token; reconnect both clients after a
   restart. Pair again after navigation or extension reload.

The bridge binds only to IPv4 loopback, uses a per-launch session token, and never opens a public
service.

## Local files and permissions

- For `file://` pages, open the extension's **Details** and enable **Allow access to file URLs**.
  Stand-alone HTML with embedded assets works best. If local image reads are blocked, use localhost
  instead.
- The extension keeps capture data in memory and clipboard/file transfer only. It has no analytics,
  remote endpoint, account system or clipboard-read permission.
- Figma's plugin sandbox allows no network domains. Captures include visible labels, images and
  ordinary DOM text; never import sensitive content into a file you are not authorised to use.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Extension loads the old toolbar | Reload the unpacked extension in `chrome://extensions` and reopen the picker |
| Plugin header shows an old version | Restart Figma or re-import the current `plugin/manifest.json`; development plugins cache files |
| Missing fonts or invisible text after Quick Copy paste | Quick Copy defaults to **Use Arial** (legacy implicit-original and `inter` preferences migrate). If you chose **Keep original**, switch to **Fonts: Use Arial** and recopy, or replace fonts in Figma's dialog; closing it without replacing hides the affected text layers. Wrapping may change with Arial |
| Quick Copy is disabled in the Copy panel | More than one screen size is selected. Use Copy to Figma or select one size |
| `This window cannot be sized to …` | The display or browser zoom cannot fit that viewport. Try one size, a custom size, or enable **Reload page in a separate frame** only if safe |
| `Import failed / in get_y: node with id … does not exist` | the previous build fixed this **Extract components** crash in source and regression tests; desktop re-verification is pending. Keep Extract components off on large multi-viewport bundles |
| Clipboard size error | Keep the bundle under 24 MiB or choose **Save as file** and use **Open bundle file** |
| Image Reference produced no layers | Full-viewport screenshots can yield zero regions. Crop to a section with clear cards, columns or buttons; OCR is not implemented |
| Plugin or picker missing controls | Make sure you loaded the built `extension/` and `plugin/` folders from the current release, not source folders |
| Bridge will not connect | Check Node.js 24+, port and token, and that the launcher window is still running. Ports 4179 and 4180 are the enabled Figma bridge ports; use Clipboard if local connections are blocked |

More detail on validation and known limits is in [README.md](README.md),
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) and [docs/testing.md](docs/testing.md).

# Install To Figma 0.3.15

To Figma ships as a browser extension plus a Figma Desktop development plugin. The optional local
bridge is only needed for repeated URL imports of localhost applications. No account, API key or
cloud conversion service is involved.

## What you need

- Chrome or Edge with Manifest V3 support.
- Figma Desktop for the companion plugin.
- Node.js 24 or newer only if you build from source or run the optional localhost bridge.
- The built or extracted `extension/` and `plugin/` folders. Keep them in a stable place; both
  browsers and Figma remember the folder you select.

The current build is **0.3.15**. Package it with `npm ci && npm run package` to create archives in
`dist/`, or use the archives attached to the [latest release](https://github.com/Dostam-07/To-Figma-Extension/releases/latest).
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
4. Open any page and click the To Figma icon. A compact single-row dock appears in the bottom-right
   corner. On first run, dismiss the short onboarding tip.

The dock supports dark and light themes through **More → Settings → Theme**. It needs only
`activeTab`, `scripting`, `storage` and `alarms`; no host permissions are granted.

## Install the Figma plugin

1. Open Figma Desktop and open a blank Design file.
2. Choose **Plugins → Development → Import plugin from manifest**.
3. Select `plugin/manifest.json` from the extracted release or `dist/plugin`.
4. Run **Plugins → Development → To Figma · Local**. The plugin header should read **To Figma
   0.3.15**.
5. After updating plugin files, close the plugin, restart Figma if the old version remains cached,
   and run the plugin again.

The plugin has four tabs: **Clipboard**, **URL to Figma**, **Bridge & Setup** and **Image
Reference**. Quick Copy does not need the plugin open at all.

## Quick Copy: paste directly onto the canvas (experimental, no plugin needed)

Use Quick Copy for one selected element, card or small subtree (single-viewport only; awaiting 0.3.15 Figma Desktop re-verification).

1. Open a public page or localhost app and click the To Figma toolbar icon.
2. Hover and click the element you want, or use the selection controls. Wait for page entrance
   animations to settle so opacity and transforms reach their final values.
3. Open the copy menu and choose **Quick Copy**. Wait for the copied confirmation.
4. In Figma Desktop, close the plugin panel and press **Ctrl+V** on a blank canvas.
5. If Figma says fonts are missing (for example Comfortaa or Source Sans 3), choose an installed
   fallback such as **Inter** and click **Replace fonts**.
6. Inspect the native frame, text layers and Auto Layout controls. Quick Copy creates editable
   frames, text, rectangles and image fills, not a screenshot.

Quick Copy handles small inline SVG icons by rasterising them individually with a warning. For
complex vector sites, multiple viewports, design tokens or map states, use Advanced Import.

## Advanced Import: bundle, viewports and design system

1. Open the page and click the To Figma toolbar icon.
2. Open **Responsive** and select the viewports you want: **Desktop / Web 1440 × 900**, **Tablet
   portrait 768 × 1024**, **Mobile 390 × 844** or **Current viewport**. Extra presets and custom
   sizes are available behind **More sizes**; up to 12 viewports can run in one job.
3. Choose the scope: **Element**, **Full page** or **Visible**. Leave nested scroll enabled if you
   need scrollable content captured.
4. Click the primary **Copy to Figma** action. The dock reports progress per viewport. It resizes
   the real browser window for each size, captures that render, then restores window bounds, zoom
   and scroll offsets.
5. If a size cannot be captured, the dock names that viewport instead of substituting another size.
   Use one viewport, a smaller custom size, or enable **Allow live frame reloads** only when it is
   safe to rerun the page's scripts.
6. If the bundle exceeds the default 24 MiB clipboard budget, click **Save bundle** instead. The
   picker writes a `.json` bundle; in the plugin use **Open bundle file**.
7. In Figma Desktop run **To Figma · Local**, open **Clipboard** (or **Open bundle file**), select
   the viewports and import.
8. Leave **Extract components** off in this build; it is known to fail on large multi-viewport
   bundles. Turn **Generate design system** on if you want native styles and the
   `To Figma · Tokens` variable collection.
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
| Missing fonts after Quick Copy paste | Choose **Inter** or another installed face in Figma's missing-font dialog and click **Replace fonts**; wrapping may change |
| `This window cannot be sized to …` | The display or browser zoom cannot fit that viewport. Try one viewport, a custom size, or enable **Allow live frame reloads** only if safe |
| `Import failed / in get_y: node with id … does not exist` | Disable **Extract components** and import again; this is the open component extraction defect |
| Clipboard size error | Keep the bundle under 24 MiB or choose **Save bundle** and use **Open bundle file** |
| Image Reference produced no layers | Full-viewport screenshots can yield zero regions. Crop to a section with clear cards, columns or buttons; OCR is not implemented |
| Plugin or picker missing controls | Make sure you loaded the built `extension/` and `plugin/` folders from the current release, not source folders |
| Bridge will not connect | Check Node.js 24+, port and token, and that the launcher window is still running. Ports 4179 and 4180 are the enabled Figma bridge ports; use Clipboard if local connections are blocked |

More detail on validation and known limits is in [README.md](README.md),
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) and [docs/testing.md](docs/testing.md).

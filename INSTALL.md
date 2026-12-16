# Install To Figma 0.3.14

Use these three packages or unpack **To-Figma-Complete.zip** once. Keep the extracted folders in place. A browser or Figma development registration points at the folder you choose.

For this build, use the supplied archives or run `npm ci` and `npm run package` to create them under `dist/`. Published versions are listed on the [releases page](https://github.com/Dostam-07/To-Figma-Extension/releases/latest). Each archive contains its own `extension/`, `plugin/` or `bridge/` folder. The matching `SHA256SUMS.txt` covers all four files.

| Package | Contains | Select |
| --- | --- | --- |
| To-Figma-Browser-Extension.zip | `extension/` | The folder containing manifest.json, worker.js and picker.js |
| To-Figma-Figma-Plugin.zip | `plugin/` | The manifest.json beside main.js and ui.html |
| To-Figma-Local-Bridge.zip | `bridge/` | The launcher for your operating system |

For an existing source checkout the equivalent folders are `dist/extension`, `dist/plugin` and `dist/bridge`. Never load the source folder named `extension` or a test build under artifacts.

Check the build you loaded in the extension's **Details** and the plugin footer. The **0.3.14** build includes the **Capture viewports** panel and scoped visual capture for maps. If the picker has only a **+ Viewport** button, run `npm.cmd run package`, remove the old folder from `chrome://extensions` (or `edge://extensions`), and load the new one.

## Windows

1. Use **Extract All** for each ZIP. Install [Node.js 24 or newer](https://nodejs.org/) for URL import. Restart the terminal after installation.
2. Go to `chrome://extensions` or `edge://extensions`. Turn on Developer mode and choose **Load unpacked**. Choose the extracted **extension** folder. Pin To Figma. On updates click **Reload** and reopen the picker.
3. In Figma Desktop, open a blank Design file, then choose **Plugins → Development → Import plugin from manifest**. Select **plugin/manifest.json**. Run **To Figma · Local**. Close and relaunch the plugin after updating its files.
4. In the **bridge** folder double-click **Start Bridge.cmd**. Alternatively run `node bridge.mjs` there. Keep its window open.

## macOS

Extract the ZIPs in Finder. Use the browser and Figma steps above. Install Node.js 24 or newer. Open **Start Bridge.command** in the extracted bridge folder. If the script cannot run, open Terminal in that folder and run `node bridge.mjs` directly. Use Command instead of Ctrl for clipboard shortcuts. macOS has not been tested in this release.

## Pair and import localhost

**The local bridge is only required for localhost/loopback URLs** (e.g., `http://localhost:3000`, `http://127.0.0.1:5173`). For published websites (https://example.com, https://github.com, etc.), you **never need the bridge** — use guided browser capture directly from the extension.

1. Start your app and open its **exact URL** in Chrome or Edge. Keep that tab active in its browser window. You can include a port, query and hash route. Keep passwords and access keys out of the URL.
2. Click the **To Figma** toolbar icon on the target page, then **Bridge**. In the separate extension window enter the printed address and token. In the launcher, type **u** then Enter for the address or **t** then Enter for the token. You can also select and copy them manually. Keep tokens private. Clipboard history can sync. Choose **Pair this page**. Close the small pairing window. Keep the picker open.
3. Run **To Figma · Local** in Figma Desktop. Open **Bridge & Setup**, enter `http://localhost:4179` and the same token, then **Connect / Test**. Check the browser and tab. The service binds only to IPv4 loopback. The plugin uses the equivalent localhost address because Figma rejects numeric dev domains in this build.
4. In **URL to Figma**, enter the tab URL including path, query and hash. Leave **Current tab** selected for the original state. For three sizes, clear **Current tab** and select **Desktop** (1440 × 900), **Tablet** (768 × 1024) and **Mobile** (390 × 844). Leave nested scrollables and Auto Layout checked. Design system generation and component extraction are optional. Keep components off unless testing.
5. **Allow live frame reloads** is off by default. Enable it only if it is safe for the site to load again. It helps when a window cannot fit a requested size. Frames can run app scripts again, lose unsaved state or be blocked. Keep it off for sensitive apps. Unsupported sizes are reported. **Import** can resize the browser temporarily. Avoid changing tabs or windows until it finishes. Use **Cancel** to stop. Check the diagnostics and edit the native layers.
6. Esc in the picker ends pairing. Stop the bridge with Ctrl+C. A new launch creates a fresh token. Reconnect both clients after restarting. Pair again after navigation, extension reload or restarting the browser.

## Capture published websites (no bridge needed)

For any published website (https://example.com, https://github.com, https://notion.so, etc.):
1. Click the **To Figma** toolbar icon on the target page.
2. Choose **Element**, **Full page**, or **Visible**, and select your viewports.
3. Click **Copy to Figma** (or **Save bundle** for large captures).
4. In Figma Desktop, run the plugin and paste into the **Clipboard** tab.
5. The plugin will show guided browser capture instructions — no bridge required.

## Capture desktop, tablet and mobile in one paste

1. Click **To Figma** on the page you want. The picker's bottom bar shows **Capture viewports** with **Desktop / Web 1440×900**, **Tablet portrait 768×1024** and **Mobile 390×844** visible immediately, plus Large desktop, Laptop, Tablet landscape and Small mobile. **Current viewport** is selected on first use, so a single click still copies what you see.
2. Tick the sizes you want. Numbers next to each preset are editable, **Custom** adds any width and height between 240 and 3840 px, **Select all** and **Clear** change the whole set, and the selection is remembered next time. The button reads **Copy 3 Viewports to Figma** so the count is explicit.
3. Choose what to capture: **Element** (the selected element, multi-selection supported), **Full page** (the whole document) or **Visible** (only the current viewport, clipped). **Nested scroll** keeps scrollable containers and their content.
4. Click **Copy**. The extension really resizes the browser window for each size, waits for the page to settle, captures that render, and then restores the window, zoom and every scroll position. The bar reports **Capturing Tablet portrait — 2 of 3**, and **Cancel** interrupts the active viewport and restores browser state. You can review and copy completed viewports, retry remaining sizes or discard the session.
5. Paste once into the plugin. Each viewport becomes its own native frame, side by side, with editable text, Auto Layout, image fills, scroll containers and one shared design system when that option is on.
6. If one size cannot be captured, the bar says which one and why (**Not captured: Mobile — … is hidden at this width**). **Retry failed** captures only those sizes again. The default clipboard budget is 24 MiB measured in UTF-8 bytes. Change the budget in the picker. Above the budget, choose **Save bundle** and use **Open bundle file** in the plugin.

An element selected at one size is re-identified at every other size by its selector, id, test id, `aria-label` or structural path. If it is hidden, missing or replaced, that viewport is reported instead of capturing a different element.

## Clipboard and local files

No bridge or Node runtime is needed for manual selection or for multi-viewport capture. Choose the picker, select a component, use the parent/child arrows or Full page, pick viewports, click **Copy to Figma**, then paste in the plugin's **Clipboard** field. On insecure HTTP finish the copy in the extension window. A paste directly on the canvas may insert raw text. For a guided queue without a bridge, enter a URL, choose sizes and click Import. Resize and capture each exact browser viewport in order.

For `file://` open the extension's **Details → Allow access to file URLs**. The file route uses clipboard capture. Standalone HTML with embedded assets works best. If local image reads are blocked, choose **Attach local images** and supply images with unique matching filenames, then check the fills. No directory access is requested. The picker matches the final filename only. Prefer a local server where names collide. Use only authorized pages and assets.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Missing manifest or worker | Extract the correct ZIP and choose the folder directly containing manifest.json. Figma needs the other manifest. |
| Launcher exits | Check `node --version`. Port busy? Stop the previous bridge or run `node bridge.mjs 4180` and set port 4180 in both clients. Only 4179 and 4180 are enabled for Figma. |
| Can't connect | Check launcher, port, token and local-network permission. Test again. If local connections are blocked, use Clipboard. |
| No browser or wrong page | Keep the exact tab active and the picker open. Check query order and fragment. Use Open URL only if loading the page is safe, then pair it. Jobs expire after a minute of waiting. |
| Failed dimensions | Check zoom and screen constraints. Try one size, opt into live frames if safe, or use manual viewport capture. |
| Partial import or missing image | Inspect warnings. Check mounted content, browser origin permissions, cached backgrounds and installed fonts. Reduce the selection or split viewports on a memory warning. |
| WebGL error before plugin starts | Check whether a blank Design file opens. A host graphics failure before import needs separate diagnosis. Avoid repeated large imports. |

No conversion service is used. Your app, browser clipboard, Figma font availability, network permissions and Figma document sync have independent behavior. Captures can include visible and offscreen private information. Never import sensitive content into an unauthorized file.

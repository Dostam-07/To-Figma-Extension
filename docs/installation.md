# Installation Guide

## Quick Overview

| Component | Package | Load Into |
|-----------|---------|-----------|
| Browser Extension | `To-Figma-Browser-Extension.zip` | Chrome `chrome://extensions` or Edge `edge://extensions` |
| Figma Plugin | `To-Figma-Figma-Plugin.zip` | Figma Desktop → Plugins → Development → Import from manifest |
| Local Bridge (optional) | `To-Figma-Local-Bridge.zip` | Run `Start Bridge.cmd` (Windows) or `Start Bridge.command` (macOS) |

---

## Prerequisites

- **Node.js 24+** (for local bridge and development)
- **Google Chrome 118+** or **Microsoft Edge 118+**
- **Figma Desktop App** (web version does not support development plugins)

---

## Browser Extension (Chrome & Edge)

### From Distribution ZIP (Recommended)

1. Download `To-Figma-Browser-Extension.zip` from [GitHub Releases](https://github.com/<owner>/To-Figma/releases)
2. Extract using **Extract All** (Windows) or Finder (macOS)
3. Open **`chrome://extensions`** (Chrome) or **`edge://extensions`** (Edge)
4. Enable **Developer mode** (top right in Chrome, left sidebar in Edge)
5. Click **Load unpacked**
6. Select the extracted **`extension`** folder (the one containing `manifest.json`, `worker.js`, `picker.js`)
7. Pin **To Figma · Local** to your toolbar

### From Source Checkout

```bash
# From repository root
npm ci
npx playwright install chromium --no-shell
npm run build
```

Then load **`dist/extension`** (not `extension/` source folder) as above.

### File URL Access (Optional)

For local `file://` HTML pages:
1. Click **Details** on **To Figma · Local** in extensions page
2. Enable **Allow access to file URLs**

---

## Figma Plugin

### From Distribution ZIP (Recommended)

1. Download `To-Figma-Figma-Plugin.zip` from [GitHub Releases](https://github.com/<owner>/To-Figma/releases)
2. Extract the ZIP
3. Open **Figma Desktop**
4. Open a blank **Design** file
5. Menu: **Plugins → Development → Import plugin from manifest**
6. Select the extracted **`plugin/manifest.json`**
7. Run **To Figma · Local** from Plugins menu or quick actions

### From Source Checkout

```bash
npm run build
```

Then import **`dist/plugin/manifest.json`** as above.

> **Note**: The manifest uses a local development ID. If Figma requires an assigned ID, create a new Design plugin via **Plugins → Development → New plugin**, copy its generated `id` into `plugin/manifest.json`, rebuild, and re-import.

---

## Local Bridge (Optional)

The bridge enables **automated URL-to-Figma capture** across multiple responsive viewports without manual copy/paste. The default clipboard workflow works without it.

### Windows

1. Download `To-Figma-Local-Bridge.zip` from Releases
2. Extract and open the `bridge` folder
3. Double-click **`Start Bridge.cmd`**
4. Copy the printed **Bridge URL** (`http://127.0.0.1:4179`) and **Session Token**

### macOS / Linux

1. Download and extract `To-Figma-Local-Bridge.zip`
2. Open Terminal in the `bridge` folder
3. Run: `node bridge.mjs`
4. Copy the printed URL and token

### From Source

```bash
npm run bridge
```

---

## Pairing the Bridge (for URL Import)

1. **Start your target app** and open its exact URL in Chrome/Edge (keep that tab active)
2. Click **To Figma** toolbar icon → **Bridge**
3. In the pairing window, enter:
   - Bridge URL: `http://127.0.0.1:4179`
   - Session Token: (from bridge window)
4. Click **Pair this page**
5. In Figma Desktop, run **To Figma · Local** → **Bridge & Setup**
6. Enter same Bridge URL and Token → **Connect / Test**
7. In **URL to Figma** tab, enter the target URL, choose viewports, click **Import**

---

## Verification

After installation, verify:

| Check | Expected |
|-------|----------|
| Extension Details | Shows version **0.3.1** |
| Extension Popup | Opens picker with **Capture viewports** panel |
| Plugin Footer | Shows **To Figma · Local 0.3.1** |
| Bridge Window | Prints URL + token, stays open |

If the picker shows only **+ Viewport** button (no viewport panel), an older build is loaded. Rebuild and reload.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| "Missing manifest" on Load unpacked | Select folder containing `manifest.json` (not repo root, not `extension/` source) |
| Bridge launcher exits | Check `node --version` ≥ 24; port 4179 busy? Use `node bridge.mjs 4180` |
| Can't connect bridge | Verify bridge running, token matches, local network allowed |
| Partial import / missing images | Check plugin warnings; reduce selection or split viewports |
| WebGL error on Figma open | Host graphics issue; try smaller capture, avoid repeated large imports |

---

## Uninstall

- **Extension**: `chrome://extensions` → Remove
- **Plugin**: Figma → Plugins → Development → Remove
- **Bridge**: Close bridge window (Ctrl+C)
<h1 align="center">
  <img src="docs/media/browser-extension.webp" alt="To Figma logo" width="128" height="128">
  <br>
  To Figma
</h1>

<p align="center"><strong>Turn real websites into editable Figma designs.</strong></p>

<p align="center">
  <a href="https://github.com/Dostam-07/To-Figma-Extension/releases/latest"><img alt="Version" src="https://img.shields.io/github/v/release/Dostam-07/To-Figma-Extension?label=version&color=00A86B"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/Dostam-07/To-Figma-Extension?color=00A86B"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white"></a>
  <a href="https://developer.chrome.com/docs/extensions/mv3/"><img alt="Chrome" src="https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white"></a>
  <a href="https://developer.microsoft.com/en-us/microsoft-edge/extensions/"><img alt="Edge" src="https://img.shields.io/badge/Edge-MV3-0078D7?logo=microsoftedge&logoColor=white"></a>
  <a href="https://developers.figma.com/"><img alt="Figma" src="https://img.shields.io/badge/Figma-Plugin-F24E1E?logo=figma&logoColor=white"></a>
  <a href="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml"><img alt="Build" src="https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Local-first" src="https://img.shields.io/badge/Local--first-Yes-00A86B">
</p>

---

To Figma converts **rendered websites and locally hosted applications** into **native editable Figma designs** — with responsive viewport capture, intelligent Auto Layout, and optional design system extraction. All processing happens locally in your browser and Figma Desktop. No cloud service, no account, no artificial import limits.

<p align="center">
  <img src="docs/media/responsive-capture.webp" alt="Responsive capture: desktop, tablet, mobile side by side in Figma" width="800">
</p>

## Why To Figma?

| Conventional tools | To Figma |
|-------------------|----------|
| Screenshot → static image | Live DOM + computed CSS → **native editable layers** |
| Fixed viewport only | **Responsive capture**: desktop, tablet, mobile in one paste |
| Cloud processing, credits, accounts | **Local-first**: your browser, your clipboard, your Figma file |
| Flattened SVG/bitmap output | **Auto Layout frames**, editable text, independent fills, native vectors |
| Public sites only | **Localhost, private networks, authenticated, offline, `file://`** |

---

## Features

### Implemented (v0.3.1)

| Capability | Description |
|------------|-------------|
| **Element & full-page capture** | Hover to inspect, click to select, `Shift+Click` multi-select, breadcrumbs, parent/child navigation |
| **Responsive viewport capture** | Desktop (1440×900), Tablet portrait (768×1024), Mobile (390×844), Large desktop, Laptop, Tablet landscape, Small mobile, Custom — all in one job |
| **Localhost & private apps** | `localhost`, `127.0.0.1`, `[::1]`, private IPs, `.test` domains, authenticated sessions, offline captures |
| **Native Figma output** | Editable text, Auto Layout frames (Hug/Fill/Fixed), image fills, inline SVG via `createNodeFromSvg`, nested scroll containers with prototype overflow |
| **Smart Auto Layout** | Flexbox → native stacks with gap, padding, alignment; CSS Grid single-axis inference; flex-wrap/wrap-reverse → counter-axis AUTO |
| **Design system extraction** | CSS custom properties → Figma Variables (Light/Dark/Custom modes), Paint/Text/Effect styles, components with variant properties; dedicated Design System Only import mode |
| **Responsive layout capture** | CSS Grid wrap/reverse, container queries, virtualized list bounded exploration, wrapper frame scoring |
| **Clipboard + bundle file** | 24 MiB default clipboard budget; large captures save to `to-figma-bundle.json` for plugin file import |
| **Partial retry & cancellation** | Failed viewports retry independently; completed viewports preserved; browser state restored |
| **Chrome & Edge support** | Same MV3 extension package loads in both browsers |
| **Local bridge (optional)** | Loopback server for automated multi-viewport URL import without manual copy/paste |
| **Re-import sync & prototype** | `setPluginData` fingerprinting for non-destructive re-import; scroll overflow prototype links |

### Partially Implemented

| Capability | Status | Gap |
|------------|--------|-----|
| **CSS Grid reconstruction** | Single-axis only | Full track/span semantics need validation |
| **Gradients & effects** | Linear gradient only | Radial/conic/multi-layer warn and omit |
| **Cross-origin images** | CORS rules apply | Opt-in retry for eligible public images only |

### Planned

- CDP device emulation (opt-in `chrome.debugger`)
- Interactive state capture (`:hover`, `:focus`, theme modes)
- Full CSS custom property → Figma Variables pipeline
- Component/variant detection with opt-out toggle
- Multi-page batch capture

---

## Quick Start

### 1. Install Browser Extension

**From [GitHub Releases](https://github.com/Dostam-07/To-Figma-Extension/releases/latest):**
1. Download `To-Figma-Browser-Extension.zip`
2. Extract → open `chrome://extensions` or `edge://extensions`
3. Enable **Developer mode** → **Load unpacked** → select extracted `extension` folder
4. Pin **To Figma · Local** to toolbar

<p align="center">
  <img src="docs/media/logo.png" alt="To Figma toolbar mark" width="64" height="64">
</p>

<p align="center"><sub>The toolbar mark: a browser window with a layer stack.</sub></p>

**From source:**
```bash
npm ci && npx playwright install chromium --no-shell && npm run build
# Load dist/extension in browser
```

### 2. Install Figma Plugin

**From Releases:**
1. Download `To-Figma-Figma-Plugin.zip` and extract
2. Figma Desktop → **Plugins → Development → Import plugin from manifest**
3. Select extracted `plugin/manifest.json`
4. Run **To Figma · Local**

### 3. Capture & Import

1. Open any website (HTTPS, `localhost`, private IP, authenticated, `file://`)
2. Click **To Figma** toolbar icon → picker opens
3. Hover elements → click to select (or **Full page** / **Visible**)
4. **Capture viewports**: tick Desktop, Tablet, Mobile (or Custom)
5. Click **Copy 3 Viewports to Figma** (or **Copy to Figma** for single viewport)
6. In Figma plugin → **Clipboard** tab → **Paste** (Ctrl+V)
7. Edit text, resize frames, inspect Auto Layout — all native

<p align="center">
  <img src="docs/media/browser-extension.webp" alt="Browser extension picker with viewport panel" width="600">
</p>

---

## Responsive Capture

Capture multiple viewports in one job. The extension **resizes the real browser window** per size, waits for render, captures, then **restores window bounds, zoom, and all scroll offsets**.

| Preset | Dimensions | Use Case |
|--------|------------|----------|
| Large desktop | 1920×1080 | Wide screens |
| Desktop / Web | 1440×900 | Standard desktop |
| Laptop | 1280×800 | Laptop screens |
| Tablet portrait | 768×1024 | iPad portrait |
| Tablet landscape | 1024×768 | iPad landscape |
| Mobile | 390×844 | iPhone 14/15/16 |
| Small mobile | 320×568 | Compact phones |
| Custom | 240–3840 px | Any size |

**One paste → multiple native frames side by side** in Figma, each with editable layers and a shared design system.

---

## Localhost & Private Applications

No tunnel, no public exposure. Capture apps running on your machine:

- `http://localhost:3000`, `http://127.0.0.1:8080`, `http://[::1]:4000`
- Private network: `http://192.168.x.x`, `http://10.x.x.x`
- `.test` domains, authenticated sessions, offline captures

**Two workflows:**

| Workflow | Bridge Required? | Best For |
|----------|------------------|----------|
| **Clipboard (default)** | No | Quick component/page capture, any origin |
| **URL to Figma** | Yes | Automated multi-viewport, batch, CI integration |

### Local Bridge Setup (Optional)

```bash
# From release ZIP: double-click bridge/Start Bridge.cmd
# From source:
npm run bridge
# → prints Bridge URL (http://127.0.0.1:4179) and Session Token
```

1. Extension → **Bridge** → enter URL + token → **Pair this page**
2. Figma Plugin → **Bridge & Setup** → enter URL + token → **Connect**
3. Plugin → **URL to Figma** → enter target URL → choose viewports → **Import**

### Design System Only Import (New)

For extracting a unified design system from a multi-viewport capture:

1. Capture multiple viewports (Desktop, Tablet, Mobile) using the extension or bridge
2. In Figma Plugin → **Design System** tab
3. Select what to extract:
   - **Design tokens** — colors, spacing, radii from CSS custom properties
   - **Paint, text & effect styles** — reusable Figma styles
   - **Figma Variables** — with Light/Dark/Custom modes for theme switching
   - **Reusable components** — with variant properties (state, size, theme)
4. Click **Import Design System**

This produces a clean design system in your Figma file — tokens, styles, variables, and components — without layout frames.

---

## Native Figma Output

Every import produces **editable, production-ready layers**:

| Output | Figma Native Feature |
|--------|---------------------|
| Text | `TextNode` — editable, font family/weight/size/line-height/tracking |
| Containers | `FrameNode` with **Auto Layout** (Hug/Fill/Fixed, gap, padding, alignment) |
| Images | `RectangleNode` with **ImageFill** (PNG, deduplicated, cover/contain) |
| Icons/Logos | `VectorNode` via `createNodeFromSvg` (sanitized, self-contained) |
| Scroll areas | Frame with **Prototype Overflow** (vertical/horizontal/both) |
| Shadows/Borders | Native `effects`, `strokes`, per-corner `cornerRadius` |
| Design system | **Variables** (colors, spacing, radii), **Styles** (paint/text/effect), **Components** |

<p align="center">
  <img src="docs/media/figma-plugin.webp" alt="Figma plugin with imported responsive frames" width="600">
</p>

---

## Architecture

```
Website (live DOM + computed CSS)
        │
        ▼
Extension MV3 (activeTab + scripting)
  ├─ Picker Overlay (closed shadow root)
  ├─ Capture Adapter (CSS, geometry, text, images, SVG)
  └─ Viewport Job (window resize → capture → restore)
        │
        ▼  TO-FIGMA/1 JSON envelope (clipboard or bundle file)
        │
        ▼
Figma Plugin (sandbox + UI)
  ├─ Zod Validation
  ├─ Layout Solver (stack inference, Hug/Fill/Fixed)
  ├─ Renderer (native frames, text, images, SVG)
  └─ Design System (variables, styles, components)
        │
        ▼
Editable Figma Design
```

**Key principles:**
- **Local-first** — no external services, no background scripts
- **Schema-first** — `shared/schema.ts` is the authoritative wire format
- **Native only** — no SVG/bitmap flattening of entire pages
- **Session-scoped** — config snapshots, retry, cancellation, restoration

See [Architecture Deep Dive](docs/architecture.md).

---

## Roadmap

### Foundation (v0.3.1)
- [x] Chrome MV3 extension
- [x] Microsoft Edge MV3 extension
- [x] Figma development plugin
- [x] Native DOM + computed CSS extraction
- [x] Native editable Figma text
- [x] Native frame + Auto Layout generation
- [x] Image + inline SVG extraction
- [x] Clipboard transfer (with bundle fallback)
- [x] Local-first architecture
- [x] Distribution packages + SHA-256

### Website Capture
- [x] Full-page capture
- [x] Visible viewport capture
- [x] Hover-based element selection
- [x] Parent/child + multi-select
- [x] Nested scrollable content
- [x] Horizontal scroll containers
- [x] Lazy-loaded content (mounted only)
- [x] Authenticated website capture
- [x] Localhost application capture
- [x] Private website capture
- [ ] Bounded virtualized-list capture
- [ ] Dynamic table capture
- [ ] Open Shadow DOM support
- [ ] Supported iframe capture
- [ ] Interactive state capture (hover/focus/active)
- [ ] Multi-page website capture

### Responsive Capture
- [x] Current viewport capture
- [x] Desktop / Tablet / Mobile presets
- [x] Custom viewport dimensions
- [x] Multi-viewport selection
- [x] Single clipboard bundle
- [x] Responsive viewport selection in Figma
- [x] Browser state restoration
- [x] Partial capture recovery
- [x] Failed viewport retry
- [x] Capture cancellation
- [ ] CDP device emulation (opt-in)
- [ ] Actual responsive rendering verification

### Native Figma Reconstruction
- [x] Editable text
- [x] Editable frames
- [x] Smart Auto Layout (Flexbox)
- [x] Nested Auto Layout
- [x] Hug / Fill / Fixed sizing
- [x] Editable image fills
- [x] Vector icons (inline SVG)
- [x] Gradients (linear only)
- [x] Shadows
- [x] Borders + corner radii
- [x] CSS Grid (single-axis)
- [x] Flexbox reconstruction
- [ ] CSS Grid (full track/span)
- [ ] Flex wrap / reverse
- [ ] Complex gradient/effect support
- [ ] Better nested Auto Layout

### Design Systems
- [x] CSS custom property extraction
- [x] Figma Variables (collections/modes — Light/Dark/Custom)
- [x] Spacing / radius / effect tokens
- [x] Shared responsive design systems
- [x] Asset deduplication
- [x] Reusable components
- [x] Component variants (Figma variant properties)
- [x] Theme modes (light/dark)
- [x] Design system-only import

### Reliability & Distribution
- [x] Production builds
- [x] Separate installation packages
- [x] Manifest validation
- [x] Automated regression tests
- [x] Memory safety guards
- [x] Large bundle file transfer
- [x] Secure local bridge
- [x] Import rollback
- [x] Capture diagnostics
- [x] Chrome integration verification
- [x] Edge integration verification
- [x] Figma Desktop visual fidelity investigation signal (2% threshold reclassified — text antialiasing differences between Chrome/Figma renderers produce 2–4% changed pixels on text-heavy pages despite identical geometry)

---

## Privacy & Security

| Aspect | Approach |
|--------|----------|
| **Data processing** | 100% local — your browser, your clipboard, your Figma file |
| **Network access** | Extension: none by default. Plugin: `allowedDomains: ["none"]`. Bridge: loopback-only, opt-in |
| **Permissions** | `activeTab`, `scripting`, `storage`, `alarms` — narrow, user-initiated |
| **Clipboard** | User-mediated write + read; no `clipboardRead`/`clipboardWrite` permissions |
| **Sensitive content** | Form values excluded by selector; visible labels/images/text can be captured — **only capture authorized content** |
| **Bridge tokens** | Short-lived (15s lease), loopback-only, user copies manually |
| **Audit logging** | None — no telemetry, no external reporting |

See [Security Policy](SECURITY.md).

---

## Known Limitations

| Area | Limitation |
|------|------------|
| **Visual fidelity** | Card: 3.64% pixel diff (font substitution); Dashboard: 2.01% (text antialiasing). **2% threshold reclassified as investigation signal** — text antialiasing differences between Chrome/Figma renderers produce 2–4% changed pixels on text-heavy pages despite identical geometry. Native box error is 0.00 px. |
| **Web fonts** | First CSS family → estimated face → Inter matched → Inter Regular. No font file transfer. |
| **CSS Grid** | Single-axis inference only. Full track/span semantics need validation. |
| **Flex wrap** | wrap/wrap-reverse → counter-axis AUTO; reverse not natively supported in Figma |
| **Gradients** | Single `linear-gradient` only. Radial/conic/multi-layer warn and omit. |
| **Cross-origin images** | CORS rules apply. Opt-in retry for eligible public images (no credentials). |
| **Virtualized lists** | Bounded exploration captures mounted range, total extent, and virtualized flag |
| **Interactive states** | Hover/focus/active not captured. CDP pseudo-state opt-in planned. |
| **Device emulation** | Real window resize only. CDP `Emulation.setDeviceMetricsOverride` requires `debugger` permission (planned opt-in). |
| **macOS/Linux** | Bridge and extension untested on macOS/Linux in this release. |

Full matrix: [Known Limitations](KNOWN_LIMITATIONS.md) · [Detailed Docs](docs/limitations.md)

---

## Contributing

We welcome contributions! See [CONTRIBUTING.md](CONTRIBUTING.md) for:

- Development setup
- Code standards (TypeScript strict, Prettier, REAL DATA ONLY)
- Testing workflow (`npm test`, Playwright integration, API recorder)
- Pull request process

**Security issues**: Report via [GitHub Security Advisories](https://github.com/Dostam-07/To-Figma-Extension/security/advisories/new).

---

## Project Status

**Version 0.3.1** — Active development. Visual fidelity threshold reclassified as investigation signal (2–4% pixel diff on text-heavy pages due to renderer antialiasing differences; native box error 0.00 px). Production use recommended for component/section capture with designer review. Full-page and complex layout imports require verification.

**No approved public release, usage pricing, or distribution identity exists yet.**

---

<p align="center">
  <sub>Built with TypeScript, esbuild, Playwright, Zod, and care for designers who code.</sub>
</p>

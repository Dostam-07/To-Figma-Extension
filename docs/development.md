# Development Guide

## Project Structure

```
To-Figma/
├── extension/          # Browser extension (MV3, TypeScript)
│   ├── worker.ts       # Service worker - capture coordination
│   ├── picker.ts       # Overlay UI - element selection, viewport panel
│   ├── capture.ts      # DOM/CSS extraction → schema tree
│   ├── viewport-job.ts # Multi-viewport resize/capture/restore engine
│   └── ...             # Other extension modules
├── plugin/             # Figma plugin (TypeScript + HTML)
│   ├── main.ts         # Sandbox - validation, node creation
│   ├── render.ts       # Layout solver → native Figma nodes
│   ├── design-system.ts# Token/style/component extraction
│   └── ui.html         # Plugin UI (3 modes: Clipboard, URL, Image)
├── shared/             # Shared logic (TypeScript, no browser/Figma globals)
│   ├── schema.ts       # TO-FIGMA/1 wire format (Zod + TS)
│   ├── layout.ts       # Stack inference, gap analysis
│   ├── sizing.ts       # Hug/Fill/Fixed policies
│   └── ...
├── scripts/            # Build, test, bridge, packaging
│   ├── build.mjs       # esbuild for extension + plugin
│   ├── package.mjs     # Creates distribution ZIPs
│   ├── bridge.mjs      # Local loopback server
│   └── ...
├── tests/              # Automated tests (Node.js test runner + Playwright)
├── fixtures/           # Test fixtures (synthetic, labeled)
├── dist/               # Build output (gitignored)
├── artifacts/          # Test outputs, comparisons (gitignored)
└── docs/               # Documentation
```

## Commands

```bash
# Install & setup
npm ci
npx playwright install chromium --no-shell

# Development
npm run check          # TypeScript only
npm run build          # Compile to dist/
npm run format         # Prettier
npm run package        # Build + create ZIPs + verify

# Testing
npm test               # Full suite (check + build + tests)
node --test tests/local.test.mjs   # Single test file

# Local bridge
npm run bridge         # Start loopback server

# Fixtures (for regression testing only)
npm run fixture        # Serve card fixture
npm run dashboard      # Serve dashboard fixture
npm run acceptance     # Serve acceptance app
```

## TypeScript Projects

Two independent `tsconfig.json`:
- `extension/tsconfig.json` — targets ES2022, DOM, WebWorker globals
- `plugin/tsconfig.json` — targets ES2022, Figma plugin typings

Run `npm run check` to validate both.

## Testing Philosophy

**REAL DATA ONLY**: Production fidelity claims require real website captures in real browsers. Synthetic fixtures in `tests/` and `fixtures/` are labeled regression inputs only.

### Test Categories

1. **Unit** (`tests/*.test.mjs`) — schema, layout, sizing, transfer, complexity
2. **Integration** — Playwright drives real `dist/extension` in Chromium/Edge
3. **API Recorder** — Figma plugin calls recorded/validated without Figma Desktop
4. **Visual Regression** — `scripts/diff.mjs` compares browser reference vs Figma export (manual)

### Running Tests

```bash
# Full suite (CI-equivalent)
npm test

# Browser integration tests only
node --test tests/viewports.test.mjs

# Local dashboard suite (all origins)
node --test tests/local.test.mjs

# Visual diff (requires Figma Desktop export)
npm run diff -- artifacts/reference.png artifacts/figma.png artifacts/diff.png
```

## Building Distribution Packages

```bash
npm run package
```

Produces in `dist/`:
- `To-Figma-Browser-Extension.zip` — extension folder
- `To-Figma-Figma-Plugin.zip` — plugin folder
- `To-Figma-Local-Bridge.zip` — bridge launcher + bridge.mjs
- `To-Figma-Complete.zip` — all three
- `SHA256SUMS.txt` — checksums

## Extension Development

### Loading in Browser
1. Run `npm run build`
2. Open `chrome://extensions` or `edge://extensions`
3. Developer mode → Load unpacked → select `dist/extension`
4. After changes: rebuild → click **Reload** on extension card

### Key Files
- `worker.ts` — entry point, message routing, viewport job coordination
- `picker.ts` — overlay UI, selection logic, viewport panel, copy controls
- `capture.ts` — DOM walk, computed style, geometry, asset extraction
- `viewport-job.ts` — resize window → capture → restore (shared with bridge)

## Plugin Development

### Loading in Figma
1. Run `npm run build`
2. Figma Desktop → Plugins → Development → Import from manifest → `dist/plugin/manifest.json`
3. After changes: rebuild → close and relaunch plugin

### Key Files
- `main.ts` — sandbox message handler, Zod validation, node creation transaction
- `render.ts` — layout solver → native frames/text/images/SVG, Auto Layout
- `design-system.ts` — optional token/style/component extraction
- `ui.html` — three-mode UI, diagnostics, session history

## Shared Schema (`shared/schema.ts`)

Authoritative `TO-FIGMA/1` wire format. Versioned plain-text envelope:

```
TO-FIGMA/1 <json>
```

Zod schema validates in plugin sandbox before any Figma API call.

### Key Types
- `WireFrame` — root layer tree with assets, warnings, variants
- `WireNode` — frame/text/image/svg with box, paint, layout, text, asset ref
- `WireViewport` — responsive variant with label, viewport, root

## Adding a New Feature

1. **Schema first** — extend `shared/schema.ts` with backward-compatible fields
2. **Capture side** — update `extension/capture.ts` + `picker.ts` for UI
3. **Renderer side** — update `plugin/render.ts` + `design-system.ts`
4. **Tests** — add unit + integration coverage
5. **Documentation** — update `KNOWN_LIMITATIONS.md`, `ROADMAP.md`, `docs/`
6. **Version bump** — `package.json`, both manifests

## Debugging

### Extension
- `chrome://extensions` → Details → Inspect views: service worker
- DevTools on inspected tab → Console shows picker logs
- `chrome://inspect` → Service workers

### Plugin
- Figma Desktop → Plugins → Development → Open console
- Plugin UI → Right-click → Inspect (for ui.html)

### Bridge
- `npm run bridge` → console output shows requests, pairing, errors

## Performance Budgets

| Metric | Limit | Enforcement |
|--------|-------|-------------|
| Clipboard payload | 24 MiB UTF-8 (configurable) | `shared/transfer.ts` |
| Max nodes per capture | 2,500 | `shared/schema.ts` |
| Max scroll extent | 12,000 px | `shared/schema.ts` |
| Max image dimension | 4,096 px | `shared/complexity.ts` |
| SVG complexity | 250 primitives | `shared/complexity.ts` |
| Geometry clamping | 32,768 / 250 px | `shared/complexity.ts` |

## Release Checklist

- [ ] `npm run check` passes
- [ ] `npm test` passes (all 47 tests)
- [ ] `npm run package` produces valid ZIPs
- [ ] SHA-256 checksums verified
- [ ] Extension loads in Chrome & Edge
- [ ] Plugin loads in Figma Desktop
- [ ] Bridge starts and pairs
- [ ] Version bumped in 3 manifests + package.json
- [ ] CHANGELOG.md updated
- [ ] Git tag created (`v0.x.x`)
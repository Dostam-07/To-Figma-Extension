# Architecture Overview

## High-Level Data Flow

```
┌─────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│   Browser Tab   │────▶│  Extension MV3   │────▶│  System Clipboard│
│  (Live Website) │     │  (Worker +       │     │  (TO-FIGMA/1     │
│                 │     │   Picker Overlay)│     │   JSON Envelope) │
└─────────────────┘     └──────────────────┘     └────────┬─────────┘
                                                          │
                                                          ▼
┌─────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│   Figma File    │◀────│  Figma Plugin    │◀────│  User Paste      │
│  (Native Nodes) │     │  (Sandbox + UI)  │     │  (Ctrl+V)        │
└─────────────────┘     └──────────────────┘     └──────────────────┘
         ▲                       ▲
         │                       │
         │           ┌───────────┴───────────┐
         │           │   Optional Bridge     │
         │           │  (Loopback Server)    │
         │           │  127.0.0.1:4179       │
         └───────────┴───────────────────────┘
```

## Components

### Browser Extension (`extension/`)
- **Manifest V3** with `activeTab` + `scripting` permissions (no host grants)
- **Service Worker** (`worker.ts`) — coordinates capture jobs, manages viewport resize/restore, handles bridge pairing
- **Picker Overlay** (`picker.ts`) — closed shadow root UI injected into active tab; element selection, viewport panel, copy controls
- **Capture Adapter** (`capture.ts`) — reads computed CSS, geometry, text runs, images, inline SVGs; produces schema-compliant tree
- **Viewport Job** (`viewport-job.ts`) — shared engine for multi-viewport capture (real window resize + optional live iframe fallback)
- **Session Management** (`shared/session.ts`) — request-scoped sessions with config snapshots, retry, cancellation, restoration

### Figma Plugin (`plugin/`)
- **Sandbox** (`main.ts`) — validates `TO-FIGMA/1` envelope with Zod, creates native nodes
- **Renderer** (`render.ts`) — layout solver → native frames, text, image fills, `createNodeFromSvg` vectors, Auto Layout
- **Design System** (`design-system.ts`) — optional extraction of CSS custom properties → Figma variables/styles/components
- **UI** (`ui.html`) — three modes: Clipboard, URL to Figma (bridge), Image to Figma; diagnostics + session history

### Shared (`shared/`)
- **Schema** (`schema.ts`) — authoritative `TO-FIGMA/1` wire format (Zod + TypeScript)
- **Layout** (`layout.ts`) — stack inference, gap analysis, flow detection
- **Sizing** (`sizing.ts`) — Hug/Fill/Fixed policies from CSS dimension hints
- **Viewports** (`viewports.ts`) — preset breakpoints + CSS `@media` discovery
- **Transfer** (`transfer.ts`) — clipboard chunking, budget validation, bundle file I/O
- **Complexity** (`complexity.ts`) — PNG VRAM estimation, geometry/image/SVG guards

### Local Bridge (`scripts/bridge.mjs`)
- Loopback-only HTTP server (`127.0.0.1:4179`)
- Short-lived session tokens (15s lease, 8hr max session)
- Validates URL + token, proxies capture jobs to paired extension tab
- Zero external network exposure

## Key Architectural Decisions

| Decision | Rationale |
|----------|-----------|
| **Clipboard primary, bridge optional** | Zero-daemon default; user controls every transfer; predictable errors |
| **Real window resize, not CDP emulation** | Keeps real session/cookies/modals/theme; avoids `debugger` permission banner |
| **Schema-first validation** | Zod in plugin sandbox rejects malformed input before any Figma API call |
| **Native Figma nodes only** | No SVG/bitmap flattening — editable text, Auto Layout, independent fills |
| **Session-scoped capture config** | Prevents stale bundle reuse when settings change mid-job |
| **Per-window capture lock** | Serializes manual + URL jobs; prevents concurrent window takeover |

## Security Boundaries

- Extension: no background scripts, no content scripts until user clicks toolbar
- Plugin: `networkAccess.allowedDomains: ["none"]` — no outbound requests in production
- Bridge: loopback-only, token-authenticated, user-initiated pairing
- Clipboard: user-mediated write + read; no `clipboardRead`/`clipboardWrite` permissions

## Fidelity Validation

- **Automated**: Playwright drives real extension in Chromium/Edge; API recorder validates Figma calls
- **Visual**: PNG comparison (`scripts/diff.mjs`) against browser reference at 1×, threshold 0.1
- **Native edit**: 10-point checklist (structure, responsive controls, bounds, editability, insert, nested scroll)
- **Gate**: < 2% changed pixels (currently open — card 3.64%, dashboard 2.01%)
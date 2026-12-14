# Known Limitations

This document reflects the actual implementation status as of v0.3.1. See `KNOWN_LIMITATIONS.md` for the full capability matrix.

## Capture Limitations

| Limitation | Status | Details |
|------------|--------|---------|
| **Cross-origin iframes** | Unsupported | Chrome blocks access; no escalation |
| **Closed shadow DOM** | Partial | Treated as opaque; explicit warning in report |
| **Protected media (DRM, streaming)** | Unsupported | Canvas origin rules apply; empty bounds + warning |
| **Virtualized/infinite lists** | Partial | Only mounted rows captured; bounded exploration planned |
| **Lazy-loaded content** | Partial | Captures loaded DOM only; no forced loading |
| **Hover/focus/active states** | Planned | Manual snapshots only; CDP pseudo-state opt-in planned |
| **Multi-page capture** | Planned | Requires explicit user tab selection |

## Visual Fidelity

| Limitation | Status | Details |
|------------|--------|---------|
| **Pixel-perfect match** | Gate open | Card: 3.64% diff (font substitution); Dashboard: 2.01% diff (text antialiasing) |
| **Web fonts** | Partial | First CSS family → estimated face → Inter matched → Inter Regular; no font file transfer |
| **Rich typography** | Partial | One text node per simple run; no rich paragraph merger; RTL/vertical/hyphenation limited |
| **CSS Gradients** | Partial | Single `linear-gradient` → native linear; radial/conic/multi-layer warn and omit |
| **CSS Filters/Masks/Blends** | Partial | Measured axis-aligned boxes; some effects omitted |
| **Complex borders** | Partial | Per-side weights + dashed/dotted when uniform color; mismatched colors warn |

## Layout Reconstruction

| Limitation | Status | Details |
|------------|--------|---------|
| **Flex wrap / reverse** | Partial | Multi-row wrap and reverse remain measured (fixed positions) |
| **CSS Grid** | Partial | Single-axis inference only; track semantics need validation |
| **Proportional grow** | Deferred | `flex-grow` ratios not yet mapped to Figma Fill sizing |
| **Absolute/sticky/fixed/z-index** | Partial | Current boxes in DOM order; floating children excluded from stacks |
| **Negative margins** | Unsupported | No margin semantics; folded into padding inference |

## Assets & Images

| Limitation | Status | Details |
|------------|--------|---------|
| **Background images** | Partial | Single `url()` only (loaded, data/blob, cached same-origin, `file://` with access); no multi-layer, gradients, repeat, offset crop |
| **Cross-origin images** | Partial | CORS rules apply; explicit opt-in retry for eligible public images (no credentials) |
| **Canvas/WebGL/Video** | Partial | Readable `<canvas>` → PNG layer; video/WebGL/tainted → placeholder |
| **SVG** | Partial | Inline `<svg>` only (sanitized); `<img src="x.svg">` → pixels |

## Responsive Capture

| Limitation | Status | Details |
|------------|--------|---------|
| **Device emulation (CDP)** | Planned | Requires `chrome.debugger` permission; current build uses real window resize |
| **Window resize constraints** | Partial | Browser zoom, small display, missing Device Metrics override can prevent size; optional live iframe fallback (reloads page) |
| **Element re-identification** | Partial | Stable selectors + structural context; hidden/missing elements reported by name |
| **State restoration** | Partial | Window bounds, zoom, scroll offsets restored in `finally`; multi-monitor/minimized needs desktop verification |

## Design System Extraction

| Limitation | Status | Details |
|------------|--------|---------|
| **CSS custom properties** | Planned | Source-defined tokens separate from inferred clusters; not yet implemented |
| **Figma Variables** | Planned | Collections/modes with style fallback; plan-gated |
| **Component detection** | Planned | Structural AST + style equivalence; opt-out toggle required |
| **Theme modes** | Planned | Light/dark via `prefers-color-scheme` or CDP emulation |

## Workflow & Reliability

| Limitation | Status | Details |
|------------|--------|---------|
| **Clipboard size limit** | Managed | 24 MiB default; bundle file fallback (`Save bundle` / `Open bundle file`) |
| **Large page memory** | Mitigated | Complexity guards (VRAM, geometry, SVG, nodes); rollback on failure |
| **Figma WebGL context loss** | Unverified | Requires Figma Desktop testing; import-side guards added |
| **Cancellation mid-capture** | Implemented | AbortSignal propagation; completed viewports preserved |
| **Concurrent captures** | Prevented | Per-window lock with request-scoped ownership |

## Platform-Specific

| Limitation | Platform | Details |
|------------|----------|---------|
| **macOS bridge** | macOS | Not tested in this release; `Start Bridge.command` provided |
| **Linux** | Linux | Not tested; bridge is Node.js, extension is Chromium-based |
| **Figma Web** | All | Development plugins not supported; Desktop required |
| **Non-HTTPS clipboard** | All | Dedicated copy window; 150ms defer before close for OS clipboard commit |

## Privacy & Security

| Concern | Mitigation |
|---------|------------|
| **Visible secrets captured** | Form values excluded by selector; user must not capture sensitive pages |
| **Clipboard history sync** | OS-level; user should clear history after sensitive captures |
| **Bridge token exposure** | Short-lived (15s lease); loopback-only; user copies manually |
| **No audit logging** | Local-only operation; no telemetry or external reporting |

## What This Means for Users

- **Best results**: Well-structured, modern sites with standard Flexbox/CSS Grid, loaded web fonts (or system fallbacks), same-origin images
- **Expect review**: Complex typography, gradients, Grid, virtualized lists, cross-origin content, interactive states
- **Always verify**: Edit text, resize frames, check Auto Layout behavior before trusting imported designs
- **Report gaps**: Plugin diagnostics show warnings for every omission/downgrade

---

*This list is honest about current boundaries. Items marked "Planned" are on the roadmap with architectural decisions made; "Partial" means usable but with known gaps; "Unsupported" means fundamental browser/architecture limits.*
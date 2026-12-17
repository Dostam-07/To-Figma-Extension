# Roadmap

This is the authoritative roadmap. The README carries a summary; this file carries the state and
the acceptance condition for each item.

**How to read it**

- **Implemented and verified** — ships, and a recorded check passes (automated suite, packaging
  parity, or a Figma Desktop trial noted with its version).
- **Implemented, verification pending** — ships and is exercised by tests, but the acceptance pass
  (usually a real Figma Desktop editing session) is still open.
- **In progress** — actively being changed; not safe to rely on.
- **Planned** — designed or scoped, not built.

A checked box means the acceptance condition in that line has passed. Everything else stays
unchecked, including features that already work, because "it builds" is not the gate. No dates and
no percentages: the project moves when the checks move.

Two distinctions this file keeps, because the README has to stay accurate against them:

- **Inferred Auto Layout** is built from measured row and column geometry. It ships and is covered
  by tests, and its desktop acceptance pass is still open.
- **Semantic document-flow Auto Layout** — deriving layout rules from CSS flow instead of measuring
  positions — is not built. It is listed as planned and must not be described as delivered.

Likewise CSS Grid supports disjoint pixel tracks and spans today; intrinsic and fractional tracks do
not exist yet.

Current version: **0.3.14**. Evidence lives in [the progress log](docs/progress.md),
[the competitive audit](docs/audits/competitive-audit.md), [the round 3 audit](docs/audits/round3-audit.md)
and [the capability matrix](KNOWN_LIMITATIONS.md).

## Foundation

| Item | State | Acceptance condition |
| --- | --- | --- |
| Browser extension (Chrome, Edge, MV3) | Implemented, verification pending | Installed build captures a real public site in both browsers with the distributed manifest |
| [x] Figma plugin (development import) | Implemented and verified | 0.3.11 desktop trial imported the distributed manifest on the real IANA bundle: 96 layers, 38 text layers, 33 Auto Layout frames, imported with visual warnings |
| [x] Clipboard transfer | Implemented and verified | Automated browser tests copy a checksummed envelope and the plugin parses it |
| Optional loopback bridge | Implemented, verification pending | Authenticated bridge captured a real tab end to end in the current build; dock pill stays hidden on non-localhost URLs |
| Quick Copy (direct canvas paste) | Implemented, verification pending | Chrome clipboard serializes `text/html` Figma Kiwi payload (`fig-kiwi` round-trip verified in Chromium); live Figma canvas `Ctrl/Cmd+V` check with plugin/bridge closed remains open |
| Browser design toolkit dock | Implemented, verification pending | Floating Graphite/Coral dock adds Select toggle, Computed vs Authored Inspector, Measure guides, Colors/Tokens + EyeDropper, Asset Browser, Layout Grid, Animations and Reconstructed Code Export; automated Chromium suite passes |
| Responsive capture (up to 12 viewports) | Implemented, verification pending | Three viewports captured on a real site, restored, and imported; cancelled jobs restorable |
| [x] Reproducible packaging | Implemented and verified | Consecutive package runs produce identical SHA-256 and every archive entry matches the built files |
| [x] CI stability | Implemented and verified | Consecutive runs on `main` green, including the Figma bundle gate and the docs gate |
| Windows developer path | Implemented, verification pending | `npm run check`, `build` and the Figma bundle gate pass on a Windows runner |
| Local-first architecture (no cloud services) | Implemented and verified | All features work without internet, no external API keys or accounts required |

## Native conversion quality

| Item | State | Acceptance condition |
| --- | --- | --- |
| Element, full-page and visible-region capture | Implemented, verification pending | Region capture verified against a real page at a non-zero scroll offset |
| Editable text ownership | Implemented, verification pending | One source element produces exactly one text layer, reflows on edit, no duplicated extraction |
| [x] Text overlap elimination | Implemented and verified | 0.3.11 desktop import reported 46 source text segments, 0 unexpected overlaps and 0 overflowing text boxes on the IANA page |
| Accurate text wrapping | Implemented, verification pending | Native wrap matches the browser's line count within tolerance at three widths |
| Font mapping and substitution reporting | Implemented, verification pending | Missing faces are reported with the resolved fallback and never abort silently |
| Semantic document-flow Auto Layout (CSS flow, not measurement) | Planned | A layout rule derived from CSS flow reproduces reflow the measured geometry cannot predict |
| Inferred Auto Layout from measured flex geometry, with CSS margins | Implemented, verification pending | Normal flow reconstructs as nested native Auto Layout from measured geometry and recorded margins, and an inserted node reflows its siblings |
| Hug / Fill / Fixed sizing | Implemented, verification pending | A label grows its button in Figma exactly as in the browser |
| Flex wrapping and gaps | Implemented, verification pending | Native wrap used only where packing matches; otherwise stays measured and says why |
| CSS Grid pixel tracks and spans (subset) | Implemented, verification pending | Disjoint cell placements map to native Grid with fixed pixel tracks and spans |
| Intrinsic and fractional Grid tracks | Planned | `fr` units, auto tracks and padded grids reproduce the browser's track sizing |
| Maps, canvas and WebGL surfaces | Implemented, verification pending | Readable canvases stay image fills; blank or tainted canvases, unreadable tile grids and map iframes capture a scoped compositor PNG with diagnostics, keeping DOM, SVG and layout native. Verified in Figma Desktop on the 0.3.13 candidate for Leaflet, MapLibre, Google Maps, ArcGIS, Bing and an embedded OSM iframe; published-release verification pending |
| Map hover states and prototype reactions | Implemented, verification pending | Inline SVG map tooltip/popup hover states are recorded as real re-captured variants (up to four) and the plugin writes ON_CLICK prototype navigation reactions between state frames. Candidate desktop import verified 4 reactions created on the Shikshagraha dashboard; prototype playback, manual vector editing and non-map states remain open |
| Nested scroll capture | Implemented, verification pending | Nested scrollable content keeps its offsets and mounted rows through import |
| Geometry validation and repair | Implemented, verification pending | Box error reported per import; repair never rasterises a subtree to pass a threshold |
| [x] Pixel-diff attribution | Implemented and verified | Diff CLI separates flat-colour error from glyph-edge disagreement |

## Competitive parity

| Item | State | Acceptance condition |
| --- | --- | --- |
| Advanced typography (variable fonts, shaping, vertical writing) | Planned | Native text matches measured metrics for the tested scripts |
| Theme and locale capture | Planned | Captures in light/dark and a non-default locale with the state restored after capture |
| Batch import across tabs | Planned | Explicitly selected tabs import in one reviewed queue |
| HTML, MHTML and archive import | Planned | Local file import in an isolated rendering context with asset resolution |
| High-resolution asset extraction | Planned | Source-density assets import at full resolution with readable provenance |
| Matched benchmark against html.to.design | Planned | Same page, same viewports, same export settings, published with method |

## Design system intelligence

| Item | State | Acceptance condition |
| --- | --- | --- |
| Paint and text style extraction | Implemented, verification pending | Styles created in a real file match measured values one to one |
| CSS custom property and variable creation | Implemented, verification pending | Values land in a named collection and rebind on change |
| Design System Only mode | Implemented, verification pending | Tokens import with zero page layers |
| Semantic token provenance | In progress | Every token carries its CSS origin or is marked inferred |
| Variable aliases and existing style reuse | Planned | Re-import maps to existing styles instead of duplicating |
| Component variants | Planned | Repeated structures with state differences produce a component set |
| Shared foundations across pages | Planned | Two pages of one product reuse one token set |
| [x] Image Reference raster import | Implemented and verified | PNG, JPEG and GIF uploads import as one native frame with an image fill; files over 4096 px are resampled and report a raster-only warning. Covered by the plugin image-tab browser test |
| Image Reference reconstruction pipeline | Implemented, verification pending | `shared/image-analysis.ts` performs offline canvas pixel segmentation (cards, rows/columns, buttons, dividers, geometric text blocks, cropped sub-images without a full-screenshot backdrop) and routes into the transactional Auto Layout renderer (`plugin/render.ts`); Figma Desktop trial open |

## Advanced workflows

| Item | State | Acceptance condition |
| --- | --- | --- |
| Interactive state capture (hover, focus, open menu) | Planned | States are recorded by explicit user action, never simulated. The map-only hover tooltip/popup slice is tracked under Native conversion quality; general component states remain planned |
| Native prototype connections | Planned | Documented interactions become supported Figma reactions. Map state navigation reactions are tracked under Native conversion quality; general prototype wiring remains planned |
| Non-destructive re-import | Planned | Re-import reconciles with manual edits and never overwrites them |
| Design synchronisation | Planned | A source change is reviewable as a diff before it is applied |
| Local developer API | Planned | Authenticated, loopback-only, documented and opt-in |
| Optional MCP integration | Planned | Built on the local API after the bridge reliability gates pass |

## How an item gets checked

1. The behaviour exists in the shipping build and is covered by the regression suite.
2. The acceptance condition in the table above is executed with real data: a real site, a real
   localhost application, or a real Figma Desktop file.
3. The result is recorded in [the progress log](docs/progress.md) with the version, the page, the
   viewport and the measured numbers.
4. Only then does the box change in this file.

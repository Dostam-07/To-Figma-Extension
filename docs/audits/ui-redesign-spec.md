# To Figma Browser UI Redesign Specification

Audit of previous UI (`docs/media/picker-element-selection.webp` in `0.3.14`) and architecture for the redesigned single-row browser design dock and contextual workspace.

## 1. Critique of Previous UI (`0.3.14`)

Inspecting the live capture screenshot (`docs/media/picker-element-selection.webp`) confirmed these structural failures:
- **Multi-row height & clutter**: The previous container rendered 4+ stacked bands simultaneously (`dock-row`, `status-strip` with `Parent`/`Child`/`Full page`/`Save bundle`, permanent `#vp-viewports` checkbox strip, raw DOM breadcrumb path, and `<small>` status banner).
- **Competing copy controls**: Two permanent copy buttons (`Quick Copy` and `Copy to Figma`) competed side by side in the top bar.
- **Microscopic text & cramped controls**: `10px–11.5px` copy inside stacked rows felt like a developer debug bar rather than a native design tool.
- **Permanent technical status lines**: Breadcrumbs and capture status prose stayed exposed permanently under the dock even at rest.

## 2. Redesigned Single-Row Floating Dock

Default resting geometry (bottom-center of viewport, content-based width, never spanning full width):
- **Height**: `52px` (target `48–56px`)
- **Outer padding**: `6px 8px`
- **Button size**: `36px` (`36–40px` square icon triggers)
- **Icon size**: `20px` uniform-stroke `currentColor` outline SVGs
- **Button gap**: `4px` (`6px` between groups separated by `1px × 20px` dividers)
- **Outer corner radius**: `15px` (`14–16px`), **Inner radius**: `8px`
- **Text size**: `13.5px` button labels, `12.5px` tooltips/badges
- **Dock items (left to right)**:
  1. `To Figma` SVG mark drag grip (`#dock-grip`, persists dragged position to `chrome.storage.local`)
  2. Tool group: `Select` (`#tool-select`), `Inspect` (`#inspect`), `Measure` (`#tool-measure`), `Colors` (`#tool-colors`), `Responsive` (`#tool-responsive`), `Assets` (`#tool-assets`)
  3. Divider
  4. Unified Copy split control (`#copy-split`):
     - Primary button (`#copy-primary`): single Coral CTA (`Copy to Figma`) running the user's preferred supported copy mode
     - Chevron button (`#copy-chevron`): opens `#popover-copy`
  5. Divider
  6. `More` menu (`#more-btn`) and `Close` (`#exit`)

All other controls (`Parent`, `Child`, `Full page`, `Visible`, viewport presets/checkboxes, raw DOM breadcrumbs, `Save bundle`, privacy toggles, shortcuts, capture history, and localhost `Bridge`) are completely removed from permanent dock visibility.

## 3. State & Panel Matrix

| UI Surface | Trigger / Condition | Content & Behavior | Dismissal |
| --- | --- | --- | --- |
| **Default Dock** | Toolbar / `Alt+Shift+F` | Single `52px` pill row; hover icons reveal `12.5px` tooltips. | `Esc` or `#exit` |
| **Selected Element State** | Click page element (`Select` active) | Coral outline (`2px`), neutral dashed parent outline, compact hover pill `#hud`, plus contextual `#sel-bar` above/below element (`Name · W × H`, `Parent`, `Child`, `Full page`, `Visible`, `Inspect`). | Click `Esc`, `Close`, or turn `Select` off |
| **Copy Dropdown (`#popover-copy`)** | Click `#copy-chevron` | Lists: `Copy to Figma (Plugin Import)` *(verified)*, `Quick Copy (Direct Canvas Beta)` *(unverified in Figma Desktop)*, divider, `Copy selected element`, `Copy full page`, `Copy visible viewport`, `Save capture bundle`. Persists preferred copy mode. | Click outside, `Esc`, or choose option |
| **Responsive Popover (`#popover-responsive`)** | Click `#tool-responsive` | Device cards (`Desktop 1440×900`, `Tablet 768×1024`, `Mobile 390×844`, `Current viewport`), expand `All presets`, `Custom W × H`, `Independent reloads`, `Side-by-side live preview`, status list, and primary `Capture viewports` button. | Click outside, `Esc`, or click `#tool-responsive` |
| **Inspector Side Panel (`#panel-inspector`)** | Click `#inspect` or `#sel-inspect` | Right-aligned floating panel (`320px` wide) with `Element` / `Page` tabs, `px`/`rem`/`em` switcher, collapsible sections (`Element` including DOM path breadcrumbs, `Dimensions`, `Layout`, `Spacing`, `Typography`, `Appearance`, `Effects`, `CSS` computed vs authored) and 1-click Copy buttons. | Click outside, `Esc`, or toggle `#inspect` |
| **Measure Overlay** | Click `#tool-measure` | Distance lines + pixel pills between selected and hovered elements, alignment snap guides, margin/padding tint bands, crosshair. | Toggle `#tool-measure` or `Esc` |
| **Colors Popover (`#popover-colors`)** | Click `#tool-colors` | `EyeDropper`, contrast checker (`AAA`/`AA`/`Fail`), selected element swatches, page palette (`CSS var` vs `inferred`), typography list, `CSS`/`JSON`/`Tailwind` token export. | Click outside, `Esc`, or toggle |
| **Asset Browser (`#popover-assets`)** | Click `#tool-assets` | Format filter tabs (`All`, `IMG`, `SVG`, `BG`), clean asset thumbnail cards (`name`, `format`, `W × H`), individual download & bulk manifest export. | Click outside, `Esc`, or toggle |
| **More / Settings Popover (`#popover-more`)** | Click `#more-btn` | `Layout Grid`, `Animations`, `Code Export`, `History & Favorites`, `Privacy & Shortcuts`, `Theme` (`Dark`/`Light`/`System`), `Capture Light + Dark`, overflow tools on narrow viewports, and `Localhost Bridge` (shown only on loopback/`file:` origins). | Click outside, `Esc`, or toggle |
| **Toast & Progress Pill (`#toast`)** | Transient action feedback | Brief compact pill floating above the dock (`Copied to Figma.`, `Selection captured.`, `Capture cancelled.`, or retryable error / live capture progress + Cancel). Hidden completely at rest. | Auto-dismiss / Close / Cancel |

## 4. Visual Token Matrix (Restrained Dual-Theme Palette)

| Role | Dark Theme (Default) | Light Theme |
| --- | --- | --- |
| Main surface | `#1C1C1C` | `#FFFFFF` |
| Elevated surface | `#252525` | `#FAFAFA` |
| Hover surface | `#333333` | `#F0F0F0` |
| Border | `#3A3A3A` | `#E5E5E5` |
| Primary text | `#F5F5F5` | `#171717` |
| Secondary text | `#A3A3A3` | `#737373` |
| Coral accent | `#ED795F` (text on accent: `#171717`) | `#ED795F` (text on accent: `#171717`) |
| Transitions | `140ms cubic-bezier(0.2, 0.8, 0.2, 1)` (`none` under `prefers-reduced-motion`) | Same |

## 5. Responsive Extension Breakpoints

- Supports `1920×1080`, `1440×900`, `1366×768`, `1024×768`, narrow windows (`< 580px`), display scaling, and browser zoom.
- All floating popovers clamp inside `viewport - 16px` safe bounds (`max-height: calc(100vh - 104px); overflow-y: auto`).
- Below `580px` viewport width, secondary dock tools (`Measure`, `Colors`, `Assets`) move into an overflow row inside `#popover-more` so remaining dock controls preserve `>= 36px` touch/click targets.

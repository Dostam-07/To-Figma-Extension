# Product decision for the first release

Use the [capability matrix](../KNOWN_LIMITATIONS.md) for current release status. The product keeps separate-frame reloads opt-in and offers retry, review and file transfer for responsive sessions.

For designers and contributors deciding what to ship, the first useful unit is a component you can change. Import a product card, replace the title, insert a sibling, and resize the frame. If that requires rebuilding the hierarchy, a visually close screenshot has little value.

## Product bet

The primary product is **Live Website → Native Editable Figma Design** (supporting both public sites and local/private/offline apps), not screenshot-to-Figma conversion. Existing tools already convert pages. Figma itself documents [browser capture and a hosted code-to-canvas route](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/). Free imports alone make a weak reason to switch. Test three promises with design teams.

- **Trust.** A deliberate selection stays in the browser and system clipboard until you paste. No account with this tool, server, background page reader, private format, or per-import meter.
- **Editability.** Preserve useful stacks, keep overlays independent, and measure cleanup by the edits a designer can perform immediately.
- **Honesty.** Explain inaccessible assets, substituted fonts, and geometry downgrades per selection. Never present a clipped list as complete.

### Dual-pipeline architecture (Website-first + optional Image-to-Figma)

- **Pipeline A — Website to Figma (Primary, implemented)**: Extracts live browser rendering data (`DOM`, `getComputedStyle`, geometry, Flexbox/Grid, text runs, local images, inline SVGs, CSS custom properties, scrollables, responsive layouts, and current app state) directly from the active tab without screenshot OCR.
- **Pipeline B — Image to Figma (Secondary, planned)**: Accepts uploaded screenshots or design references, infers visual hierarchy/text/spacing, clearly marks inferred properties as inferred (distinct from DOM-extracted properties), and emits the same `TO-FIGMA/1` intermediate representation so both pipelines share the native Figma node renderer.

The main costs are desktop plugin onboarding, clipboard exposure, large images, and the ambiguity of responsive intent at one size. Figma can sync the destination document. OS clipboard managers can retain or sync the payload. A local converter cannot guarantee that a design stays off the network after copying or importing.

## Workflow

Open a stable HTTP, HTTPS, `localhost`, `127.0.0.1`, `[::1]`, private-network, authenticated, offline, or permitted `file://` page, activate the extension, click the **Figma logo** for the **Capture** menu (**Capture page** / **Capture component** plus **Desktop / Tablet / Mobile / Current viewport** shortcuts), inspect elements on hover, click to select (`Shift+Click` for multi-selection), and navigate with `↑`, `↓`, or breadcrumbs. Open the dock's **Copy panel** (chevron) and choose three independent axes explicitly: **What to copy** = **Component**, **Full page** or **Visible area**; **How to copy** = **Quick Copy** (visual state only: native Figma `text/html`, no plugin, one screen size) or **Copy to Figma** (deep capture: `TO-FIGMA/1` bundle, plugin, scrollables, lazy content, observed interaction states, several screen sizes). Scope and depth are never conflated: changing one never silently changes the other. The primary button always states the route and scope (`Quick Copy · Component`). Quick Copy pastes straight onto the Figma canvas with Ctrl/Cmd+V; Copy to Figma pastes into the plugin's Clipboard tab. A successful copy means the browser wrote the payload; only Figma reports the native result. `Esc` cancels selection. The plugin supports Smart Auto Layout (default) and Measured positions (fidelity baseline).

### Import modes

Keep **Quick Copy (Beta)** fast with zero mandatory setup, and gate advanced workflows behind the Copy panel and progressive disclosure:

| Route / mode | Scope | Gate / Readiness |
| --- | --- | --- |
| Quick Copy (Beta) | Component, Full page (with upfront estimate and limits), or Visible area; one screen size; **currently rendered visual state only** | Shipping default route for single-size captures (`activeTab` + `scripting`); no plugin needed. Never traverses hidden scrollable content or explores extra states; full-page Quick Copy keeps ordinary below-the-fold document flow as native Auto Layout (every text layer inside a stack, pinned scroll spacers collapsed, delayed cross-origin map frames as native image fills) but excludes offscreen scroll containers with a visible warning, and over-budget captures explicitly offer **Copy to Figma** |
| Copy to Figma | Component, Full page, or Visible area; up to 12 screen sizes; **deep structural capture**: below-the-fold, vertical/horizontal/nested scroll containers, lazy content, carousels, tabs/expandables via optional recording, vectors, tokens, map states | Needs the To Figma plugin; bundled through clipboard, popup fallback, file or loopback bridge. Never captures outside the chosen scope or invents inaccessible content; disabled axes and traversal limits are clipped and reported honestly |
| Full Page | Complete accessible document and mounted scrollables | Quick Copy shows an estimate and switches to Copy to Figma when over node/byte budgets; Copy to Figma is preferred for full-site detail; pixel diff is an investigation signal (see [testing.md](testing.md)) |
| Responsive Capture | Multiple independent renders at Desktop/Web, Tablet, Mobile, extra presets and custom sizes | Requires opt-in viewport emulation (CDP) or real window resize; never fake by scaling one frame. When window bounds prevent a size and independent reloads are off, the failure names the remedy and offers one-click **Reload page in separate frames & retry** |
| Design System Only | CSS custom properties, tokens, typography/color styles, variables | Runs as the plugin's **Design system only** tab; 0.3.15 Figma Desktop 126.13.5 trials verified zero page layers with tokens-only and component masters only with components on; alias reuse and provenance remain open |
| Complete Capture | Responsive layouts + multi-theme modes + states + components + design foundations | Final phase after component, theme, and variable pipelines pass |

### Capture modes: Quick Copy vs Copy to Figma

- **Quick Copy** captures the currently rendered visual state at one screen size and writes native Figma Kiwi `text/html`. It defaults to **Use Arial** with exact PostScript face names so editable text layers paste visibly in Figma Desktop without a missing-font dialog or hidden glyphs; **Keep original** keeps site fonts and warns when Figma may hide them until replaced, and older implicit-original and `inter` preferences migrate to Arial unless the user explicitly chose Keep original. Quick Copy does not scroll, open menus, traverse hidden scroll containers or record interactions. Full-page Quick Copy includes ordinary below-the-fold document flow as native Auto Layout: block containers holding rows/grids become stacks, any leftover text is wrapped in a tight Auto Layout frame, tiny transform overlaps snap to contact, negative-margin overlapping blocks become absolute children, synthetic ScrollTrigger pin-spacer distances collapse, and delayed cross-origin map iframes become native image fills; offscreen scrollable content is clipped and reported, and over-limit selections explicitly offer **Copy to Figma** instead of silently switching route.
- **Copy to Figma** performs a deep structural capture within the selected scope. Its **Deep capture** options control horizontal scrollables, vertical scrollables, lazy content decoding, interactive prototype generation and native scroll preservation. Traversal is bounded (defaults: 64 steps, 3,200 ms, 500 items, 12,000 px extent), deduplicates item identities, restores the original scroll position, and records `traversal` / `meta.captureCompleteness` / truncation reasons rather than silently losing content.
- **Record interactions** is user-controlled and optional: explicit Start, Stop & keep, Discard; review and per-state Remove; at most 12 observed states; click, hover and focus-driven states; deduplication; no auto-clicking. Editable/sensitive inputs, form submissions, external navigation links and dangerous actions (pay, buy, delete, log in, submit) are blocked with a visible notice. States are labeled **observed** and never inferred.
- **Native reconstruction:** scrollable nodes become fixed-size clipping frames with inner `· Scroll content`, native `overflowDirection` (HORIZONTAL/VERTICAL/BOTH) and fixed/sticky children (`numberOfFixedChildren`) with corrected offsets; full-page deep captures can wrap in a viewport-height native-scroll frame; recorded states become frozen variants with native prototype reactions (`setReactionsAsync`) mapped from observed triggers; single-component observed state sets become a native Figma component set (`combineAsVariants`, `State=Default`, `State=expanded`, …) plus a Present preview instance.
- **Schema and compatibility:** capture schema v1 remains backward compatible; new fields (`positioning`, `identity`, scroll `overflowX/Y`, `snapType`, `position`, `itemIdentities`, `traversal`, `captureCompleteness`, variant `kind/baseVariant/state/observed/interactionId`, extended interactions) are optional. Observed transitions may target variant `0` (return to default), which the schema permits and the plugin validates before creating reactions.
- **Verification status:** automated coverage lives in `tests/deep-capture.test.mjs`, `tests/interaction-recording.test.mjs`, `tests/plugin-deep-ui.test.mjs` and `tests/map-prototype.test.mjs`; live `shikshagraha.org` acceptance compared Quick Copy (8 text layers, 9 skipped) with Copy to Figma on the same navigation component (2 observed variants, 12 text in the expanded state, 2 observed ON_CLICK transitions) and imported the real bundle in Figma Desktop 126.13.5 (component set + Present preview, 57 layers · 20 text · 19 Auto Layout, 2 observed reactions created, 2 overflowing text boxes reported). Manual Present-mode scroll playback and vector editing remain open.

## Capability status

See [the capability matrix](../KNOWN_LIMITATIONS.md) for the authoritative release status.

### Visual inspection & UX principles

- **Compact dock, explicit Copy panel**: The single-row dock shows a clickable Figma-logo **Capture** menu (Capture page, Capture component, Desktop 1920×1080, Tablet 768×1024, Mobile 390×844, Use current viewport, direct copy action), labelled Select, Inspect, Measure, Colors, Sizes and Assets tools, a separate drag grip, an always-visible status line (`Selected: ... · next step`), first-run three-step coach marks (Pick page or component; Choose Quick Copy or Copy to Figma; Paste in Figma), and one primary button labelled `{Route} · {Scope}`. The Copy panel states What to copy (Component / Full page / Visible area) and How to copy (Quick Copy / Copy to Figma); progress and results stay in the panel and `Save as file` appears only under Copy to Figma. A window-limit failure with independent reloads off offers one-click **Reload page in separate frames & retry** (`#frame-retry`) rather than auto-enabling frame reloads. Settings (nested scroll, separate-frame reload, map states, hidden opacity:0 text, privacy, budgets, theme, shortcuts) live in one More → Settings pane; the three product breakpoints stay available under Sizes.
- **Distinct overlays without layout mutation**: Render hover, selected, parent-container, scrollable-container, and multi-selection indicators inside a closed shadow root (`pointer-events: none`) so page CSS and layout remain untouched.
- **Honest report and warnings detail**: Every capture carries text-integrity counters by skip reason, truncation data and font names; post-copy toasts show the next step, hidden-text retry and **View details**, which opens grouped warnings (Text & Readiness, Fonts, Images & Vectors, Size & Limits, Layout & Styles). Captured-state wording distinguishes `visibility: hidden`, `display: none`, clipped/off-screen inactive carousel slides and real node-limit omissions; collapsed pin spacers and visually captured map iframes are reported as warnings. Every import reports imported bounds/viewports, total layers, editable text count, Auto Layout coverage %, native vector count, asset counts, captured scrollable containers, missing fonts/assets, layout downgrades and actionable warnings. Never claim complete success when content was omitted or downgraded.

### Canvas organization (multi-frame & complete imports)

Single-component Quick Copy lands centered on the active page. Multi-viewport, multi-theme, and Complete Capture workflows will organize outputs into clearly named pages or sections (`Imported Screens`, `Responsive Layouts`, `Design Foundations`, `Components`, `Component States`, `Asset Library`) based on user preference and available Figma Plan APIs (e.g., Variable collections/modes fallback to native Paint/Text/Effect styles when restricted).

## Which product should follow the trial?

| Direction | Immediate benefit | Decision |
| --- | --- | --- |
| One component at a time | Fast feedback on typography, alignment, and editing | Start here |
| Whole dashboards first | Tests completeness early | Add after container-level regressions are reproducible |
| Native clipboard first | Eliminates plugin onboarding | Revisit if a public local writer appears |
| Design system extraction first | Attractive to library owners | Require repeated evidence and explicit review of merges |

## Native editing contract

Every successful card needs frame containers, native Auto Layout stacks, live text, independently editable paints and effects, and an image fill. SVG is reserved for individual vector assets or an explicitly reported local fallback. Never use SVG or pixels to flatten an entire card, section, or page. An attractive raster export proves only appearance. Use the [native mutation suite](audits/card-trial.md) to evaluate behavior.

## Proposed MVP release gates

1. Import cards, navigation, dialogs, and a two-axis table from controlled fixtures in Figma Desktop. Every visible fixture string must be editable and every supported asset accounted for.
2. Measure native box error and PNG differences using [the test protocol](testing.md). Compare smart and fixed versions. A high Auto Layout count never overrides a visual regression. **Pixel diff is an investigation signal** — text antialiasing differences between Chrome and Figma renderers produce 2–4% changed pixels on text-heavy pages despite identical geometry (see [diff attribution](../scripts/diff-attribution.mjs)).
3. Edit a title, add a row, and resize each unambiguous stack. Record the cleanup actions and compare to rebuilding by hand.
4. Include mounted scroll descendants and report gaps in coverage. Restore offsets on cancellation and failure before enabling active scrolling.
5. Repeat imports without saving intermediate files. Confirm that missing fonts, blocked images, unsupported content, and interrupted imports produce useful recovery guidance.

A capture includes rendered text, image pixels, and accessibility names. Use only content you may reproduce. Do not use this prototype for secrets or sensitive documents. Review [known limitations](../KNOWN_LIMITATIONS.md) before testing.

# Product decision for the first release

Use the [capability matrix](../KNOWN_LIMITATIONS.md) for current release status. The product keeps independent frame reloads opt-in and offers retry, review and file transfer for responsive sessions.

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

Open a stable HTTP, HTTPS, `localhost`, `127.0.0.1`, `[::1]`, private-network, authenticated, offline, or permitted `file://` page, activate the extension, inspect elements on hover, click to select (`Shift+Click` for multi-selection), navigate with `↑`, `↓`, or breadcrumbs, and choose **Copy to Figma**. Focus the open plugin and paste once. A successful copy means the browser wrote the payload. Only the plugin reports a completed import. `Esc` cancels selection. The plugin supports Smart Auto Layout (default) and Measured positions (fidelity baseline).

### Import modes

Keep **Quick Copy** fast with zero mandatory setup, and gate advanced workflows behind progressive disclosure:

| Mode | Scope | Gate / Readiness |
| --- | --- | --- |
| Quick Copy | Selected component, multi-selection, or region | Shipping default (`activeTab` + `scripting`) |
| Full Page | Complete accessible document and mounted scrollables | Gated on container-level visual regression; pixel diff used as investigation signal (see [TESTING.md](testing.md)) |
| Responsive Capture | Independent renders at 1920, 1440, 1280, 1024, 768, 390, 320 px, and custom presets | Requires opt-in viewport emulation (CDP) or user-driven resize; never fake by scaling one frame |
| Design System Only | CSS custom properties, tokens, typography/color styles, variables, components, asset library | Requires validated token & structural equivalence rules |
| Complete Capture | Responsive layouts + multi-theme modes + states + components + design foundations | Final phase after component, theme, and variable pipelines pass |

## Capability status

See [the capability matrix](../KNOWN_LIMITATIONS.md) for the authoritative release status.

### Visual inspection & UX principles

- **Minimal default bar, progressive disclosure**: Show selection label, dimensions, quick navigation (`Parent ↑`, `Child ↓`, breadcrumbs), **Full page**, the **Capture viewports** row, and **Copy to Figma** by default; tuck detailed layout metrics (`padding`, `margin`, `gap`, discovered CSS `@media` breakpoints, node and scroll budgets) into expandable inspector controls. The three product breakpoints stay visible because hiding them behind an advanced menu is what made responsive capture in the extension feel missing.
- **Distinct overlays without layout mutation**: Render hover, selected, parent-container, scrollable-container, and multi-selection indicators inside a closed shadow root (`pointer-events: none`) so page CSS and layout remain untouched.
- **Post-import quality report**: Every import reports imported bounds/viewports, total layers, editable text count, Auto Layout coverage %, native vector count, asset counts, captured scrollable containers, missing fonts/assets, layout downgrades, and actionable warnings. Never claim complete success when content was omitted or downgraded.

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

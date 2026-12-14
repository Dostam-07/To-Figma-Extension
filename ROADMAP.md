# Release plan

The [Round 3 audit](ROUND3_AUDIT.md) records implemented responsive capture changes. Open work includes device emulation, virtualized scroll completeness, and layout fidelity.

Use these gates to decide when to expand scope. Estimates assume one experienced engineer, prompt access to Figma Desktop, and a maintained fixture corpus. They are planning ranges, not delivery commitments.

| Phase | Estimate | Work and exit condition |
| --- | --- | --- |
| 1. Discovery and vertical slice | Edit checks passed | Desktop paste, edits, native exports, and local dashboard coverage ran. Test undo before broadening default scope. Pixel diff is an investigation signal (see [diff attribution](scripts/diff-attribution.mjs)); text antialiasing differences between Chrome/Figma renderers produce 2–4% changed pixels despite identical geometry. |
| 2. Component MVP & Inspector UX | 2–4 weeks | Inspector HUD (breadcrumbs, multi-select, layout/margin/padding/gap, breakpoints), sanitized inline `<svg>` via `createNodeFromSvg`, diagnostics report, rich text runs, font diagnostics, per-side borders. Pass card, dialog, navigation, and dashboard edit tests |
| 3. Layout & Full-Page Fidelity | 3–6 weeks | Smart default, pixel-first and maximum layout choices, CSS Grid and wrap, container queries, wrapper scoring, viewport/document/scroll modes, bounded virtual sampling with restored offsets |
| 4. Responsive & Theme Emulation | 3–6 weeks | Opt-in CDP / multi-viewport capture across 1920, 1440, 1280, 1024, 768, 390, 320, and custom presets; `prefers-color-scheme` and safe theme capture; non-destructive state snapshots (`ComponentSetNode`); verify restored browser state |
| 5. Design Systems & Components | 4–6 weeks | Explicit CSS custom property vs inferred token extraction, `figma.variables` collections/modes with style fallback, structural component/variant inference (opt-out toggle), organized canvas pages/sections |
| 6. Batch, Sync & Prototypes | 3–6 weeks | User-authorized multi-tab batch capture with shared assets/tokens, `setPluginData` diff/re-import with manual-edit protection, safe native prototype links/overlays/scrolls, memory and latency budgets |

## Decision points

- If paste into the desktop UI fails, isolate keyboard focus and clipboard size on each platform first. Evaluate paired local transport only after measuring repeatable failures.
- If fonts dominate the pixel differences, prioritize face selection and line breaks over broader capture modes.
- If virtualized content cannot be indexed reliably, expose captured ranges and gaps. Avoid synthesizing unseen rows.
- If designers need only a small section, optimize time to first editable component before automating whole-page workflows.

Review pilot results against [the release criteria](PRODUCT_SPEC.md). Visual regressions are tracked via native box error and pixel diff investigation signals.

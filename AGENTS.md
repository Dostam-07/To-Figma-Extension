# Contributor guide

Start with [progress](PROGRESS.md), [product scope](PRODUCT_SPEC.md), and [decisions](DECISIONS.md). Preserve a working local capture on every change.

## REAL DATA ONLY (non-negotiable)

Never introduce mock applications, sample product data, fabricated captures, placeholder designs, fake screenshots, simulated production results, or artificial success states into this repository. All production functionality must use actual source data and genuine integrations. If real data or a required integration is unavailable, report the limitation instead of inventing a substitute. Never mark a feature as delivered based solely on mocked tests, placeholder interfaces, or simulated results.

This policy applies to all future features, bug fixes, documentation, testing, demonstrations, and releases. The only synthetic content permitted is clearly-labeled test input inside the automated regression suite (`tests/`, `fixtures/`, `scripts/fixture.mjs`), which must never be shipped in distribution packages or presented as product evidence. Demo media, sample dashboards, and convenience replay pages have been removed and must not be reintroduced.

- Keep the shipping extension on activeTab and scripting. Do not add domain grants, debugger access, remote services, clipboard reads, or automatic page capture as incidental implementation changes.
- Keep page code in extension, data and layout rules in shared, and Figma API calls in plugin. Update the schema and compatibility tests together. Avoid importing browser globals into the sandbox.
- Keep controlled samples synthetic. Never commit real clipboard payloads, private exports, cookies, or traces. Generated files go under artifacts or dist. Rebuild from sources.
- Run `npm test` after changes. Follow [the native protocol](TESTING.md) before claiming a Figma result. Label recorder output explicitly. Inspect screenshots and investigate differences.
- Native editable text, Auto Layout, and independent fills are acceptance criteria. Do not flatten cards into SVG or bitmaps. Keep full-page work gated on the card trial.
- Give each rendered text segment one source owner. Preserve legitimate repeated content. Treat duplicate extraction and unexpected text overlap as reconstruction defects.
- Reconstruct compatible normal document flow with native Auto Layout. Justify any absolute positioning with source behavior or measured geometry. Keep text, frames, spacing, and sizing independently editable.
- Verify layout integrity and practical edits as well as visual similarity. Report actual Figma Desktop evidence separately from browser captures and API recorder tests. Leave unavailable native verification open.
- Record changed assumptions, evidence, open failures, and next steps in the relevant docs. Do not quietly raise a threshold or rasterize a subtree to make a test pass.

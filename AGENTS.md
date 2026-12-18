# Contributor guide

Start with [progress](docs/progress.md), [product scope](docs/product-spec.md), and [decisions](docs/decisions.md). Preserve a working local capture on every change.

## REAL DATA ONLY (non-negotiable)

Never introduce mock applications, sample product data, fabricated captures, placeholder designs, fake screenshots, simulated production results, or artificial success states into this repository. All production functionality must use actual source data and genuine integrations. If real data or a required integration is unavailable, report the limitation instead of inventing a substitute. Never mark a feature as delivered based solely on mocked tests, placeholder interfaces, or simulated results.

This policy applies to all future features, bug fixes, documentation, testing, demonstrations, and releases. The only synthetic content permitted is clearly-labeled test input inside the automated regression suite (`tests/`, `fixtures/`, `scripts/fixture.mjs`), which must never be shipped in distribution packages or presented as product evidence. Demo media, sample dashboards, and convenience replay pages have been removed and must not be reintroduced.

- Keep the shipping extension on activeTab and scripting. `storage` is limited to local preferences, dock position, history, onboarding/shortcuts and worker-session locks/pairing; `alarms` only keeps the optional localhost bridge pairing heartbeat alive in MV3. Do not add domain grants, debugger access, remote services, clipboard reads, or automatic page capture as incidental implementation changes.
- Keep page code in extension, data and layout rules in shared, and Figma API calls in plugin. Update the schema and compatibility tests together. Avoid importing browser globals into the sandbox.
- Keep controlled samples synthetic. Never commit real clipboard payloads, private exports, cookies, or traces. Generated files go under artifacts or dist. Rebuild from sources.
- Run `npm test` after changes. Follow [the native protocol](docs/testing.md) before claiming a Figma result. Label recorder output explicitly. Inspect screenshots and investigate differences.
- Native editable text, Auto Layout, and independent fills are acceptance criteria. Do not flatten cards into SVG or bitmaps. Keep full-page work gated on the card trial.
- Give each rendered text segment one source owner. Preserve legitimate repeated content. Treat duplicate extraction and unexpected text overlap as reconstruction defects.
- Reconstruct compatible normal document flow with native Auto Layout. Justify any absolute positioning with source behavior or measured geometry. Keep text, frames, spacing, and sizing independently editable.
- Verify layout integrity and practical edits as well as visual similarity. Report actual Figma Desktop evidence separately from browser captures and API recorder tests. Leave unavailable native verification open.
- Record changed assumptions, evidence, open failures, and next steps in the relevant docs. Do not quietly raise a threshold or rasterize a subtree to make a test pass.

## Figma plugin bundle compatibility (non-negotiable)

Figma runs plugin code inside a SES compartment whose import censorship is a
regular expression, not a parser. It rejects the text `import(` and `import.`
**anywhere** in the file, comments and string literals included, with
`SyntaxError: possible import expression rejected around line N`
(`SES_IMPORT_REJECTED`). A bundle can therefore pass TypeScript, `node --check`,
esbuild, every test and the packaging step and still refuse to start in Figma.

Every production plugin bundle must pass the Figma-specific gate before it is
packaged: `node scripts/verify-plugin-bundle.mjs`, which is also part of
`npm run build`. It parses the shipped file as a classic script, rejects
`ImportExpression`, `import.meta`, static module statements, `node:` builtins and
`chrome.*`, and runs the real SES shim over the file. `legalComments` stays
`"none"` for the plugin bundle (licences ship as separate files), and prose in
plugin strings must not end in `import.` or contain `import(`.

Passing TypeScript, GitHub Actions or a packaged ZIP does not establish that the
plugin starts. Do not describe plugin startup as verified without an actual
Figma Desktop launch.

## Documentation (non-negotiable)

- `README.md` is the product page. Engineered evidence, audits and internal plans live under
  `docs/` (`docs/architecture.md`, `docs/testing.md`, `docs/decisions.md`, `docs/product-spec.md`,
  `docs/progress.md`, `docs/audits/`). Do not grow the root with new reports: add to `docs/`.
- Every relative link and image must resolve. `npm run verify:docs` enforces it, checks that the
  README states the current `package.json` version, and compares against a real filesystem, not a
  pattern. It is part of `npm run check`, so a broken link fails CI.
- Media in `docs/media/` must come from the shipping product and a real page. Regenerate it with
  `npm run media` (which drives the real extension against a live URL) instead of hand-editing
  screenshots. Never present a browser render of `plugin/ui.html` as Figma Desktop, and never
  present test fixtures as product evidence.
- Claims carry a status: implemented and verified, implemented with verification pending, partial,
  experimental, planned, or unsupported. Do not promote a claim in the README without moving the
  matching row in `ROADMAP.md` and `KNOWN_LIMITATIONS.md` in the same change.
- Local agent configuration (`.claude/`, editor state, credentials) is never tracked.

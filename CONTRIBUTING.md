# Contributing to To Figma

Thank you for contributing! This guide covers the development workflow and standards.

## Getting Started

1. **Fork and clone** the repository
2. **Install dependencies**: `npm ci`
3. **Install Playwright**: `npx playwright install chromium --no-shell`
4. **Run tests**: `npm test` (verifies TypeScript and documentation links, builds, runs the suite)
5. **Build packages**: `npm run package` (produces distribution ZIPs in `dist/` and verifies them)

## Development Workflow

### Extension Development
- Source: `extension/` (TypeScript)
- Output: `dist/extension/` (compiled JavaScript)
- Load in Chrome/Edge: `chrome://extensions` → Developer mode → Load unpacked → select `dist/extension`

### Plugin Development
- Source: `plugin/` (TypeScript + HTML)
- Output: `dist/plugin/` (compiled JavaScript + HTML)
- Load in Figma Desktop: Plugins → Development → Import plugin from manifest → select `dist/plugin/manifest.json`

### Local Bridge (Optional)
- Source: `scripts/bridge.mjs`
- Output: `dist/bridge/`
- Run: `npm run bridge` (starts loopback server on `127.0.0.1:4179`)

## Code Standards

- **TypeScript strict mode** — both extension and plugin projects enforce strict checks
- **Prettier** — run `npm run format` before committing
- **REAL DATA ONLY** — no mock applications, fake dashboards, or simulated product demonstrations in production code. Synthetic test fixtures only in `tests/` and `fixtures/`.

## Testing

```bash
# Full test suite (TypeScript + build + tests)
npm test

# TypeScript only
npm run check

# Build only
npm run build

# Package for distribution, then verify every archive entry
npm run package

# Documentation gate: relative links, images and version references
npm run verify:docs

# Figma bundle gate: SES censorship, module syntax, manifest wiring
npm run verify:plugin

# Regenerate the README screenshots from the real extension on a live page
npm run media https://example.org/your-authorized-page

# Single test file
node --test tests/local.test.mjs
```

### Test Categories
- **Unit tests**: `tests/*.test.mjs` — isolated logic (schema, sizing, layout, etc.)
- **Integration tests**: Browser-driven tests using Playwright against `dist/extension`
- **API recorder tests**: Figma plugin calls recorded and validated without Figma Desktop
- **Visual regression**: PNG comparison via `scripts/diff.mjs` (requires manual Figma Desktop run)

## Pull Requests

1. Create a feature branch from `main`
2. Make focused changes with clear commits
3. Run `npm test` and `npm run package` locally
4. Update documentation if behavior changes
5. Open PR against `main` with description and testing notes

### PR Requirements
- All TypeScript checks pass
- All automated tests pass
- No new test failures introduced
- Distribution packages build correctly
- No mock/demo data in production code paths

## Documentation

- Product page and feature status: `README.md`
- Roadmap and acceptance conditions: `ROADMAP.md`
- Capability matrix and boundaries: `KNOWN_LIMITATIONS.md`
- Architecture and data flow: [docs/architecture.md](docs/architecture.md)
- Native verification protocol: [docs/testing.md](docs/testing.md)
- Decisions and trade-offs: [docs/decisions.md](docs/decisions.md)
- Audit history: [docs/audits/](docs/audits/)

Engineered evidence belongs in `docs/`, not in the repository root. `npm run verify:docs` fails on
a broken relative link or image, and on a README that states a version other than `package.json`.

## Architecture Notes

- **Pipeline A (Website → Figma)**: Primary, implemented. Live DOM + computed CSS extraction.
- **Pipeline B (Image → Figma)**: Secondary, planned. Screenshot inference with explicit "inferred" marking.
- **Shared schema**: `shared/schema.ts` — authoritative wire format (`TO-FIGMA/1`)
- **Layout solver**: `shared/layout.ts` + `shared/sizing.ts` — native Auto Layout inference
- **Renderer**: `plugin/render.ts` — creates native Figma nodes from schema

## Security

- No external network access in production extension/plugin
- Local bridge is opt-in, loopback-only, short-lived tokens
- Clipboard is user-mediated (no background clipboard access)
- Report security issues via GitHub Security Advisories

## License

By contributing, you agree your contributions will be licensed under the project's license.
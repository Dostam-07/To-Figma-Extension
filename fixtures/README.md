# Test fixtures

Everything here is isolated regression input. It is never shipped in a distribution
archive (`scripts/verify-release.mjs` rejects `fixtures/`, and the packaging script
reads explicit file lists only), and it is never used as product evidence: the
README screenshots come from the real extension on live pages.

| File | What it is | Direct reader |
| --- | --- | --- |
| `card.html` | A single product-card document with a header, image and footer, used as the small capture target. | `scripts/fixture.mjs`, which `tests/browser.test.mjs` serves |
| `tide.png` | The raster image the card and the acceptance page reference; the only binary asset the tests load. | `tests/browser.test.mjs`, `tests/dashboard-fixture.mjs`, `tests/local.test.mjs`, `tests/session-flow.test.mjs`, `tests/lifecycle.test.mjs` |
| `acceptance/index.html` | A page whose navigation hides below 640 px, with a footer, a form and a scrollable body, used for responsive, hidden-element and visible-scope checks. | `scripts/acceptance.mjs`, used by `tests/viewports.test.mjs`, `tests/session-flow.test.mjs` and `tests/local.test.mjs` |
| `dashboard/index.html`, `dashboard/studio.css`, `dashboard/studio.js`, `dashboard/orbit.svg` | A small app with a scrolled panel, an inline SVG and local routes, used to exercise local-server capture, relative assets and scroll offsets. | `tests/dashboard-fixture.mjs`, used by `tests/local.test.mjs` |

Every file here has at least one live consumer; removing any of them fails a test.
Keep new fixtures synthetic, minimal and referenced by a test. Never commit a real
capture, cookie, token or private page here.

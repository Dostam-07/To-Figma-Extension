# Engineering decisions

Round 3 keeps live window resize and optional independent reloads. It serializes joins to the window coordinator and records a separate restoration record for each capture session. The clipboard defaults to 24 MiB of UTF-8. See the [audit](audits/round3-audit.md).

Use this record to revisit the choices behind the first local import. Evidence reviewed on 2026-12-13. The linked specifications define capabilities. The [test log](progress.md) records which paths ran.

## 1. Select a local transfer

| Path | Fidelity and reliability | Cost, exposure, and decision |
| --- | --- | --- |
| Plain text envelope → focused plugin paste | Native node creation through a supported API. Ctrl+V into the focused desktop plugin produced a native card in the [trial](audits/card-trial.md) | Selected. One explicit paste, no daemon, predictable error handling. Base64 adds roughly one third before copies in memory |
| Direct SVG paste | [Figma documents vector paste](https://help.figma.com/hc/en-us/articles/360040030374-Copy-assets-between-design-tools). It doesn't encode native Auto Layout or a reliable editable text tree | Suitable only for an isolated illustration |
| Native opaque clipboard | [Figit](https://github.com/figitdesign/web-to-figma) demonstrates a third-party approach. Private encoding, version skew, platform clipboard sanitization, font metadata, and no stable error channel threaten compatibility | No such encoding in this build. Reassess with a documented writer and cross-version contract tests |
| First-party capture | [Code to canvas](https://developers.figma.com/docs/figma-mcp-server/code-to-canvas/) can target a clipboard through remote MCP. The same service documents HTML conversion and its own Chrome extension | Useful benchmark. Remote processing conflicts with the default data boundary. No public standalone third-party serializer identified |
| Local relay or native helper | Chunking and acknowledgments are attractive for large captures | Defer until measured clipboard failures justify installation. Require explicit pairing, short-lived transfers, origin checks, and no ambient listener access |
| File exchange | Recoverable, inspectable, extra steps and persistent copies | Reserve for explicit diagnostics |

The [plugin event list](https://developers.figma.com/docs/plugins/api/properties/figma-on/) has no general native-canvas paste hook. This is a finding about published interfaces, not a claim that direct paste is impossible. [Clipboard writes](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText) need a secure context. Prepare data before the button click to retain user activation. Use the [paste event](https://developer.mozilla.org/en-US/docs/Web/API/Element/paste_event) inside the UI. The extension asks for neither read nor write clipboard permission. The [offscreen API](https://developer.chrome.com/docs/extensions/reference/api/offscreen) adds lifecycle and permissions without a demonstrated benefit here.

### Desktop findings

Ctrl+V into a focused plugin UI worked with the captured JSON in Figma Desktop. A clipboard write initiated inside the plugin was blocked. Keep writing in Chrome and accept user paste in the plugin. The desktop host also rejected an assumption about the parent sender. Each UI session now uses a random correlation value that the sandbox echoes in its replies.

[Chrome native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) needs an installed host and a new permission. It only reaches the local helper. The Figma sandbox still needs an allowed route to that helper. A paired loopback channel would add authentication, discovery, replay protection, lifecycle, and deployment work. The plugin has no network access and the trial required no helper. The [official clipboard destination](https://developers.figma.com/docs/figma-mcp-server/code-to-canvas/) still depends on hosted capture. Keep the local JSON adapter and one paste.

## 2. Select the rendering source

| Architecture | Strengths | Failure mode and maintenance |
| --- | --- | --- |
| Isolated MV3 script with measured DOM | Same live state and fonts, fast for small selections, narrow access with [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) and [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) | Chosen. Main-thread style reads, incomplete paint order, no access to protected content |
| [Debugger](https://developer.chrome.com/docs/extensions/reference/api/debugger) and [DOMSnapshot](https://chromedevtools.github.io/devtools-protocol/tot/DOMSnapshot/) | Batch snapshot of layout, text boxes, selected styles, optional paint data. Emulation can test breakpoints | Additional permission and debugger warning, broad snapshots including irrelevant content, attach conflicts, protocol churn. Consider an opt-in research build only |
| Accessibility tree | May clarify roles and grouping | Omits decorative and layout-only structures, can contain sensitive names. Prefer local roles first. Never use it to recover excluded fields |
| Reload HTML inside a plugin or headless service | Repeatable for self-contained fixtures | Loses application state, session-dependent resources, and fonts. Server adds operating cost and disclosure |
| Raster tracing | Captures effects in a bounded region | Poor text, structure, and editability. Reserve local pixels for explicitly disclosed unsupported leaves |

The [Builder.io repository](https://github.com/BuilderIO/figma-html) illustrates the separation between HTML capture and a plugin. [Figit’s MIT-licensed implementation](https://github.com/figitdesign/web-to-figma/blob/main/LICENSE) is evidence of direct paste experiments. These are references only. This repository implements its own capture, schema, layout solver, and renderer. The build includes the license of the bundled Zod validator.

## 3. Keep the schema and test rig independent

One npm project reduces tooling during discovery. TypeScript isolates browser and editor global types. esbuild emits self-contained scripts. Plain UI markup keeps the initial surface small. Reconsider React when multi-selection or detailed warning inspection warrants persistent state. A runtime-validated intermediate representation lets the importer reject malformed clipboard text before touching a file. No external inference, subscription, analytics, or backend.

The unresolved decision is how much visual error users accept for responsiveness. Collect paired Figma exports, layer edits, and cleanup times before raising the tolerance or training any scoring system.

## 4. Stage advanced capture capabilities safely

| Capability | Architectural path | Why staged / Boundary |
| --- | --- | --- |
| Multi-viewport & pseudo-state / theme emulation | Shipping build uses `activeTab` + `scripting` (manual resize/state + `@media` discovery). Automated multi-viewport, `:hover`/`:focus`, and `prefers-color-scheme` emulation require opt-in `chrome.debugger` (`Emulation.setDeviceMetricsOverride`, `CSS.forcePseudoState`, `Emulation.setEmulatedMedia`) | Keeps default extension free of the intrusive `debugger` permission banner and attach conflicts; guarantees viewport/state restoration in `finally` when opt-in mode is introduced |
| Inline SVG preservation | Sanitize self-contained `<svg>` DOM in `capture.ts` (inline `currentColor`, strip scripts/events/`<foreignObject>`/external refs) and import via `figma.createNodeFromSvg` | Preserves sharp editable vectors for icons/logos while keeping card/section containers strictly native Auto Layout frames |
| Design tokens & Figma Variables | Separate source-defined CSS custom properties from inferred clusters; target `figma.variables` collections/modes with Paint/Text/Effect style fallback | Figma Variables and multiple modes depend on file plan limits; never silently coalesce visually distinct colors or spacing |
| Component inference & re-import sync | Structural AST equivalence + opt-out toggle; store source fingerprints in `node.setPluginData` for non-destructive diffing | Automatic merging or silent overwriting breaks designer trust if layout fidelity (< 2% diff) and edit checks are not solved first |
| Plugin URL import & browser bridge | Opt-in authenticated loopback bridge (`scripts/bridge.mjs` on `127.0.0.1` + `devAllowedDomains`) with zero-daemon Guided Browser Capture clipboard fallback; `chrome.windows.update` + isolated same-origin/snapshot `<iframe>` responsive capture | Keeps shipping extension on `activeTab` + `scripting` (no broad host grants or `debugger` banner), enforces `captureId`/`requestId`/`sourceUrl`/viewport validation, and restores browser window & scroll state in `finally` |

## 5. Run responsive capture from the extension, with one engine and no new permission

The audit finding was blunt: responsive capture existed only in the plugin's URL flow, so the picker offered a **+ Viewport** button that required manual resizing between captures. A designer with a painkiller task ("show me this page at three widths") should not have to drive the browser by hand.

| Decision | Alternative rejected | Why |
| --- | --- | --- |
| Extract the resize/capture/restore loop into `extension/viewport-job.ts` and call it from both the bridge job (`controller.execute`) and the picker's own port job (`worker.runViewportJob`) | Keep the bridge loop and write a second one in the worker | Two loops drift. The bridge's loop had already accumulated the hard-won details: two resize attempts, `saved.changed` bookkeeping, a headless-window restorability cap, per-capture `meta.viewport` verification, and `finally` restoration. Both entry points now share those exact behaviours and their failure messages |
| Resize the real browser window per viewport; use the existing isolated live `<iframe>` only when the window cannot reach the size, and always record which one was used | CDP `Emulation.setDeviceMetricsOverride` | CDP needs the `debugger` permission and its banner, plus attach conflicts with DevTools; the project's permission budget is `activeTab` + `scripting`. Window resize also keeps the real session, cookies, open modals and theme state, which is the point of capturing in the browser |
| Keep the picker's overlay visible during a viewport job and hide only the selection outlines | Hide the whole overlay while capturing, as the bridge path did | With three viewports the overlay is hidden for seconds at a time, which made progress unreadable and **Cancel** unclickable. The overlay subtree is already excluded from every capture walk, so hiding it was never required for correctness |
| Default the viewport selection to **Current viewport** | Default to Desktop + Tablet + Mobile | Requirement 2 of the product scope keeps one-click copy of what you see. Responsive capture is opt-in by ticking sizes, and the button then says how many it will capture |
| Re-identify a selected element by selector + tag + accessible name at each viewport, and fail that viewport when it is hidden, missing or replaced | Capture the nearest ancestor, or fall back to the viewport root | Silently capturing a different element is worse than a named failure. Responsive navigation genuinely removes elements, and the report now says so ("hidden at this width") |
| Offer an explicit bundle-file fallback (`Save as file` in the picker, `Open bundle file` in the plugin) above the practical clipboard size | Let a large payload fail, or require the bridge | The clipboard is the zero-daemon path; payloads above the configured clipboard budget use files. The file keeps the same versioned envelope, and the bridge remains optional |

## 6. Keep two real transfer routes and record each desktop defect

- **Quick Copy and Copy to Figma stay separate.** Quick Copy writes Figma Kiwi `text/html` for direct paste of frames, Auto Layout, text, rectangles and images; Copy to Figma keeps the richer `TO-FIGMA/1` bundle for viewports, tokens, vectors, map states and diagnostics. In 0.3.14 Figma Desktop trials both routes produced editable native output on real Shikshagraha captures. Quick Copy still rasterises small inline SVG icons and does not carry variables; those belong to Copy to Figma.
- **Settle capture instead of asking the user to wait.** A real capture at the wrong moment included layers with opacity below 1. `extension/wait.ts` now waits for fonts, bounded finite animations, scroll-through reveals for full-page and tall component targets, and busy/skeleton/loading states (including animated gradient placeholders) with visible timeout warnings. Text left at opacity 0 is counted by reason and offered through an explicit **Include hidden text** retry rather than dropped silently.
- **Resolve Figma font styles per family.** Figma families disagree on style names (`Semi Bold` for Inter, `SemiBold` for Source Sans 3). `shared/fonts.ts` supplies ordered weight/italic candidates used by both Quick Copy Kiwi and the plugin renderer; the toast lists fonts Figma may ask to replace, and Quick Copy offers **Fonts: Keep original / Use Inter**.
- **Image Reference is offline geometric segmentation, not OCR.** A section screenshot with clear structure reconstructs native frames and editable geometric text blocks; a full 1440 × 900 viewport screenshot produced zero regions. The reserved OCR-language field is hidden from the UI, and Figma plan limits fall back from Variables to Styles with a warning.
- **Extract components must survive stale child handles on large multi-viewport bundles.** On a 0.3.14 bundle the option failed twice with `in get_y: The node with id "15:2642" does not exist`: after a group converted and removed a duplicate subtree, later groups could still reference cached child handles whose backing node no longer existed, and those reads threw outside the per-group `try`. In 0.3.15 `extractComponentsAcrossRoots` walks live ancestor chains (`nodeAlive`), treats stale signatures as non-matches, filters dead nodes at every grouping stage and only removes live sources; `onReplace` updates mappings regardless of node type; and `layout-audit.ts` plus the post-extraction reflow/drift passes report a removed node instead of aborting the whole import. A fresh Figma Desktop 126.13.5 import of the 3-viewport Shikshagraha bundle with **Extract components** on completed with **73 components** and structural warnings, and `tests/plugin-clipboard-ui.test.mjs` simulates stale removed-child handles. Structural matching and merge review remain future work.
- **Design System Only removes its temporary layout scaffolding.** Extracting tokens and components needs a built node tree, but leaving that tree on the page contradicts the mode's promise of "no layout frames" and still reports zero-layer tokens import. In 0.3.15 `plugin/render.ts` deletes the temporary viewport roots after extraction, first re-parenting only top-level component masters (stopping at INSTANCEs) to the current page in a wrapped grid when Reusable components is on; `plugin/main.ts` handles a rootless result. Figma Desktop 126.13.5 verified an empty page for tokens-only (styles persisted) and 68 component masters with no screen frames for components-on. `tests/plugin-clipboard-ui.test.mjs` locks both page-layer assertions.
- **Show structural findings in product media.** The 3-viewport Shikshagraha import is real evidence even though it reports 20 unexpected overlaps, 47 overflowing text boxes and 2007.22 local box error. Media captions and documentation state those numbers rather than hiding them behind layer counts.

## 7. Permission budget: activeTab, scripting, storage and alarms

The manifest permission list is intentional and stays minimal. `activeTab` and `scripting` are the capture channel; the other two are local-only and do not grant page or network access:

| Permission | What it is used for | Why it is needed |
| --- | --- | --- |
| `activeTab` | Temporary grant for the tab the user activates the toolbar on | Captures the current page without broad host permissions |
| `scripting` | Injects the picker, worker calls and optional same-origin capture frames | Page code must run only after an explicit user action |
| `storage` | `storage.local`: capture preferences, dock position, history, onboarding and shortcuts. `storage.session`: capture locks, restoration records and optional bridge pairing | Keeps settings and recovery state across picker restarts; no remote sync or analytics |
| `alarms` | Periodic 30-second bridge pairing poll while a paired tab exists | MV3 service workers can sleep; the alarm keeps only the optional localhost bridge heartbeat alive and is cleared on reset |

No host permissions, `debugger`, `clipboardRead`, remote code or network services are requested. The Quick Copy popup fallback uses an extension-owned document and the user's clipboard only after a real click. Any future permission must be added here with the same justification and moved through the docs gates.

## 8. One Copy panel: route × scope, not a split menu

The product has two routes and three scopes, and the interface now states both explicitly in `shared/copy-cta.ts` and the dock's Copy panel:

| Axis | Values | Behaviour |
| --- | --- | --- |
| Scope | **Component**, **Full page**, **Visible area** | Component is disabled until an element is selected; selecting an element resets scope to Component. Scope is per copy and is not persisted in capture preferences. Full page Quick Copy shows an upfront node/byte estimate and switches to Copy to Figma on budget overflow |
| Route | **Quick Copy** (Beta), **Copy to Figma** | Quick Copy writes native Figma Kiwi `text/html` and needs no plugin. Copy to Figma writes a `TO-FIGMA/1` bundle for the plugin. The route preference is persisted; when more than one screen size is selected Quick Copy is disabled with the reason `Quick Copy supports one screen size. Use Copy to Figma or select 1 size.` and the effective CTA is Copy to Figma, without rewriting the stored preference |
| CTA label | `{Route} · {Scope}` plus `· N screen sizes` for multi-size Copy to Figma | Progress and results stay in the panel, never in the button. `Save as file` is exposed only under Copy to Figma. `Save capture bundle` and the capture bar/split menu are removed |

**Fallback copy window.** When the page's clipboard API rejects, `extension/copy.html` opens with its title and heading set to the current label (for example `Quick Copy · Component`), explains the one extra click, and keeps the real error visible on rejection. The dock toast explains why the extra confirmation window appeared instead of saying only “Copy Selection”.

## 9. Separate capture scope from capture depth (Quick Copy vs Copy to Figma)

| Decision | Rejected alternative | Why |
| --- | --- | --- |
| Make capture **scope** (Component/Full page/Visible area) and **depth** (Quick vs deep) independent controls, and never silently change one to satisfy the other | Treat "Advanced Copy" as just another scope, or silently switch Quick Copy to the plugin route when a page has scrollables or interaction states | The product promise of Quick Copy is the fast rendered visual state with no plugin; deep structural capture is a deliberate, more expensive operation that needs the plugin. Conflating them made offscreen content and hidden states unpredictable and violated scope boundaries. Over-budget or unsupported Quick Copy actions explicitly offer **Copy to Figma** instead of switching route behind the user's back |
| Keep Quick Copy single-viewport and depth `"quick"`; enforce deep capture only inside the chosen scope with bounded traversal and honest truncation | Unbounded whole-page crawling that clicks controls or follows frames outside scope | Deep capture must never invent inaccessible content or capture outside scope. Bounded budgets (`maxScrollSteps` 64, `maxScrollDurationMs` 3200, `maxScrollItems` 500, `maxScrollExtent` 12000), item identities, original scroll restore and `captureCompleteness`/`truncation` reasons keep traversal deterministic and auditable; disabled axes clip with warnings |
| Preserve scroll structure natively rather than flattening it: fixed-size clipping frames, inner `· Scroll content`, `overflowDirection`, fixed/sticky children via `numberOfFixedChildren`, optional viewport-height full-page native-scroll wrapper | Resize the outer frame to the full scroll height or bake in a frozen image | Native Figma prototype overflow is what makes deep captures interactive. Fixed children require corrected offsets; observed interaction snapshots are frozen with scroll baked in so variant transitions land on the right state. Preserve native scroll remains user-toggleable |
| Make interaction recording user-controlled and safety-first: explicit Start / Stop & keep / Discard, review/remove list, max 12 observed states, no auto-clicking, blocked sensitive/form/payment/delete/navigation actions | Automatic crawler clicking every button/link | Site actions can mutate data or trigger payments. The user knows which state matters; the recorder observes only real interactions, dedupes, blocks dangerous/sensitive targets with a notice and preserves explicit review/discard control |
| Emit only observed states and native reactions; observed component-state sets use `combineAsVariants` (`State=…`) + Present preview; schema allows observed transitions to variant `0` | Infer hover/focus/expanded states from CSS or fabricate prototype links | Inferred states can be wrong and mislead designers. Observed triggers map to real Figma triggers (`ON_CLICK`, `ON_HOVER`, `ON_PRESS`, `ON_DRAG`, `AFTER_TIMEOUT`); `SCROLL` states use native overflow with a warning instead of a fake click. Return-to-default transitions legitimately target variant 0 (found by the real Shikshagraha recording and fixed in `shared/schema.ts` with regression test), and destinations are validated before `setReactionsAsync` |
| Rename user-facing **Advanced Copy** to **Copy to Figma** everywhere (dock, panel, toasts, warnings, fallback window, plugin copy) while keeping the internal `"plugin"` mode | Leave two names for the same route | "Advanced" described neither the feature nor the destination. The new name pairs naturally with Quick Copy and matches the plugin's purpose; internal schema/bundle identifiers stay stable for backward compatibility |


**Repo hygiene.** Generated root-level scratch bundles (`test.js`, `test-main.js`, `test-ocr.js`) were removed from tracking and ignored; build output stays under `dist/` and working evidence under `artifacts/`. Product archives are allowlisted and never include either directory.

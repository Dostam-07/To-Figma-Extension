# To Figma competitive audit

Reviewed on December 15, 2026. The html.to.design column records documented features. A product benchmark requires matching captures and native Figma exports. The findings below give no comparative scores.

| Capability | html.to.design documents | To Figma evidence and gap |
| --- | --- | --- |
| Website capture | URLs, private browser tabs and selected regions | **Partial.** Active-tab capture and authenticated local bridge. Whole-page fidelity varies with CSS and accessible content. |
| Browser extension | Inspector, browser capture and plugin handoff | **Partial.** The picker exposes Desktop/Web, Tablet and Mobile on active HTTP(S) tabs. Real-site and installed-browser evidence is recorded per run. |
| Clipboard and bundle files | Captures pasted in the plugin and native .h2d files | **Partial.** Local text envelope and file input share viewport review. Direct native canvas paste remains **Unsupported** through the documented interfaces used here. |
| Responsive rendering | Multiple viewports, themes and languages | **Partial.** Measured resize and explicitly enabled independent frame loads. Theme and locale reflect the actual current document. Cross-product batching is **Planned**. |
| Typography | Missing-font mapping and per-domain configuration | **Partial.** Editable text and font substitution warnings. Mixed runs, variable fonts, script shaping and per-domain preferences need work. |
| Assets | High-resolution enhancement and asset library tools | **Partial.** Browser-selected images, image fills, limited backgrounds, SVG and readable canvas. Asset source upgrades and advanced cropping need verification. |
| Native reconstruction | Auto Layout, styles, variables and hyperlinks | **Partial.** Native nodes and editable layout were demonstrated in prior Desktop trials. Grid spans, wrapping, stacking and fidelity thresholds remain open. |
| Design systems | Styles, variables, reuse and component options | **Experimental.** Optional extraction and Design System Only UI. Token alias and theme provenance, cross-page reuse and equivalence need editor evidence. |
| Prototyping | Hyperlinks and interactive hover variants | **Planned.** Flow recording and supported prototype links remain unverified. |
| Import automation | Bulk import and re-import options | **Partial.** Authenticated local URL queue. Bulk workflows and non-destructive reconciliation are **Planned**. |
| Privacy | Extension for private websites | **Partial.** Local processing and no To Figma account, cloud renderer, subscription or credit limits. Browser clipboard, site permissions and Figma sync have separate boundaries. |
| Performance | Image enhancement and bulk options | **Partial.** Configurable node, scroll and clipboard budgets. Peak memory, elapsed time and parity lack a matched benchmark. |
| Installation | Published plugin and browser extension | **Partial.** ZIP and development-mode install. Store publication requires owner approval. |
| Documentation and releases | Public feature and installation docs | **Partial.** Repeatable build, checksum and byte parity checks. Fresh operating-system and Figma Desktop integration remain separate gates. |

Sources. [Product](https://html.to.design/) · [Documentation](https://html.to.design/docs/) · [Feature list](https://html.to.design/docs/free-features/) · [Import options](https://html.to.design/docs/import-options/) · [Pro plan](https://html.to.design/docs/pro-plan/) · [File import](https://html.to.design/docs/file-tab/)

## Phase 0 findings and verification

- The distributed plugin UI contained TypeScript syntax in a plain browser script, then referenced an undeclared Import button and bound status updates to the wrong paragraph. Corrected the UI initialization and added syntax validation during the build.
- Microsoft Edge exposed all three responsive controls on the public IANA Example Domains page. Capture at the current (921 × 849) viewport succeeded from the live tab, kept the same document, and embedded one asset. The same page captured Desktop / Web at (1440 × 900). The available window could not reach the Tablet and Mobile presets, and explicit iframe fallback could not access that page. The picker reported those failures.
- The existing native export pairs scored 3.6351% changed pixels for the card and 2.0128% for the dashboard against the unchanged 2% gate. These are reruns of saved comparisons. A fresh native trial and an equivalent competitor export are separate work.
- Figma Desktop loaded the distributed v0.3.2 manifest. Saved bundle and packaged loopback bridge imports both produced 76 layers, 26 editable text layers, 15 Auto Layout frames, and 1 of 1 assets from the live public IANA page. The maximum local box error was 22.00 px for the saved bundle and 19.80 px for the bridge. Each path used the current viewport of its browser session.
- TypeScript, distribution build, manifest validation and all 48 automated tests passed. The archives reproduced the same SHA-256 checksums and their entries matched the distributed files. Automated local-dashboard and responsive bridge tests use synthetic, test-only fixtures and the Figma API recorder.

- Clipboard review initially left Import selected disabled. Saved bundles hid the review, then waited for it. Both now use the same review. Bridge and guided URL queues submit immediately after validation. Complexity confirmation resends the same selected indices.
- The dormant CDP implementation detached before DOM capture, compared content dimensions with viewport dimensions and bypassed the window coordinator. Chrome also forbids optional debugger permission. The broken implementation and manifest entry were removed. Browser-owned Device Toolbar is the explicit manual emulation workflow. An automatic mode requires a separate permission-bearing release and user approval. [Chrome permission rules](https://developer.chrome.com/docs/extensions/reference/api/permissions)
- Packaging verification compares package bytes with compiled files and the build version. Run the packaging command after changing extension or plugin source and before redistributing.
- Automated API recorders and synthetic regression fixtures measure specific behavior. They do not count as real-site benchmark results or release-manifest Figma Desktop verification.

## Reproduce the benchmark

1. Choose an authorized public site or a real operator-provided localhost app. Record the route, viewport, DPR, theme, locale, fonts, authenticated state, source revision and selected scope. Keep private inputs and unauthorised client data out of shared artifacts.
2. Capture the same live state in both tools. Record which browser rendering path ran, along with any reload or font substitution. Use only documented competitor controls and the available plan.
3. Export the matching frames from actual Figma Desktop at 1×. Report pixel difference at the unchanged 2% gate, box error and text mismatches. Use the same clipping and antialiasing policy.
4. Edit a button label, reflow a paragraph, insert an item and change frame padding. Count retained native nodes, editable properties, missing assets, missing mounted scroll rows, token provenance and manual corrections.
5. Record elapsed time, peak memory, click count and recovery after cancellation or denied access. Repeat three runs and publish medians with device and tool versions.

Comparative results are unavailable until both tools run under matched conditions. See [the authoritative roadmap](../../ROADMAP.md) and [known limitations](../../KNOWN_LIMITATIONS.md).

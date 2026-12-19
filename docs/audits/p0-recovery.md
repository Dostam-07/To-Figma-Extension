# P0 recovery evidence, 19 December 2026

**Partial implementation. Release blocked.** Local 0.3.15 workspace based on 0a8e993. The comparison install was the locally available browser ZIP for 65de8d9068bdecd1c31768a463b510f7e96771ce, SHA-256 1171da2eba6a7c0d7fdc7a41a4ed6a1f403ba694f0c04de17e1a4c27b900618f. No historical capture supplied a result. Source inspection did not establish any fixture replay or site-specific success branch. The automated suite still depends on isolated regression inputs. Removed standalone serving entry points and restricted the portable source archive. No personal captures were deleted.

## Observed failures

The original OpenLLM failure could not be reproduced conclusively. The audited worker had an unscoped readiness barrier that could throw `Unstable layout` before target extraction. That is a code defect, not an observed error from the user's session. The first fresh Advanced attempt timed out waiting for an enabled confirmation button with `locator.click: Timeout 12000ms exceeded`. A separate harness wait for document completion timed out after 15 seconds. The audited ZIP then transferred 1,867,452 plain-text bytes on retry despite a settle timeout and 27 warnings. The source marked it complete. The initial Shikshagraha attempts lost the page frame or did not confirm the clipboard write. No audited Shikshagraha tree was available for a paired measurement.

On OpenLLM the audited Quick route produced 347,618 HTML bytes and zero plain-text bytes. A text-only probe can report zero for this real clipboard. It cannot establish a native paste failure or success.

## Fresh Chromium observations

The fresh production ZIP matrix also ran Advanced Import and Quick Copy at desktop size on all six requested public sites. Each case used a new profile and a real confirmation click. Results were mixed:

| Site | Advanced full page | Quick full page | Findings |
| --- | --- | --- | --- |
| OpenLLM | Clipboard and file matched; truncated at 15 s; 1,474 layers, 278 text, 23 retained | Clipboard wrote `text/html`; partial result, 1,495 layers, 286 text | The captured tree still omitted content or reported unresolved warnings. |
| Shikshagraha | Clipboard and file matched; truncated at 15 s; 324 layers, 95 text, 12 retained; iframe surface failed | Frame 0 removed during capture | The confirmed top-gap correction remains; deep capture and maps still need work. |
| IANA example domains | Complete; 88 layers, 38 text | Complete; 88 layers, 38 text | Advanced file matched clipboard. This is the cleanest current transfer case. |
| GitHub | Initially failed schema validation because `meta.containerQueries` exceeded the 32-item schema cap. After deduplication and bounding: clipboard and file matched, truncated; 1,083 layers, 158 text, 28 retained | Frame access error requiring host permission | Metadata validation is fixed; capture is still incomplete, and the Quick route remains intermittent. |
| Google | Complete; 81 layers, 22 text | Complete; 81 layers, 22 text | Advanced file matched clipboard. |
| YouTube | Failed with “Select a visible, stable element.” | Same failure | The available page state did not provide a capturable root. No site-specific bypass was added. |

The 30-second bounded traversal change was included in the latest package, but the six-site matrix above used the preceding packaged ZIP. OpenLLM and Shikshagraha still need fresh reruns against the latest package.

Each case used a clean profile and 1440 × 900 viewport. The clipboard confirmation UI was used without pre-granted permissions. Reports and payloads are local only. Runs named p0-retry and p0-final used intermediate extension ZIPs e8c5cc10 and 2275b167 respectively. The latter predates the nested surface clipping and SVG error fixes. Each listed Advanced download matched its clipboard SHA-256.

| Site and run          | Root / scroll height in px | Layers / text / assets | Root steps / retained subtrees | Largest tree gap, start + height in px | Advanced bytes | Quick HTML bytes |
| --------------------- | -------------------------- | ---------------------- | ------------------------------ | -------------------------------------- | -------------- | ---------------- |
| OpenLLM audited retry | 8521.78 / 8522             | 1680 / 342 / 4         | 12 / unreported                | 1463 + 164                             | 1867452        | 347618           |
| OpenLLM p0-retry      | 8522 / 8522                | 1182 / 194 / 3         | 6 / 13                         | 3934 + 534                             | 1159438        | 626250           |
| OpenLLM p0-final      | 8522 / 8522                | 1346 / 234 / 2         | 5 / 10                         | 3934 + 574                             | 2479985        | 1038918          |
| Shikshagraha p0-retry | 10312.40625 / 10312.40625  | 432 / 113 / 42         | 15 / 54                        | 91 + 686                               | 4115863        | 3224066          |
| Shikshagraha p0-final | 10312.40625 / 10312.40625  | 399 / 106 / 35         | 15 / 18                        | 8490 + 654                             | 5360303        | frame removed    |

Both patched runs were truncated. The later OpenLLM run stopped traversal after five steps, with fewer text layers and a larger gap than the audited retry. The later Shikshagraha run retained hero content after the sibling merge fix. The earlier hero gap was absent. The remaining lower gap needs visual investigation. The measured spacer delta came from the page and was propagated once. Matching heights do not establish completeness.

The gap proxy projects visible text, image and SVG boxes onto the vertical axis in root coordinates, intersects clipping ancestors vertically, excludes horizontally off-page boxes and measures uncovered intervals. It ignores backgrounds, masks, occlusion, decorative paint and native reflow. These are structured-tree measurements across independent page loads. No pixel comparison or native blank-region improvement can be inferred. For example, the later Quick OpenLLM serialization decoded to 1,406 node changes, 246 text records and 615 stack records. These are serializer counts only.

## Checks and outstanding work

Node 24.16.0 and a clean npm ci were used locally. Historical Actions run 50239566124 failed Windows and lint checks on picker TS2322 and TS2339 errors involving truncation metadata. Runs 50394459612 and 50402424694 subsequently passed on earlier sources. No remote CI run covers these workspace edits.

The three-mounted-row regression retained 12 distinct styled rows in order, including repeated text, and restored the scroll position. This is synthetic algorithm coverage. Production virtualization and offscreen lazy state coverage remain unverified. A disappearing ancestor or content that changes identity across positions can still defeat the merge. Individual in-flight reads can exceed the traversal deadline. SVG Quick support is limited to simple solid shapes, with per-layer raster fallback for unsupported geometry. Complex editable vectors require Advanced Import. Diagnostics last for the open picker session. The typed options projection does not create a single frozen object shared across process boundaries.

Keep all release and fidelity claims open until the full [live protocol](../testing.md) passes. Browser screenshots, clipboard parsing, SES startup and the API recorder cannot verify the Desktop plugin launch, paste, file import, native edits, Present interactions or visual fidelity. No authorized private application results are included.

## Capture engine reruns and native Desktop import

The capture engine package (SHA-256 `f36eccdae4409320611fb7bdff270465fdc70695b0d0d0b8c801da05df22e8ee`) was freshly tested at 1440 × 900 against OpenLLM and Shikshagraha using the production extension, browser activation and clipboard confirmation:

| Site | Transfer | Completeness | Layers / text / assets | Observed issues |
| --- | --- | --- | --- | --- |
| OpenLLM | Advanced clipboard and saved bundle match; 3,133,371 bytes | Partial | 1,515 / 287 / 4 | Scroll position did not settle; 26 warnings; unreadable or unloaded images retained as empty rectangles |
| Shikshagraha | Advanced clipboard and saved bundle match; 2,965,924 bytes | Truncated | 400 / 101 / 37 | 46 warnings; graphical surface and iframe capture failed; scroll position did not settle; the 12,000 px traversal bound was reached |

These reruns improve the earlier report of a 15-second traversal timeout, but do not establish complete page fidelity. All browser actions had focused pages and active user activation. Capture files and reports are under ignored `artifacts/p0-latest/`; the downloaded Advanced bundles matched the captured clipboard SHA-256.

Figma Desktop 126.13.5 was launched with the local plugin. On a new empty document, the real IANA Example Domains Advanced bundle produced by the headed production extension was pasted into the plugin and imported. The actual page appeared on the canvas with a nested layer tree. Selecting its article frame showed native Auto Layout controls and fill/hug sizing in the Design panel. This establishes plugin launch, clipboard intake and one real native document import. This pass did not verify direct text editing, practical resize edits, Quick Copy canvas paste, scroll playback, image fidelity, or the six-site responsive matrix. The IANA source bundle reported 88 layers, 38 text nodes and zero assets; no raster or fixture data was substituted.

The production Quick Copy route was also run against IANA at 1440 × 900. It reported complete and wrote `text/html` (83,978 bytes) for 88 layers and 38 text nodes. A direct Figma canvas paste attempt did not produce an observable new layer in the open test document. Opening a clean draft to isolate the paste left the Figma window black/unresponsive, so the native Quick Copy paste remains failed/unverified. The browser clipboard capture is real; it is not evidence of a Figma import. The diagnostic HTML is in ignored `artifacts/p0-native-quick/`.

The live harness was then changed to keep its headed browser context open for a bounded interval after reading the clipboard. On a fresh run with a 90-second hold, the clean Figma draft still had an empty layer tree after Ctrl+V while the browser context remained open. This rules out the test harness closing the clipboard owner as the cause. The Figma crash screen recovered after Reload and displayed the earlier Round 2 document with its existing layers; Figma reported that offline changes had synced. The test draft remained separate and empty. The current serializer's Kiwi envelope is unchanged from the previous repository revision apart from SVG handling, so this failure still needs investigation against the real Figma paste path.

A second held-open attempt used Quick Copy Component on IANA. It wrote `text/html` (78,718 bytes) and reported complete, but the clean Figma document again stayed empty. The report counted 2 layers and zero text nodes. This reproduces the native paste failure on both Component and Full page scopes; no serializer workaround has been shipped without a confirmed format-level cause.

## Quick Copy clipboard investigation

Chromium's asynchronous HTML write escaped the angle brackets in the Kiwi markers. Quick Copy now writes the HTML from a user-initiated copy event in the extension's confirmation window. The live harness starts a visible browser and checks the actual MIME type and literal markers in a paste event.

The first IANA recheck used headless Chromium and returned 83,927 bytes of HTML to a browser paste event. Figma's draft stayed empty. Holding the browser open did not make the headless clipboard a reliable Desktop test.

A second IANA full-page capture ran in visible Chromium at 1440 × 900 from browser ZIP `5c263220ba592e6d9ef9a4cd98bf598ae3e980411a5a5fdfd27d9f98da711c2b`. The extension reported 83,931 bytes and the paste event returned 84,003 bytes of `text/html`, including Chromium's HTML wrapper and intact Kiwi markers. The captured tree contained 88 layers and 38 text layers. Figma Desktop 126.13.5 pasted the capture directly into a blank draft and created a native `body` frame with vertical Auto Layout and dimensions of 1425 × 910. The article showed Fill width and Hug height. The `Example Domains` heading entered native text editing, accepted a change and was restored with Undo.

A separate live **Quick Copy · Component** run on the IANA logo link used ZIP `c462744d7ba66555049aa93e4f66fe3d8513f6081497ccc43e72fb459cdc148b`. The browser paste event returned 78,739 bytes of `text/html`. Figma Desktop pasted a 234 × 22 frame with a 234 × 72 image child. The logo and caption were visible and extended beyond the frame's bounds. This verifies component paste and records a remaining geometry discrepancy.

The 1× Figma PNG measured 1425 × 910, matching the encoded root. The 1440 × 900 browser screenshot included a 15 px scrollbar. Its header ended at y=128 and the footer started at y=649, consistent with the export within 1 px. Images and text appeared in the principal page sections. The export differed in font metrics and omitted the arrow in the Instructions and Guides control and the Further Reading list bullets. The browser dock obscured some footer details in the screenshot. The native comparison is therefore partial. Local images and clipboard files are under ignored `artifacts/p0-raw-quick-iana-headed-2/`.

## Advanced clipboard recovery and native scroll playback

Before the activation fix, both OpenLLM and Shikshagraha produced downloadable Advanced bundles in visible Chromium but remained at `transfer prepared` for the live harness deadline. The paste event contained no clipboard formats. The transfer awaited the page-origin clipboard write after a deep capture had outlasted the original user gesture. The picker now uses the extension confirmation window when the gesture has expired.

Fresh runs used browser ZIP `c462744d7ba66555049aa93e4f66fe3d8513f6081497ccc43e72fb459cdc148b` at 1440 × 900. All three clipboard payloads matched their saved files by SHA-256.

| Site | Completeness | Layers / text / assets | Root and scroll height | Retained subtrees | Clipboard bytes |
| --- | --- | --- | ---: | ---: | ---: |
| OpenLLM | Partial | 1,453 / 272 / 4 | 8522.28 px | 26 | 2,893,318 |
| Shikshagraha | Truncated | 405 / 103 / 38 | 10302 px | 19 | 5,332,075 |
| IANA | Complete | 88 / 38 / 0 | 910 px | 3 | 116,515 |

The OpenLLM run reported 26 warnings including unsettled scrolling and unavailable images. The Shikshagraha run reported 48 warnings including unsettled scrolling and unavailable graphical surface or iframe pixels. The retained subtree counts come from live captures. They do not establish retention of recycled rows on those sites.

The largest interior gap in the structured tree was about 510 px at y=3131 for OpenLLM and 654 px at y=8481 for Shikshagraha in the latest headed runs. In the preceding capture engine package, the same proxy measured 164 px at y=1464 and 654 px at y=8489, respectively. Viewport scrollbar and page-state differences apply. The geometry now reconciles root and scroll-content heights, and these measurements still show uncovered areas that need investigation.

The same ZIP captured both primary sites at tablet and mobile sizes. Every saved file matched the clipboard. These are browser results.

| Site and viewport | Status | Layers / text / assets | Root and scroll height | Retained subtrees |
| --- | --- | --- | ---: | ---: |
| OpenLLM 768 × 1024 | Truncated by the 30 s traversal budget | 1,096 / 221 / 3 | 9744.31 px | 21 |
| OpenLLM 390 × 844 | Partial with unsettled scrolling and unavailable images | 1,110 / 230 / 3 | 10975.28 px | 43 |
| Shikshagraha 768 × 1024 | Truncated with surface failures and the 12,000 px traversal bound | 348 / 86 / 20 | 11954 px | 21 |
| Shikshagraha 390 × 844 | Truncated with partial surface pixels and the 12,000 px traversal bound | 382 / 108 / 27 | 12352 px | 41 |

Figma Desktop loaded the fresh Shikshagraha saved file with **Wrap full pages in a scrolling prototype viewport** selected. The canvas showed a clipped native `Current viewport (1440×900)` frame and a nested `body · Scroll content` frame. The Prototype panel showed **Vertical** scroll overflow. In Present, wheel scrolling moved from the hero to **The Reality** and then the story cards. Some headings and cards were visibly faded and some regions sparse. Visual parity and full-page completeness are still open. The plugin review initially labeled the truncated input `Capture ready`. After the status fix and rebuild, Figma Desktop showed `Truncated capture ready` when the same file was opened for review.

Figma Desktop also opened the fresh OpenLLM saved file as `Partial capture ready` and imported it after complexity confirmation. The editable root measured 1430 × 8522.28 in Figma. The native report recorded **Imported with structural defects**, 1,504 layers, 272 text layers, 749 Auto Layout frames, 100 SVG nodes, 4 of 4 unique assets, 12 unexpected overlaps, 18 overflowing text boxes and 268.81 px maximum local box error. The Clipboard summary initially said `Import completed` despite the detailed report. The completion labels now use the same outcome, and the complexity confirmation scrolls into view.

## Current validation result

An earlier full run passed 119/119. Another run under browser and system load passed 109 of 118, with timeouts and closed browser targets. The current clipboard and plugin recovery run passed 118 of 119 in 616,907 ms. Chromium, Edge, `preview.test`, the offline path, plugin clipboard review and the package verification regression passed. The bridge lifecycle test stopped while the pairing UI was still checking the bridge and tab. It passed on an isolated rerun. The test wait now gives the worker time to reach its existing eight-second network timeout. Release remains blocked on incomplete native acceptance and the real-page fidelity failures.

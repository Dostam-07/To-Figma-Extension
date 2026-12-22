# Responsive capture and Auto Layout QA, 22 December 2026

**Recommendation — hold for fixes.** Tested the 0.3.19 working tree based on `f439709` with local changes, using the built extension and plugin. Desktop / Web is 1920 × 1080. A fresh profile initially selects Current viewport. These are separate choices.

## P1 · Full-page capture shifts centered content to the left

1. Open [Example Domain](https://example.com/) in Chromium. Choose Full page and Copy to Figma. Capture Desktop, Tablet portrait, Mobile and Custom 853 × 917 together.
2. Compare the first paragraph's left edge in the browser with the sum of the layer offsets inside each imported frame. In a separate run use Quick Copy with Tablet alone and Custom alone.

| Layout | Browser x | Full-page plugin recorder x | Leftward shift |
| --- | ---: | ---: | ---: |
| Desktop 1920 | 752 | 32 | 720 px |
| Tablet 768 | 176 | 32 | 144 px |
| Custom 853 | 218.5 | 32 | 186.5 px |

The real Quick Copy payloads also place the text group at x=32 on Tablet and Custom. The shift equals the centered 480 px body's left margin. Visible area on Custom retained a body offset of 186.5 px. The full-page result leaves most of the Desktop frame empty on the right. Local drift checks cannot detect a position already lost in the capture.

**Developer check.** Trace the document box expansion and root-relative coordinates in [capture.ts](../../extension/capture.ts). Preserve both the viewport and the centered body's offset. Regression coverage should measure the final paragraph and icon relative to the viewport on both transfer paths.

## P1 · Auto Layout breaks on a practical resize

1. In a normal Chromium window open [IANA Example Domains](https://www.iana.org/help/example-domains). Choose Full page, clear Current, select Tablet portrait and type 853 × 917 into Custom. Use Copy to Figma.
2. Open the resulting bundle in Figma Desktop 126.13.7 with the local development plugin. Keep Smart Auto Layout and import both views.
3. Set the Custom frame width to 600 px. Inspect the header and body, then restore 853 px.

**Native result.** Both roots had vertical Auto Layout and Hug height. Custom began at 853 × 917. At 600 × 961 the paragraphs wrapped and the footer moved down, but the header links extended onto the canvas to the right. Figma reported Auto Layout sizing on a child whose parent has no layout for Actions and ul. Inspect [native layout](../../plugin/native-layout.ts) and [sizing](../../shared/sizing.ts). At narrower widths the navigation should stay inside the frame while retaining editable links.

**Additional coverage gap.** On the Example Domain full-page captures above the recorder created fixed roots without Auto Layout in all four sizes. Tablet and Custom Quick Copy each encoded four stacked frames out of five and all seven texts under stacks, but the outer body had no stack. A saved OpenLLM full-page capture also had a fixed root with 810 stacked frames among 1,132 non-SVG frames in the recorder. A saved Shikshagraha capture had a vertical Hug root. Check [flow inference](../../shared/layout.ts) and the editability of ordinary sections separately from intentional viewport clips and floating elements. Counting nested stacks alone misses this failure.

## P1 · Size selection can end without any capture

- **Default action.** On Example Domain, keep Current selected, add Tablet under Sizes and click the enabled Quick Copy · Full page · 2 screen sizes button. It returns a single-viewport limitation with an offer to switch modes. No capture starts. Typing Custom while another size is selected has the same multi-size constraint. Show the supported action before the click. See [CTA logic](../../shared/copy-cta.ts) and [transfer handling](../../extension/picker.ts).
- **Restricted window.** In a fixed 1280 × 800 Chromium test viewport on IANA, Tablet 768 × 1024 and Custom 853 × 917 each failed on both routes with “Cannot access live frame”. Tablet landscape and the four-size job failed as well. GitHub's visible Tablet capture returned the same message. IANA refused framing with X-Frame-Options DENY. In a normal resizable window the IANA job recovered via live-tab resizing and temporary zoom, captured both sizes and restored the original window. A fixed test viewport is a stress case. A general failure in normal windows was not reproduced.

**Expected recovery.** Respect embedding restrictions. Explain when resizing and separate-frame capture both fail, name the affected sizes and offer a usable retry or Current viewport. Check [viewport jobs](../../extension/viewport-job.ts) and [frame validation](../../extension/responsive-frame.ts).

## P2 · Frame dimensions and import status diverge

- **Browser and recorder.** A normal-window [Shikshagraha](https://shikshagraha.org/) Tablet full-page capture measured 768 × 1024 yet produced a 753 px wide page. Example Domain Mobile measured 390 × 844 and produced a 375 px wide page. Compare document client width with window inner width on a system with a 15 px scrollbar. Full-page height may legitimately exceed viewport height. Verify the outer width independently of content width.
- **Native Desktop.** IANA's Tablet source root was 768.29 × 1024 after temporary zoom. Figma measured 768.29 × 1032.38. The plugin reported “Imported with visual warnings”, 8.38 px maximum local error, 200 layers, 70 text layers, 125 Auto Layout frames, two SVGs, zero unexpected overlaps and zero overflowing text boxes across both views. The recorder returned “Import completed” with no visual warnings for that same bundle. Investigate body, footer and table sizing before changing tolerances. This was a full-page import.

## P2 · Import placement can cover existing work

With an older full-page design centered in the Figma viewport, import the IANA pair. Both new frames landed over the earlier design. There was a gap between the new frames. The old layers remained intact. [The renderer](../../plugin/render.ts) centers the group without reserving free space around existing frames. Check placement against occupied canvas bounds or offer explicit placement. Only the two new test frames were moved to empty space after inspection.

## P2 · Embedded content needs repeat testing

On Shikshagraha, a fixed-window Tablet + Custom full-page job flagged Tablet as truncated with an inaccessible iframe and Custom as complete. Both extracted map images showed geography, colored pins and legends. A normal-window Tablet retry reported complete with an advisory about omitted clipped or overlapping surface pixels. Check the final retained layers against each iframe warning before attributing the warning to a missing map. Recheck the map, cards and section gaps in native 1× exports. The latest tests did not establish a missing map or exact section duplication.

## Verification boundary

- `npm test` passed 161/161, zero skipped or cancelled. Coverage includes Chromium and Edge, the picker, responsive sessions, restoration, clipboard and file flows, images and maps, interactions, the local bridge, plugin UI and API recorder. Controlled fixtures are regression inputs only.
- `npm run package` passed the manifest, TypeScript, documentation, SES and archive verification checks. The real Chromium [smoke check](../../scripts/live-browser-smoke.mjs) on Example Domain measured 1920 × 1080, 768 × 1024 and 390 × 844. A separate live run also included 853 × 917. Tablet and Custom with equal widths and different heights survived as distinct variants.
- Native Desktop evidence in this pass covers the IANA file import and resize above. Quick Copy results are decoded clipboard data. The visible Example Domain, robots.txt and Ponder captures passed in the recorder. Current native rechecks of those three, direct canvas paste, full 1× export comparisons, text and sibling edits and Present playback remain open. The manual `npm run verify:live` audit failed because reviewed measurements are absent. Follow the [native protocol](../testing.md) for sign-off.
- Local diagnostics use the `artifacts/qa-1920-` prefix. The suite, package, smoke, live, comparison, repeat, coordinates (`coords`), recorder and verify-live logs are ignored. Keep raw bundles and screenshots local.

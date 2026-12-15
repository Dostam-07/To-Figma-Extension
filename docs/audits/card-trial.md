# Native Figma card trial

Use this report to evaluate editing and fidelity independently. The test captured a [live daisyUI card](https://daisyui.com/components/card/) on 2026-12-13 and reconstructed it in Figma Desktop on Windows. Open **To Figma - Native Card Trial** in Drafts for the original and edited frames. The [browser reference](../../artifacts/card/aligned.png), [original frame export](../../artifacts/card/figma.png), [edited frame export](../../artifacts/card/edited.png), and [difference map](../../artifacts/card/diff.png) are local evidence. The PNGs were only used for validation.

## What went through the clipboard

The capture ran the same TypeScript extractor as the picker against a live public page (the capture script has since been removed under the REAL DATA ONLY policy; repeat the run with the shipping extension). The public image was readable through an explicit, credential-free CORS request. The captured text, dimensions, styles, and image were serialized in the v1 envelope. For this desktop check, the 479,419-character payload was copied from the saved text through Notepad and pasted with Ctrl+V into the focused trial plugin. Chromium separately tested the actual picker copy button and the plugin paste event. The complete extension-toolbar-to-desktop journey has not run as one continuous test.

Figma created a vertical root with a clipped image frame and a vertical content frame. The heading and paragraph are native text children of the content frame. The nested actions row holds a horizontal button frame and a native text label. The image is a rectangle with an IMAGE fill. The source button’s texture layer was omitted and reported. No SVG or full-card bitmap entered the design.

## Native checks

A Figma diagnostic (removed under the REAL DATA ONLY policy; its synthetic card checks were demo scaffolding, not product code) changed real nodes on temporary copies. The ten checks below passed in the editor.

| Check | Observed Figma result |
| --- | --- |
| Structure | 5 Auto Layout frames, 3 TextNodes, 1 image rectangle |
| Responsive controls | Root hugs height, content fills width, button hugs width, paragraph grows in height |
| Bounds | 384 × 411.75, compared with 384 × 411.25 CSS pixels |
| Button label | The longer label widened the button from 92 to 169 px and preserved its right edge. Chrome measured 91.28 to 168.86 |
| Paragraph | Tripling the text pushed the button down 98 px and grew the card by the same amount. Chrome also measured 98 px |
| Resize | Adding 80 px to the root made the image and content 464 px wide. The button retained its width |
| Gap and padding | Adding 12 px to both content gaps moved the button 24 px. Increasing top padding by 10 px moved it another 10 px |
| Independent properties | The check replaced the image fill, changed button fill, radius, and stroke width, and removed the clone’s effects without changing the original |
| Insert in list | Inserting a third card between two copies moved the last card 423.75 px, including 12 px spacing |
| Nested scroll | A controlled wrapper around the live card retained a 148 px vertical viewport over 450 px and a 270 px horizontal viewport over 384 px. Both frames clipped and exposed the expected prototype overflow. The image and all text survived |

The scroll check inspected native properties and bounds. It did not play the prototype, restore the starting scroll position in Figma, or load virtualized rows. The controlled browser test also checks that an absolutely positioned badge stays outside stack flow.

## Pixel comparison

**The visual gate remains open.** Chrome’s element screenshot rounded outward to 384 × 413 because the top edge was at 293.984375 px. The first panel comparison reported 5.56% difference. Capturing Chrome at the nearest integer origin and rounding up the measured dimensions yielded a 384 × 412 reference matching the native export. Neither image was scaled. The [bounds record](../../artifacts/card/bounds.json) preserves the coordinates.

The file comparison counted **5,751 of 158,208 pixels** at threshold 0.1 with antialiasing included, or **3.64%**. The plugin panel reported 3.48% after compositing both PNGs on white. Use the file comparison for the 2% gate. Run it from the project root. A nonzero exit is expected for this trial.

```powershell
npm.cmd run diff -- artifacts/card/aligned.png artifacts/card/figma.png artifacts/card/diff.png
```

The largest residuals are on text and the button. Figma loaded Inter Semi Bold in place of Outfit and Segoe UI Regular and Semibold for system UI. The 0.5 px height difference and the omitted texture also warrant inspection. The score covers the frame bounds and excludes exterior shadow pixels. Do not broaden capture to whole pages on this result.

[`npm run diagnose`](../../scripts/diff-attribution.mjs) splits that score. Of the 5,751 changed pixels, **5,289 (3.3431%) are within two pixels of dark ink**, where two rasterisers are free to disagree about antialiasing, and **462 (0.292%) sit on flat colour**. Of those 462, a 93 × 5 strip of 184 pixels runs along the button's bottom edge and 71 pixels sit in the four rounded corners; every other cluster is under ten pixels. Substituting the Outfit face is the reason the ink share is larger here than on the dashboard, which measured 99.8% ink and 0.004% flat colour. Searching thirteen whole- and half-pixel offsets found the minimum at `(0, 0)`, so the residue is not a rounded coordinate or a baseline shift. The number is reported as measured; the gate is unchanged.

# To Figma roadmap

Prioritize verifiable local capture and editable Figma output. See [the competitive capability matrix](COMPETITIVE_AUDIT.md) for implementation status and evidence. A checkbox requires passing the corresponding acceptance gate.

## 1. Stable foundation

- [ ] Verify Chrome and Edge on authorized real sites, then import the same capture in Figma Desktop through the exact distributed manifest using both the bridge and a saved bundle.
- [ ] Verify responsive selection, cancellation, worker recovery and restoration during real browser captures.
- [x] Measure package reproducibility and require ZIP parity verification before every distribution. Consecutive v0.3.2 package runs produced matching SHA-256 checksums, and release verification checked every ZIP entry.

## 2. Core competitive parity

- [ ] Verify clipboard, file and optional bridge workflows for multiple viewport, theme and locale combinations.
- [ ] Use real supported website themes and locale settings. Evaluate explicit authorization for an independent debugger-enabled build.
- [ ] Benchmark the same real pages in both products and publish fidelity, effort and performance results.

## 3. Native conversion fidelity

- [ ] Pass the IANA text and document-flow acceptance check in Figma Desktop at Desktop, Tablet, and Mobile, including native range links, overlap diagnostics, and parent-resize behavior.
- [ ] Meet the 2% visual gate and independent editability checks for typography, Grid, Flexbox, CSS effects and images.
- [ ] Verify bounded scroll, virtual lists, nested frames and dynamic content with restoration and omission diagnostics.

## 4. Design system intelligence

- [ ] Verify source token provenance, aliases, style reuse, component equivalence and optional theme modes in real Figma files.
- [ ] Verify shared foundations across viewports and pages.

## 5. Interactive prototyping

- [ ] Record user-driven states and create supported native Figma prototype links. Preserve real overlays and navigation.

## 6. Non-destructive synchronization

- [ ] Verify stable source identity, change review and safe handling of edits and conflicts.
- [ ] Validate local HTML, MHTML and archive import in isolated rendering contexts.

## 7. Local developer ecosystem

- [ ] Add an optional authenticated local developer API and supported MCP interface after bridge reliability gates pass.
- [ ] Evaluate store and Figma Community distribution with owner approval.

# To Figma

<img src="docs/media/logo.svg" alt="To Figma" width="92" height="92">

[![GitHub Actions CI](https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Dostam-07/To-Figma-Extension/actions/workflows/ci.yml)

To Figma is an open-source, local-first browser extension and Figma development plugin. It captures rendered HTML and CSS into native editable layers. The clipboard and file workflows require no To Figma account, cloud service, subscription, credits or bridge.

1. Run `npm ci` and `npm run package`. Load `dist/extension` from Chrome or Edge's **Load unpacked** control.
2. In Figma Desktop, import `dist/plugin/manifest.json` through **Plugins → Development → Import plugin from manifest**.
3. Activate To Figma on the page you want. Select the current viewport, Web, Tablet, Mobile or a custom size. Choose the capture scope and copy the result.
4. Paste in **Clipboard** in the plugin. For a responsive bundle, select the viewports and click **Import selected viewports**. **Open bundle file** uses the same review. The optional loopback bridge connects the URL workflow to an authorized active browser tab.

Use the browser's own Device Toolbar to set the live viewport manually when window bounds prevent that size. Capture **Current viewport** in this mode. Independent live frames are an opt-in alternative that can rerun website initialization or fail due to frame restrictions.

Version 0.3.3 preserves compatible paragraphs as single editable text layers with styled ranges and links. Install both updated packages and recapture older exports to pick up the new text ownership and geometry.

## Real capture comparison

The GIF alternates between the live IANA browser capture and the native Figma Desktop export at the 390 px mobile width. The import preserved editable text and Auto Layout. The full-page comparisons remain above the 2% visual gate.

![Alternating browser and Figma Desktop screenshots of the IANA Example Domains mobile page](docs/media/iana-mobile-comparison.gif)

[Static Figma export](docs/media/iana-mobile-figma.png) · [Source page](https://www.iana.org/help/example-domains) · [Verification protocol](TESTING.md) · [Engineering evidence](PROGRESS.md)

[Installation and available packages](INSTALL.md) · [Authoritative roadmap](ROADMAP.md) · [Competitive capability matrix](COMPETITIVE_AUDIT.md) · [Known limitations](KNOWN_LIMITATIONS.md) · [Architecture](ARCHITECTURE.md) · [License](LICENSE)

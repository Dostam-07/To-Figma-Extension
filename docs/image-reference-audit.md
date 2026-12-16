# Image Reference Implementation Audit

**Date**: 2026-12-16
**Current Version**: 0.3.14

## Current Implementation Overview

The Image Reference feature (Pipeline B) currently exists in two parts:
1. **Plugin UI** (`plugin/ui.html`): Image tab with drag-and-drop, file upload, and paste support
2. **Plugin Main** (`plugin/main.ts`): `import-image` message handler

## Current Behavior

### What it Does
- Accepts PNG, JPEG, GIF images via file upload, drag-and-drop, or clipboard paste
- Validates image signatures (magic bytes)
- Resamples oversized images (>4096px) locally before import
- Creates a single FrameNode containing a RectangleNode with an IMAGE fill
- Reports "Pipeline B · Raster image reference only" warning
- Produces 2 layers (frame + rectangle), 0 texts, 0 layouts

### What it Does NOT Do
| Capability | Status |
|-------------|--------|
| Text recognition (OCR) | ❌ Not implemented |
| UI element detection | ❌ Not implemented |
| Layout hierarchy inference | ❌ Not implemented |
| Auto Layout generation | ❌ Not implemented |
| Component detection (buttons, cards, etc.) | ❌ Not implemented |
| Style extraction (colors, radii, shadows) | ❌ Not implemented |
| Image asset separation (photos vs UI) | ❌ Not implemented |
| Design system extraction | ❌ Not implemented |
| Native editable text nodes | ❌ Not implemented |
| Responsive behavior inference | ❌ Not implemented |

### Current Pipeline
```
Image Input → Validation → Resample (if needed) → Create Frame + Rectangle + Image Fill → Done
```

## Limitations

1. **Single bitmap import**: The entire image becomes one raster fill in a rectangle
2. **No text editing**: All text is baked into the image
3. **No layout structure**: No frames, no Auto Layout, no hierarchy
4. **No component recognition**: Buttons, cards, inputs are not detected
5. **No style extraction**: Colors, shadows, radii cannot be edited independently
6. **No asset separation**: Photographs cannot be extracted as individual assets
7. **Fixed 4096px limit**: Large screenshots are downsampled
8. **No confidence reporting**: No indication of what could/couldn't be reconstructed

## Architecture Gaps for Image-to-Design

### Required New Components
1. **Image preprocessing pipeline** (Web Worker)
   - Decode, resize, normalize
   - Color space handling
   - Tile large images

2. **OCR Engine** (Web Worker)
   - Tesseract.js or similar local OCR
   - Text line/word detection
   - Font property estimation
   - Confidence scoring

3. **Visual Region Detection** (Web Worker)
   - Edge detection
   - Connected component analysis
   - Rectangle/region segmentation
   - Hierarchical grouping

4. **UI Element Classifier** (Web Worker)
   - Button, input, card, nav detection
   - Shape classification
   - Pattern recognition

5. **Layout Inference Engine** (Web Worker)
   - Alignment detection
   - Spacing analysis
   - Auto Layout structure inference
   - Hug/Fill/Fixed sizing decisions

6. **Style Extractor** (Web Worker)
   - Color clustering
   - Shadow/radius detection
   - Typography analysis

7. **Figma Reconstruction Engine** (Plugin Main Thread)
   - Node creation from reconstruction plan
   - Auto Layout application
   - Style application
   - Asset handling

8. **Validation & Repair** (Plugin Main Thread)
   - Geometry validation
   - Overlap detection
   - Auto Layout repair

## Integration Points

- **Shared Schema**: Extend `Capture` type for image-derived data
- **Renderer**: Reuse `plugin/render.ts` for node creation
- **Design System**: Integrate with existing `import-ds` pipeline
- **UI**: Add reconstruction modes to Image tab

## Local-First Requirements

All processing must run locally:
- OCR: Tesseract.js (WASM) in Web Worker
- CV: Pure JS/WASM in Web Worker
- No external API calls
- No model downloads without consent
- Memory bounds enforced

## Performance Targets

| Metric | Target |
|--------|--------|
| Max image dimension | 8192px (configurable) |
| Max processing time | 30s (with progress) |
| Memory limit | 512MB |
| Node count limit | 5000 |
| Cancellation support | Required at each stage |

## Testing Requirements

- Real screenshots from authorized sites
- No fabricated test images in production
- Regression tests for existing website capture
- Visual comparison tests in Figma Desktop

## Next Steps

1. Add Web Worker infrastructure for image processing
2. Integrate Tesseract.js for OCR
3. Build visual region detection pipeline
4. Implement layout inference
4. Create Figma reconstruction from plan
5. Add UI for reconstruction modes
6. Integrate design system extraction
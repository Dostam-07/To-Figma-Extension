# Image-to-Design Reconstruction Architecture

**Version**: 1.0
**Status**: Design Phase
**Dependencies**: Tesseract.js, local CV utilities

## Overview

This document describes the architecture for converting reference images into editable Figma designs with native Auto Layout. The pipeline runs entirely locally using Web Workers to avoid blocking the Figma plugin main thread.

## Pipeline Stages

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         IMAGE-TO-DESIGN PIPELINE                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐    ┌──────────┐  │
│  │   INPUT      │───▶│  PREPROCESS  │───▶│   OCR +      │───▶│  REGION  │  │
│  │  (File/      │    │  (Worker)    │    │  TEXT DETECT │    │  DETECT  │  │
│  │   Paste/     │    │  - Decode    │    │  (Worker)    │    │  (Worker)│  │
│  │   Clipboard) │    │  - Normalize │    │  - Tesseract │    │  - Edges │  │
│  └──────────────┘    │  - Tile      │    │  - Lines     │    │  - CC    │  │
│                      └──────────────┘    └──────────────┘    └──────────┘  │
│                             │                    │                  │       │
│                             ▼                    ▼                  ▼       │
│                      ┌──────────────────────────────────────────────────┐  │
│                      │           UI ELEMENT CLASSIFICATION               │  │
│                      │  (Worker)                                         │  │
│                      │  - Shape analysis                                │  │
│                      │  - Pattern matching                              │  │
│                      │  - Component heuristics                          │  │
│                      └──────────────────────────────────────────────────┘  │
│                                      │                                      │
│                                      ▼                                      │
│                      ┌──────────────────────────────────────────────────┐  │
│                      │           LAYOUT HIERARCHY INFERENCE              │  │
│                      │  (Worker)                                         │  │
│                      │  - Alignment groups                              │  │
│                      │  - Spacing patterns                              │  │
│                      │  - Parent-child relationships                    │  │
│                      │  - Auto Layout structure                         │  │
│                      │  - Hug/Fill/Fixed sizing                         │  │
│                      └──────────────────────────────────────────────────┘  │
│                                      │                                      │
│                                      ▼                                      │
│                      ┌──────────────────────────────────────────────────┐  │
│                      │           STYLE EXTRACTION                        │  │
│                      │  (Worker)                                         │  │
│                      │  - Color clustering                              │  │
│                      │  - Shadow/radius detection                       │  │
│                      │  - Typography analysis                           │  │
│                      │  - Asset separation (photo vs UI)                │  │
│                      └──────────────────────────────────────────────────┘  │
│                                      │                                      │
│                                      ▼                                      │
│                      ┌──────────────────────────────────────────────────┐  │
│                      │           RECONSTRUCTION PLAN                     │  │
│                      │  (JSON, sent to main thread)                     │  │
│                      │  - Node tree with styles                         │  │
│                      │  - Auto Layout configs                           │  │
│                      │  - Text content + font estimates                 │  │
│                      │  - Image asset references                        │  │
│                      │  - Confidence scores                             │  │
│                      └──────────────────────────────────────────────────┘  │
│                                      │                                      │
│                                      ▼                                      │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │                    FIGMA RECONSTRUCTION (Main Thread)                │  │
│  │  - Create nodes from plan                                          │  │
│  │  - Apply Auto Layout                                               │  │
│  │  - Apply styles (fills, strokes, effects)                          │  │
│  │  - Create text nodes with font loading                             │  │
│  │  - Place image assets                                              │  │
│  │  - Validate geometry & repair                                      │  │
│  │  - Report confidence & warnings                                    │  │
│  └─────────────────────────────────────────────────────────────────────┘  │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Data Structures

### Reconstruction Plan (Worker → Main Thread)

```typescript
interface ReconstructionPlan {
  version: 1;
  metadata: {
    sourceWidth: number;
    sourceHeight: number;
    processingTimeMs: number;
    mode: "smart-auto-layout" | "visual-fidelity" | "design-system-only";
    warnings: string[];
  };
  nodes: PlanNode[];
  assets: PlanAsset[];
  designSystem?: PlanDesignSystem;
  confidence: {
    overall: number; // 0-1
    textRecognition: number;
    layoutInference: number;
    componentDetection: number;
    styleExtraction: number;
  };
}

interface PlanNode {
  id: string;
  type: "frame" | "text" | "rectangle" | "ellipse" | "vector" | "component";
  name: string;
  bounds: { x: number; y: number; width: number; height: number };

  // Auto Layout
  autoLayout?: {
    direction: "horizontal" | "vertical" | "wrap";
    padding: { top: number; right: number; bottom: number; left: number };
    itemSpacing: number;
    counterAxisSpacing?: number;
    alignment: "start" | "center" | "end" | "space-between";
    primaryAxisSizing: "fixed" | "hug" | "fill";
    counterAxisSizing: "fixed" | "hug" | "fill";
  };

  // Styles
  fills?: PlanFill[];
  strokes?: PlanStroke[];
  effects?: PlanEffect[];
  cornerRadius?: number | { tl: number; tr: number; br: number; bl: number };
  opacity?: number;

  // Text-specific
  textContent?: string;
  textStyle?: PlanTextStyle;

  // Component reference
  componentId?: string;

  // Hierarchy
  children: PlanNode[];

  // Confidence & source
  confidence: number;
  source: "ocr" | "detection" | "inference" | "asset";
  warnings?: string[];
}

interface PlanAsset {
  id: string;
  type: "image" | "vector";
  mimeType: string;
  width: number;
  height: number;
  // Base64 or reference to decoded blob
  data: string; // base64 encoded
}

interface PlanTextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: "left" | "center" | "right" | "justified";
  textColor: { r: number; g: number; b: number; a: number };
  paragraphSpacing?: number;
}

interface PlanFill {
  type: "solid" | "gradient" | "image";
  color?: { r: number; g: number; b: number; a: number };
  gradient?: PlanGradient;
  imageAssetId?: string;
  scaleMode?: "fill" | "fit" | "crop" | "tile";
}

interface PlanStroke {
  width: number;
  color: { r: number; g: number; b: number; a: number };
  alignment: "inside" | "outside" | "center";
}

interface PlanEffect {
  type: "dropShadow" | "innerShadow" | "layerBlur" | "backgroundBlur";
  color?: { r: number; g: number; b: number; a: number };
  offset?: { x: number; y: number };
  radius?: number;
  spread?: number;
  visible?: boolean;
}

interface PlanDesignSystem {
  colors: PlanColorToken[];
  typography: PlanTypographyToken[];
  spacing: PlanSpacingToken[];
  radii: PlanRadiusToken[];
  effects: PlanEffectToken[];
  components: PlanComponentToken[];
}

interface PlanColorToken {
  name: string;
  value: { r: number; g: number; b: number; a: number };
  usage: "fill" | "stroke" | "text" | "background";
  confidence: number;
}

interface PlanTypographyToken {
  name: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  confidence: number;
}

interface PlanSpacingToken {
  name: string;
  value: number;
  usage: "padding" | "gap" | "margin";
  confidence: number;
}

interface PlanRadiusToken {
  name: string;
  value: number;
  confidence: number;
}

interface PlanEffectToken {
  name: string;
  effect: PlanEffect;
  confidence: number;
}

interface PlanComponentToken {
  name: string;
  nodeId: string; // references PlanNode.id
  description: string;
  confidence: number;
}
```

## Web Worker Architecture

### Worker Pool
```
Main Thread (Figma Plugin)
    │
    ├── Image Preprocess Worker
    ├── OCR Worker (Tesseract.js)
    ├── Region Detection Worker
    ├── Classification Worker
    ├── Layout Inference Worker
    ├── Style Extraction Worker
    └── Plan Assembly Worker
```

### Communication Protocol

```typescript
// Main → Worker
interface WorkerTask {
  id: string;
  type: "preprocess" | "ocr" | "detect-regions" | "classify" | "infer-layout" | "extract-styles" | "assemble-plan";
  payload: any;
  options: {
    mode: "smart-auto-layout" | "visual-fidelity" | "design-system-only";
    maxDimension: number;
    language?: string; // OCR language
    signal: AbortSignal;
  };
}

// Worker → Main
interface WorkerResult {
  id: string;
  type: "progress" | "result" | "error";
  progress?: { stage: string; percent: number };
  result?: any;
  error?: string;
}
```

## Stage Details

### 1. Image Preprocessing
- Decode image to ImageBitmap
- Convert to grayscale for CV operations
- Tile large images (>4096px) into overlapping tiles
- Generate image pyramid for multi-scale detection
- Output: `{ bitmap, tiles, pyramid, width, height }`

### 2. OCR + Text Detection (Tesseract.js)
- Initialize Tesseract with trained data
- Run on full image or tiles
- Extract: text lines, words, bounding boxes, confidence
- Estimate font properties from glyph metrics
- Output: `TextLine[]` with `{ text, bbox, confidence, fontEstimate }`

### 3. Region Detection
- Canny edge detection on grayscale
- Morphological operations to connect edges
- Connected component analysis
- Filter by size, aspect ratio, solidity
- Hierarchical grouping (parent containers)
- Output: `Region[]` with `{ bbox, type, children, confidence }`

### 4. UI Element Classification
For each region, classify using heuristics:
- **Button**: Rectangular, distinct background, text inside, consistent padding
- **Input**: Rectangular, border, placeholder text, icon areas
- **Card**: Container with shadow/border, multiple children, consistent internal spacing
- **Navigation**: Horizontal/vertical list of similar items
- **Avatar**: Circular/rounded square, image fill
- **Icon**: Small, simple shape, often SVG-like
- **Divider**: Thin line, full width/height of container
- **Badge**: Small, rounded, contrasting color, short text
- **Table**: Grid-aligned repeated structures
- **List**: Vertical repeated similar items
- **Dialog**: Centered container with overlay, close button
- **Tooltip**: Small, near trigger, arrow indicator

Output: `ClassifiedElement[]` with `{ region, type, confidence, properties }`

### 5. Layout Hierarchy Inference
- Group elements by alignment (left, center, right, top, bottom)
- Detect consistent spacing (grid, flex-like patterns)
- Build containment tree from region hierarchy
- Infer Auto Layout direction from child arrangement
- Determine Hug/Fill/Fixed from:
  - Fill: Element spans container width/height
  - Hug: Element sized to content with consistent padding
  - Fixed: Explicit size not matching content
- Detect wrapping from multi-row/column arrangements
- Output: `LayoutTree` with Auto Layout configs per container

### 6. Style Extraction
- **Colors**: K-means clustering on non-text pixels, extract dominant colors
- **Shadows**: Detect drop shadows via gradient analysis on edges
- **Radii**: Corner sampling on rectangular regions
- **Typography**: From OCR font estimates + text region analysis
- **Spacing**: Gaps between aligned elements
- **Assets**: Separate photographic regions (high frequency, many colors) from UI (flat colors, simple shapes)
- Output: `StyleMap` + `AssetMap`

### 7. Plan Assembly
- Merge all stage outputs into ReconstructionPlan
- Resolve conflicts (e.g., OCR text inside detected button)
- Assign confidence scores
- Generate warnings for low-confidence elements
- Output: `ReconstructionPlan`

## Figma Reconstruction (Main Thread)

### Node Creation Order
1. Load fonts (async, parallel)
2. Create image assets (figma.createImage)
3. Build node tree bottom-up (children first)
4. Apply Auto Layout to containers
5. Apply styles (fills, strokes, effects)
6. Set text content
7. Validate geometry
8. Report

### Font Handling
- Map estimated fonts to available Figma fonts
- Use Inter as fallback for sans-serif
- Use Roboto Mono for monospace
- Report substitutions in warnings

### Geometry Validation
- Check for overlaps (unexpected)
- Check text overflow
- Verify Auto Layout consistency
- Repair: adjust padding/spacing to resolve minor conflicts
- Report unrepairable issues

## Reconstruction Modes

| Mode | Description | Auto Layout | Text | Components | Styles |
|------|-------------|-------------|------|------------|--------|
| Smart Auto Layout (default) | Full reconstruction with meaningful layout | ✅ Nested | ✅ Editable | ✅ Inferred | ✅ Extracted |
| Visual Fidelity | Prioritize exact positions, editable where possible | ⚠️ Minimal | ✅ Editable | ⚠️ Basic | ✅ Extracted |
| Design System Only | Extract tokens/components, no screen layout | ❌ | ❌ | ✅ Inferred | ✅ Extracted |
| Image Only | Fallback: single raster reference | ❌ | ❌ | ❌ | ❌ |

## Confidence Scoring

Each element gets a confidence score (0-1):
- **Text**: Tesseract confidence × font estimation quality
- **Layout**: Alignment consistency × spacing regularity × containment clarity
- **Component**: Heuristic match score × context support
- **Style**: Color clustering purity × shadow detection clarity

Overall confidence = weighted average by element count.

## Error Handling & Cancellation

- Each worker stage checks AbortSignal
- Progress reported every 500ms
- Partial results preserved on cancellation
- Main thread can cancel at any time
- Memory: Workers terminated if >512MB

## Performance Optimization

1. **Tile large images**: Process 2048×2048 tiles with 128px overlap
2. **Parallel stages**: OCR and region detection run concurrently
3. **Incremental results**: Stream partial plans for progressive UI
4. **Asset deduplication**: Hash-based image asset deduplication
5. **Font caching**: Cache loaded fonts across reconstructions

## Integration with Existing Codebase

### New Files
- `plugin/workers/image-preprocess.worker.ts`
- `plugin/workers/ocr.worker.ts`
- `plugin/workers/region-detect.worker.ts`
- `plugin/workers/classify.worker.ts`
- `plugin/workers/layout-infer.worker.ts`
- `plugin/workers/style-extract.worker.ts`
- `plugin/workers/plan-assemble.worker.ts`
- `plugin/reconstruct.ts` (main thread reconstruction)
- `plugin/image-reconstruction.ts` (orchestrator)

### Modified Files
- `plugin/main.ts`: Add reconstruction message handlers
- `plugin/ui.html`: Add reconstruction modes, progress UI
- `shared/schema.ts`: Extend Capture type for image-derived data

### Shared Types
Extend `shared/schema.ts` with:
```typescript
// Add to CaptureMeta
imageSource?: {
  reconstructionMode: string;
  confidence: ReconstructionConfidence;
  warnings: string[];
  designSystemExtracted: boolean;
}
```

## Testing Strategy

### Unit Tests (Node.js)
- Preprocessing: decode, tile, pyramid
- OCR: known test images with ground truth
- Region detection: synthetic shapes
- Classification: labeled region fixtures
- Layout inference: known layout patterns
- Style extraction: color/shadow fixtures

### Integration Tests (Playwright + Figma)
- End-to-end: screenshot → Figma nodes
- Geometry validation
- Auto Layout behavior
- Text editing reflow
- Component editing

### Visual Regression
- Compare reconstructed frames to reference screenshots
- Pixel diff < 2% for visual fidelity mode
- Structural similarity for smart auto-layout mode

## Limitations & Future Work

### Current Limitations
- Single image only (no multi-viewport responsive inference)
- No table structure recognition
- Limited vector/icon recovery
- No animation/interaction inference
- Font identification is estimation only

### Future Enhancements
- Multi-image responsive inference
- Table/grid structure detection
- SVG icon vectorization
- Component variant detection
- Design token naming from context
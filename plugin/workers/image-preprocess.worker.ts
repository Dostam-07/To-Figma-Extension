// Image Preprocessing Worker
// Runs in a Web Worker to avoid blocking the main thread

import type {
  PreprocessTask,
  PreprocessResult,
  ImageTile,
  ImagePyramidLevel,
  ProgressMessage,
  ErrorMessage,
} from "../../shared/image-reconstruction";
  type: "error";
  error: string;
}

type WorkerMessage = PreprocessTask;
type WorkerResponse = PreprocessResult | ProgressMessage | ErrorMessage;

const TILE_SIZE = 2048;
const TILE_OVERLAP = 128;
const PYRAMID_SCALES = [1.0, 0.5, 0.25];

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const task = event.data;

  if (task.type !== "preprocess") {
    postError(task.id, "Unknown task type");
    return;
  }

  const { imageData, maxDimension } = task.payload;
  const { signal } = task.options;

  try {
    // Report progress
    postProgress(task.id, { stage: "decode", percent: 10 });

    // Check if image needs downscaling for processing
    let processWidth = imageData.width;
    let processHeight = imageData.height;
    let sourceBitmap = imageData;

    if (processWidth > maxDimension || processHeight > maxDimension) {
      const scale = Math.min(maxDimension / processWidth, maxDimension / processHeight);
      processWidth = Math.round(processWidth * scale);
      processHeight = Math.round(processHeight * scale);

      // Create downscaled bitmap for processing
      const canvas = new OffscreenCanvas(processWidth, processHeight);
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(imageData, 0, 0, processWidth, processHeight);
      sourceBitmap = await canvas.convertToImageBitmap();
    }

    postProgress(task.id, { stage: "grayscale", percent: 30 });

    // Generate grayscale data for CV operations
    const grayscaleCanvas = new OffscreenCanvas(processWidth, processHeight);
    const grayscaleCtx = grayscaleCanvas.getContext("2d", { willReadFrequently: true })!;
    grayscaleCtx.drawImage(sourceBitmap, 0, 0);
    const imageData_gray = grayscaleCtx.getImageData(0, 0, processWidth, processHeight);

    // Convert to single-channel grayscale (luminance)
    const grayscaleData = new Uint8Array(processWidth * processHeight);
    const data = imageData_gray.data;
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      // ITU-R BT.601 luminance
      grayscaleData[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }

    postProgress(task.id, { stage: "tiles", percent: 50 });

    // Generate tiles for large images
    const tiles: ImageTile[] = [];
    if (processWidth > TILE_SIZE || processHeight > TILE_SIZE) {
      for (let y = 0; y < processHeight; y += TILE_SIZE - TILE_OVERLAP) {
        for (let x = 0; x < processWidth; x += TILE_SIZE - TILE_OVERLAP) {
          if (signal.aborted) throw new Error("Cancelled");

          const tileWidth = Math.min(TILE_SIZE, processWidth - x);
          const tileHeight = Math.min(TILE_SIZE, processHeight - y);

          const tileCanvas = new OffscreenCanvas(tileWidth, tileHeight);
          const tileCtx = tileCanvas.getContext("2d")!;
          tileCtx.drawImage(
            sourceBitmap,
            x, y, tileWidth, tileHeight,
            0, 0, tileWidth, tileHeight
          );

          tiles.push({
            x,
            y,
            width: tileWidth,
            height: tileHeight,
            bitmap: await tileCanvas.convertToImageBitmap(),
          });
        }
      }
    } else {
      // Single tile for small images
      tiles.push({
        x: 0,
        y: 0,
        width: processWidth,
        height: processHeight,
        bitmap: sourceBitmap,
      });
    }

    postProgress(task.id, { stage: "pyramid", percent: 70 });

    // Generate image pyramid for multi-scale detection
    const pyramid: ImagePyramidLevel[] = [];
    for (const scale of PYRAMID_SCALES) {
      if (signal.aborted) throw new Error("Cancelled");

      const pyrWidth = Math.round(processWidth * scale);
      const pyrHeight = Math.round(processHeight * scale);

      if (pyrWidth < 32 || pyrHeight < 32) continue;

      const pyrCanvas = new OffscreenCanvas(pyrWidth, pyrHeight);
      const pyrCtx = pyrCanvas.getContext("2d")!;
      pyrCtx.drawImage(sourceBitmap, 0, 0, pyrWidth, pyrHeight);

      pyramid.push({
        scale,
        width: pyrWidth,
        height: pyrHeight,
        bitmap: await pyrCanvas.convertToImageBitmap(),
      });
    }

    postProgress(task.id, { stage: "complete", percent: 100 });

    // Send result (transfer bitmaps to avoid copying)
    const result: PreprocessResult = {
      id: task.id,
      type: "result",
      result: {
        width: processWidth,
        height: processHeight,
        tiles,
        pyramid,
        grayscaleData,
      },
    };

    // Transfer the bitmaps
    const transferables = [
      sourceBitmap,
      ...tiles.map(t => t.bitmap),
      ...pyramid.map(p => p.bitmap),
    ];

    self.postMessage(result, { transfer: transferables });

  } catch (error) {
    postError(task.id, error instanceof Error ? error.message : String(error));
  }
};

function postProgress(id: string, progress: { stage: string; percent: number }) {
  const msg: ProgressMessage = { id, type: "progress", progress };
  self.postMessage(msg);
}

function postError(id: string, error: string) {
  const msg: ErrorMessage = { id, type: "error", error };
  self.postMessage(msg);
}

export {}; // Make this a module
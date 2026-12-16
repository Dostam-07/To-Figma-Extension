// OCR Worker using Tesseract.js
// Runs in a Web Worker to avoid blocking the main thread

// Import Tesseract.js
import { createWorker, PSM, OEM } from "tesseract.js";

import type {
  OCRTask,
  OCRResult,
  TextLine,
  TextWord,
  FontEstimate,
  ProgressMessage,
  ErrorMessage,
} from "../../shared/image-reconstruction";
  isBold: boolean;
  isItalic: boolean;
}

interface ProgressMessage {
  id: string;
  type: "progress";
  progress: { stage: string; percent: number };
}

interface ErrorMessage {
  id: string;
  type: "error";
  error: string;
}

type WorkerMessage = OCRTask;
type WorkerResponse = OCRResult | ProgressMessage | ErrorMessage;

let tesseractWorker: Awaited<ReturnType<typeof createWorker>> | null = null;

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const task = event.data;

  if (task.type !== "ocr") {
    postError(task.id, "Unknown task type");
    return;
  }

  const { imageData, language = "eng", maxDimension = 4096 } = task.payload;
  const { signal } = task.options;

  try {
    postProgress(task.id, { stage: "init", percent: 5 });

    // Initialize Tesseract worker if not already done
    if (!tesseractWorker) {
      tesseractWorker = await createWorker(language, OEM.LSTM_ONLY);
      await tesseractWorker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO_OSD,
        preserve_interword_spaces: "1",
      });
    }

    postProgress(task.id, { stage: "prepare", percent: 15 });

    // Check if image needs downscaling for OCR
    let processWidth = imageData.width;
    let processHeight = imageData.height;
    let sourceBitmap = imageData;

    if (processWidth > maxDimension || processHeight > maxDimension) {
      const scale = Math.min(maxDimension / processWidth, maxDimension / processHeight);
      processWidth = Math.round(processWidth * scale);
      processHeight = Math.round(processHeight * scale);

      const canvas = new OffscreenCanvas(processWidth, processHeight);
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(imageData, 0, 0, processWidth, processHeight);
      sourceBitmap = await canvas.convertToImageBitmap();
    }

    // Convert ImageBitmap to blob for Tesseract
    const blob = await bitmapToBlob(sourceBitmap);

    postProgress(task.id, { stage: "recognize", percent: 30 });

    if (signal.aborted) throw new Error("Cancelled");

    // Run OCR
    const { data } = await tesseractWorker.recognize(blob);

    postProgress(task.id, { stage: "parse", percent: 70 });

    if (signal.aborted) throw new Error("Cancelled");

    // Parse results into our format
    const lines: TextLine[] = [];
    const words: TextWord[] = [];

    if (data.lines) {
      for (let lineIdx = 0; lineIdx < data.lines.length; lineIdx++) {
        const line = data.lines[lineIdx];
        if (!line.text.trim()) continue;

        const bbox = {
          x: line.bbox.x0,
          y: line.bbox.y0,
          width: line.bbox.x1 - line.bbox.x0,
          height: line.bbox.y1 - line.bbox.y0,
        };

        // Estimate font properties from line
        const fontEstimate = estimateFontFromLine(line, processWidth, processHeight);

        lines.push({
          text: line.text,
          bbox,
          confidence: line.confidence / 100,
          fontEstimate,
        });

        // Extract words
        if (line.words) {
          for (const word of line.words) {
            if (!word.text.trim()) continue;
            words.push({
              text: word.text,
              bbox: {
                x: word.bbox.x0,
                y: word.bbox.y0,
                width: word.bbox.x1 - word.bbox.x0,
                height: word.bbox.y1 - word.bbox.y0,
              },
              confidence: word.confidence / 100,
              lineIndex,
            });
          }
        }
      }
    }

    // Calculate overall confidence
    const avgConfidence = lines.length > 0
      ? lines.reduce((sum, l) => sum + l.confidence, 0) / lines.length
      : 0;

    postProgress(task.id, { stage: "complete", percent: 100 });

    const result: OCRResult = {
      id: task.id,
      type: "result",
      result: {
        lines,
        words,
        confidence: avgConfidence,
      },
    };

    self.postMessage(result);

  } catch (error) {
    postError(task.id, error instanceof Error ? error.message : String(error));
  }
};

function estimateFontFromLine(
  line: any,
  imageWidth: number,
  imageHeight: number
): FontEstimate {
  // Heuristic font estimation from OCR line data
  const bbox = line.bbox;
  const height = bbox.y1 - bbox.y0;
  const width = bbox.x1 - bbox.x0;

  // Estimate font size from line height (approximate)
  const fontSize = Math.max(8, Math.round(height * 0.75));

  // Estimate weight from confidence and thickness
  const isBold = line.confidence > 85 && height > 20;

  // Estimate monospace from character width consistency
  const charWidths = line.words?.flatMap((w: any) =>
    w.symbols?.map((s: any) => s.bbox.x1 - s.bbox.x0) || []
  ) || [];
  const avgCharWidth = charWidths.length > 0
    ? charWidths.reduce((a: number, b: number) => a + b, 0) / charWidths.length
    : width / Math.max(1, line.text.length);
  const charWidthVariance = charWidths.length > 1
    ? charWidths.reduce((sum: number, w: number) => sum + Math.pow(w - avgCharWidth, 2), 0) / charWidths.length
    : 0;
  const isMonospace = charWidthVariance < 4; // Low variance = monospace

  // Line height estimate
  const lineHeight = Math.round(height * 1.2);

  // Letter spacing estimate
  const letterSpacing = Math.round((width - line.text.length * avgCharWidth) / Math.max(1, line.text.length - 1));

  // Font family heuristic
  let fontFamily = "Inter";
  if (isMonospace) fontFamily = "Roboto Mono";
  else if (line.confidence > 90 && height > 24) fontFamily = "Inter"; // Large text likely heading

  return {
    fontFamily,
    fontSize,
    fontWeight: isBold ? 600 : 400,
    lineHeight,
    letterSpacing: Math.max(0, letterSpacing),
    isMonospace,
    isBold,
    isItalic: false, // Tesseract doesn't reliably detect italic
  };
}

async function bitmapToBlob(bitmap: ImageBitmap): Promise<Blob> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

function postProgress(id: string, progress: { stage: string; percent: number }) {
  const msg: ProgressMessage = { id, type: "progress", progress };
  self.postMessage(msg);
}

function postError(id: string, error: string) {
  const msg: ErrorMessage = { id, type: "error", error };
  self.postMessage(msg);
}

// Cleanup on worker termination
self.addEventListener("unload", async () => {
  if (tesseractWorker) {
    await tesseractWorker.terminate();
    tesseractWorker = null;
  }
});

export {}; // Make this a module
export type ViewportKind = "desktop" | "tablet" | "mobile";

export type ViewportPreset = {
  id: string;
  label: string;
  width: number;
  height: number;
};

export const VIEWPORT_PRESETS: readonly ViewportPreset[] = [
  { id: "large-desktop", label: "Large desktop", width: 2560, height: 1440 },
  { id: "desktop", label: "Desktop / Web", width: 1920, height: 1080 },
  { id: "laptop", label: "Laptop", width: 1280, height: 800 },
  {
    id: "tablet-landscape",
    label: "Tablet landscape",
    width: 1024,
    height: 768,
  },
  { id: "tablet-portrait", label: "Tablet portrait", width: 768, height: 1024 },
  { id: "mobile", label: "Mobile", width: 390, height: 844 },
  { id: "small-mobile", label: "Small mobile", width: 320, height: 568 },
];

export const VIEWPORT_KIND: Readonly<Record<string, ViewportKind>> = {
  "large-desktop": "desktop",
  desktop: "desktop",
  laptop: "desktop",
  "tablet-landscape": "tablet",
  "tablet-portrait": "tablet",
  mobile: "mobile",
  "small-mobile": "mobile",
  current: "desktop",
  custom: "desktop",
};

/**
 * Selected on first use. The quick default stays "whatever the browser already is",
 * so the one-click copy path is unchanged until the user picks real viewports.
 */
export const DEFAULT_CAPTURE_VIEWPORTS: readonly string[] = ["current"];

export function customViewport(
  width: number,
  height: number,
  label?: string,
): ViewportPreset {
  const w = Math.max(240, Math.min(3840, Math.round(width)));
  const h = Math.max(240, Math.min(3840, Math.round(height)));
  return {
    id: `custom-${w}x${h}`,
    label: label?.trim() || `Custom ${w}×${h}`,
    width: w,
    height: h,
  };
}

/** A width/height pair is a capture request; zero means "whatever the browser currently is". */
export type ViewportRequest = {
  id: string;
  label: string;
  width: number;
  height: number;
};

export function viewportRequest(
  id: string,
  label: string,
  width: number,
  height: number,
): ViewportRequest {
  const clamp = (v: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 240 && n <= 3840 ? n : fallback;
  };
  if (width === 0 && height === 0) {
    return { id, label, width: 0, height: 0 };
  }
  return {
    id,
    label,
    width: clamp(width, 1920),
    height: clamp(height, 1080),
  };
}

export function viewportKind(id: string): ViewportKind {
  return VIEWPORT_KIND[id] ?? "desktop";
}

/** "Desktop / Web · 1920 × 1080", or "Current viewport · 1280 × 800" when the request has no fixed size. */
export function viewportSummary(request: {
  label: string;
  width: number;
  height: number;
}): string {
  return request.width && request.height
    ? `${request.label} · ${request.width} × ${request.height}`
    : `${request.label} · current size`;
}

/** Extract pixel width breakpoints from CSS @media condition strings. */
export function parseMediaBreakpoints(conditions: Iterable<string>): number[] {
  const points = new Set<number>();
  const pattern =
    /\((?:(?:min|max)-)?width\s*:\s*([\d.]+)px\)|\bwidth\s*[<>]=?\s*([\d.]+)px|([\d.]+)px\s*[<>]=?\s*width\b/gi;
  for (const text of conditions) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      const value = Number(match[1] ?? match[2] ?? match[3]);
      if (Number.isFinite(value) && value >= 200 && value <= 3840)
        points.add(Math.round(value));
    }
  }
  return [...points].sort((a, b) => a - b);
}

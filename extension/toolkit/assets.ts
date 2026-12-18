export interface PageAsset {
  id: string;
  kind: "img" | "svg" | "background" | "poster" | "canvas";
  name: string;
  format: string;
  width: number;
  height: number;
  previewUrl: string;
  svgMarkup?: string;
  downloadName: string;
  byteEstimate?: number;
}

function cleanFileName(raw: string, fallback: string): string {
  const leaf = raw.split("?")[0].split("#")[0].split("/").filter(Boolean).pop() || fallback;
  return leaf.replace(/[^\w.-]+/g, "_").slice(0, 64) || fallback;
}

function ensureSvgNamespace(markup: string): string {
  return /<svg\b[^>]*\bxmlns\s*=/i.test(markup)
    ? markup
    : markup.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}

function guessFormatFromUrl(url: string): string {
  if (url.startsWith("data:image/svg")) return "SVG";
  if (url.startsWith("data:image/png")) return "PNG";
  if (url.startsWith("data:image/jpeg")) return "JPG";
  if (url.startsWith("data:image/webp")) return "WEBP";
  const ext = url.split("?")[0].split("#")[0].split(".").pop()?.toUpperCase();
  if (ext && ["PNG", "JPG", "JPEG", "WEBP", "SVG", "AVIF", "GIF"].includes(ext)) return ext;
  return "IMG";
}

export function discoverPageAssets(limit = 80): PageAsset[] {
  const seen = new Set<string>();
  const assets: PageAsset[] = [];

  const pushUnique = (dedupeKey: string, asset: PageAsset) => {
    if (seen.has(dedupeKey) || assets.length >= limit) return;
    seen.add(dedupeKey);
    assets.push(asset);
  };

  for (const img of Array.from(document.querySelectorAll("img"))) {
    if (img.closest("[data-to-figma-overlay]")) continue;
    const src = img.currentSrc || img.src;
    if (!src) continue;
    const rect = img.getBoundingClientRect();
    const w = img.naturalWidth || Math.round(rect.width);
    const h = img.naturalHeight || Math.round(rect.height);
    if (w <= 0 || h <= 0) continue;
    const fmt = guessFormatFromUrl(src);
    const baseName = cleanFileName(img.alt || src, `image-${assets.length + 1}`);
    const downloadName = baseName.includes(".") ? baseName : `${baseName}.${fmt.toLowerCase()}`;
    pushUnique(`img:${src}`, {
      id: `asset-${assets.length + 1}`,
      kind: "img",
      name: img.alt || cleanFileName(src, "Image"),
      format: fmt,
      width: w,
      height: h,
      previewUrl: src,
      downloadName,
      byteEstimate: src.startsWith("data:") ? Math.round((src.length * 3) / 4) : undefined,
    });
  }

  for (const svg of Array.from(document.querySelectorAll("svg"))) {
    if (svg.closest("[data-to-figma-overlay]")) continue;
    const rect = svg.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    const markup = svg.outerHTML;
    if (!markup || markup.length > 260000) continue;
    const key = `svg:${markup.replace(/\s+/g, " ").trim()}`;
    const label = svg.getAttribute("aria-label") || svg.id || `vector-${assets.length + 1}`;
    const blobUrl = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(ensureSvgNamespace(markup))));
    pushUnique(key, {
      id: `asset-${assets.length + 1}`,
      kind: "svg",
      name: label,
      format: "SVG",
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      previewUrl: blobUrl,
      svgMarkup: markup,
      downloadName: `${cleanFileName(label, "vector")}.svg`,
      byteEstimate: markup.length,
    });
  }

  for (const video of Array.from(document.querySelectorAll("video[poster]"))) {
    if (video.closest("[data-to-figma-overlay]")) continue;
    const poster = (video as HTMLVideoElement).poster;
    if (!poster) continue;
    const rect = video.getBoundingClientRect();
    pushUnique(`poster:${poster}`, {
      id: `asset-${assets.length + 1}`,
      kind: "poster",
      name: cleanFileName(poster, "Video poster"),
      format: guessFormatFromUrl(poster),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      previewUrl: poster,
      downloadName: cleanFileName(poster, "poster.png"),
    });
  }

  let scannedBg = 0;
  for (const el of Array.from(document.querySelectorAll("*"))) {
    if (assets.length >= limit || scannedBg++ > 500) break;
    if (el.closest("[data-to-figma-overlay]")) continue;
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg || bg === "none") continue;
    const matches = bg.matchAll(/url\((["']?)(.*?)\1\)/g);
    for (const m of matches) {
      const url = m[2];
      if (!url || url.startsWith("#")) continue;
      const rect = el.getBoundingClientRect();
      pushUnique(`bg:${url}`, {
        id: `asset-${assets.length + 1}`,
        kind: "background",
        name: cleanFileName(url, "Background asset"),
        format: guessFormatFromUrl(url),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        previewUrl: url,
        downloadName: cleanFileName(url, "background.png"),
      });
    }
  }

  for (const canvas of Array.from(document.querySelectorAll("canvas"))) {
    if (assets.length >= limit) break;
    if (canvas.closest("[data-to-figma-overlay]")) continue;
    if (canvas.width < 16 || canvas.height < 16) continue;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      pushUnique(`canvas:${canvas.width}x${canvas.height}:${dataUrl.slice(0, 64)}`, {
        id: `asset-${assets.length + 1}`,
        kind: "canvas",
        name: canvas.getAttribute("aria-label") || canvas.id || "Canvas graphic",
        format: "PNG",
        width: canvas.width,
        height: canvas.height,
        previewUrl: dataUrl,
        downloadName: `${cleanFileName(canvas.id || "canvas", "canvas")}.png`,
        byteEstimate: Math.round((dataUrl.length * 3) / 4),
      });
    } catch {
      // Cross-origin tainted canvas skipped cleanly without breaking scan
    }
  }

  return assets;
}

export function triggerAssetDownload(asset: PageAsset): void {
  const link = document.createElement("a");
  link.download = asset.downloadName;
  if (asset.svgMarkup) {
    const blob = new Blob([ensureSvgNamespace(asset.svgMarkup)], { type: "image/svg+xml;charset=utf-8" });
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    return;
  }
  link.href = asset.previewUrl;
  link.rel = "noopener";
  link.click();
}

export type SvgCheckResult =
  | { ok: true; svg: string }
  | { ok: false; reason: string };

const MAX_SVG_BYTES = 100_000;
const MAX_SVG_ELEMENTS = 250;

/** Validate and sanitize SVG markup at both capture and import boundaries. */
export function sanitizeSvgText(raw: string): SvgCheckResult {
  if (typeof raw !== "string" || !raw.trim()) {
    return { ok: false, reason: "Empty SVG markup" };
  }
  if (raw.length > MAX_SVG_BYTES) {
    return { ok: false, reason: "Complex SVG (> 100 KB) omitted; kept placeholder frame" };
  }
  if (/<foreignObject\b/i.test(raw)) {
    return { ok: false, reason: "SVG foreignObject omitted; kept placeholder frame" };
  }
  if (/javascript\s*:/i.test(raw)) {
    return { ok: false, reason: "SVG javascript: URI omitted; kept placeholder frame" };
  }
  const hrefMatch = raw.match(/\b(?:xlink:)?href\s*=\s*(['"])(.*?)\1/gi);
  if (hrefMatch) {
    for (const item of hrefMatch) {
      const valueMatch = /=\s*(['"])(.*?)\1/.exec(item);
      const val = (valueMatch?.[2] ?? "").trim();
      if (
        val &&
        !val.startsWith("#") &&
        !/^data:image\/(?:png|jpeg|webp|gif|svg\+xml)/i.test(val)
      ) {
        return {
          ok: false,
          reason: "SVG external reference omitted; kept placeholder frame",
        };
      }
    }
  }
  let cleaned = raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  const tagCount = (cleaned.match(/<[a-zA-Z][\w:-]*/g) ?? []).length;
  if (tagCount > MAX_SVG_ELEMENTS) {
    return {
      ok: false,
      reason: `Complex SVG (> ${MAX_SVG_ELEMENTS} primitives) omitted; kept placeholder frame`,
    };
  }
  if (!/<svg\b/i.test(cleaned)) {
    return { ok: false, reason: "Invalid SVG root element" };
  }
  return { ok: true, svg: cleaned };
}

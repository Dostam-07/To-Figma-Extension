/**
 * Font-face naming helpers shared by Quick Copy (Kiwi) and the plugin renderer.
 * Figma family style names differ between typefaces ("Semi Bold" for Inter,
 * "SemiBold" for Source Sans 3). Keep an ordered candidate list per weight so
 * the plugin can try each available face and Quick Copy can choose the most
 * likely name for the requested family.
 */

export type FontWeight = number;

interface StyleBucket {
  max: number;
  spaced: string;
  compact: string;
  extra: string[];
}

const BUCKETS: StyleBucket[] = [
  { max: 149, spaced: "Thin", compact: "Thin", extra: ["Hairline", "Ultra Light"] },
  { max: 249, spaced: "Extra Light", compact: "ExtraLight", extra: ["ExtraLight", "Ultra Light"] },
  { max: 349, spaced: "Light", compact: "Light", extra: ["Book"] },
  { max: 449, spaced: "Regular", compact: "Regular", extra: ["Normal", "Book"] },
  { max: 549, spaced: "Medium", compact: "Medium", extra: ["Medium"] },
  { max: 649, spaced: "Semi Bold", compact: "SemiBold", extra: ["Semibold", "Semi-Bold", "Demi Bold", "DemiBold"] },
  { max: 749, spaced: "Bold", compact: "Bold", extra: ["Bold"] },
  { max: 849, spaced: "Extra Bold", compact: "ExtraBold", extra: ["ExtraBold", "Extrabold", "Ultra Bold"] },
  { max: Infinity, spaced: "Black", compact: "Black", extra: ["Heavy", "Extra Black"] },
];

function bucket(weight: number): StyleBucket {
  const w = Number.isFinite(weight) ? Math.round(weight) : 400;
  return BUCKETS.find((b) => w <= b.max) ?? BUCKETS[4]!;
}

/** Families whose Figma faces use compact weight names such as "SemiBold". */
function prefersCompactStyleNames(family: string): boolean {
  const clean = family.toLowerCase().replace(/^['"]|['"]$/g, "").trim();
  return /^(source sans|source serif|source code|comfortaa|fira|nunito|quicksand|raleway|karla|mulish|manrope|dm sans|work sans|plus jakarta|ibm plex|barlow|rubik|outfit)/.test(
    clean,
  );
}

function withItalic(name: string, italic: boolean): string {
  if (!italic) return name;
  return name === "Regular" ? "Italic" : `${name} Italic`;
}

/** Ordered candidates for a weight/family, preferred first, deduplicated. */
export function fontStyleCandidates(
  weight: number,
  italic = false,
  family = "",
): string[] {
  const b = bucket(weight);
  const base = prefersCompactStyleNames(family)
    ? [b.compact, b.spaced, ...b.extra]
    : [b.spaced, b.compact, ...b.extra];
  const out: string[] = [];
  for (const name of base) {
    const styled = withItalic(name, italic);
    if (!out.includes(styled)) out.push(styled);
  }
  return out;
}

/** The most likely Figma style name for a CSS weight/family in Quick Copy. */
export function preferredFontStyle(
  weight: number,
  italic = false,
  family = "",
): string {
  return fontStyleCandidates(weight, italic, family)[0]!;
}

export interface ExtractedColor {
  hex: string;
  rgb: string;
  hsl: string;
  count: number;
  source: "css-var" | "inferred";
  tokenName?: string;
  usage: "fill" | "text" | "border";
}

export interface TypographySample {
  family: string;
  size: string;
  weight: string;
  lineHeight: string;
  count: number;
}

export interface ColorTokenInventory {
  cssVariables: Array<{ name: string; value: string; resolvedHex?: string }>;
  palette: ExtractedColor[];
  gradients: string[];
  typography: TypographySample[];
  contrastSample?: {
    fgHex: string;
    bgHex: string;
    ratio: number;
    level: "AAA" | "AA" | "AA Large" | "Fail";
  };
}

function parseRgb(raw: string): [number, number, number, number] | null {
  const m = raw.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?/i);
  if (!m) return null;
  const r = Math.max(0, Math.min(255, Math.round(Number(m[1]))));
  const g = Math.max(0, Math.min(255, Math.round(Number(m[2]))));
  const b = Math.max(0, Math.min(255, Math.round(Number(m[3]))));
  const a = m[4] !== undefined ? Number(m[4]) : 1;
  if (!Number.isFinite(a) || a <= 0.01) return null;
  return [r, g, b, Math.max(0, Math.min(1, a))];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function rgbToHsl(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  const d = max - min;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      case bn: h = (rn - gn) / d + 4; break;
    }
    h /= 6;
  }
  return `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

function relLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

export function wcagContrast(fg: [number, number, number], bg: [number, number, number]): number {
  const l1 = relLuminance(fg[0], fg[1], fg[2]);
  const l2 = relLuminance(bg[0], bg[1], bg[2]);
  return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
}

function resolveColorViaCanvas(value: string): string | undefined {
  if (!value || typeof document === "undefined") return undefined;
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#000001";
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  if (a === 0) return undefined;
  return rgbToHex(r, g, b);
}

function findEffectiveBg(el: Element | null): [number, number, number] {
  let cur: Element | null = el;
  while (cur) {
    const p = parseRgb(getComputedStyle(cur).backgroundColor);
    if (p && p[3] >= 0.85) return [p[0], p[1], p[2]];
    cur = cur.parentElement;
  }
  return [255, 255, 255];
}

export function extractColorTokens(selected: Element | null): ColorTokenInventory {
  const cssVariables: Array<{ name: string; value: string; resolvedHex?: string }> = [];
  const varHexMap = new Map<string, string>();
  const seenVars = new Set<string>();

  const rootStyle = getComputedStyle(document.documentElement);
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (!(rule instanceof CSSStyleRule)) continue;
        if (!/:root|html|body/i.test(rule.selectorText)) continue;
        for (let i = 0; i < rule.style.length; i++) {
          const prop = rule.style.item(i);
          if (!prop.startsWith("--") || seenVars.has(prop)) continue;
          seenVars.add(prop);
          const resolved = rootStyle.getPropertyValue(prop).trim() || rule.style.getPropertyValue(prop).trim();
          if (!resolved) continue;
          const isColorish = /^(#|rgb|hsl|oklch|oklab|color\()/i.test(resolved);
          const resolvedHex = isColorish ? resolveColorViaCanvas(resolved) : undefined;
          cssVariables.push({ name: prop, value: resolved, resolvedHex });
          if (resolvedHex && !varHexMap.has(resolvedHex)) varHexMap.set(resolvedHex, prop);
          if (cssVariables.length >= 60) break;
        }
      }
    } catch {
      // Cross-origin stylesheet skipped safely
    }
  }

  const root = selected ?? document.body;
  const elements = root
    ? [
        root,
        ...Array.from(root.querySelectorAll("*"))
          .filter((n) => !n.closest("[data-to-figma-overlay]"))
          .slice(0, 350),
      ]
    : [];

  const colorMap = new Map<string, ExtractedColor>();
  const gradients = new Set<string>();
  const typeMap = new Map<string, TypographySample>();

  const recordColor = (raw: string, usage: ExtractedColor["usage"]) => {
    const parsed = parseRgb(raw);
    if (!parsed) return;
    const [r, g, b] = parsed;
    const hex = rgbToHex(r, g, b);
    const key = `${hex}:${usage}`;
    const existing = colorMap.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    const tokenName = varHexMap.get(hex);
    colorMap.set(key, {
      hex,
      rgb: `rgb(${r}, ${g}, ${b})`,
      hsl: rgbToHsl(r, g, b),
      count: 1,
      source: tokenName ? "css-var" : "inferred",
      tokenName,
      usage,
    });
  };

  for (const el of elements) {
    const cs = getComputedStyle(el);
    recordColor(cs.backgroundColor, "fill");
    recordColor(cs.color, "text");
    if (parseFloat(cs.borderTopWidth) > 0) recordColor(cs.borderTopColor, "border");
    if (/gradient\(/i.test(cs.backgroundImage) && gradients.size < 16) {
      gradients.add(cs.backgroundImage);
    }
    const family = cs.fontFamily.split(",")[0]?.replace(/['"]/g, "").trim() || "sans-serif";
    const tKey = `${family}|${cs.fontSize}|${cs.fontWeight}|${cs.lineHeight}`;
    const prevType = typeMap.get(tKey);
    if (prevType) prevType.count += 1;
    else if (typeMap.size < 20) {
      typeMap.set(tKey, {
        family,
        size: cs.fontSize,
        weight: cs.fontWeight,
        lineHeight: cs.lineHeight,
        count: 1,
      });
    }
  }

  let contrastSample: ColorTokenInventory["contrastSample"];
  if (selected) {
    const cs = getComputedStyle(selected);
    const fg = parseRgb(cs.color);
    if (fg) {
      const bg = findEffectiveBg(selected);
      const ratio = wcagContrast([fg[0], fg[1], fg[2]], bg);
      const level =
        ratio >= 7 ? "AAA"
          : ratio >= 4.5 ? "AA"
            : ratio >= 3 ? "AA Large"
              : "Fail";
      contrastSample = {
        fgHex: rgbToHex(fg[0], fg[1], fg[2]),
        bgHex: rgbToHex(bg[0], bg[1], bg[2]),
        ratio,
        level,
      };
    }
  }

  return {
    cssVariables,
    palette: Array.from(colorMap.values()).sort((a, b) => b.count - a.count).slice(0, 36),
    gradients: Array.from(gradients),
    typography: Array.from(typeMap.values()).sort((a, b) => b.count - a.count).slice(0, 14),
    contrastSample,
  };
}

export function formatTokensExport(
  inv: ColorTokenInventory,
  format: "css" | "json" | "tailwind",
): string {
  if (format === "css") {
    const lines = [":root {"];
    for (const v of inv.cssVariables.slice(0, 40)) {
      lines.push(`  ${v.name}: ${v.value}; /* source-defined */`);
    }
    inv.palette
      .filter((p) => p.source === "inferred")
      .slice(0, 16)
      .forEach((p, idx) => {
        lines.push(`  --inferred-${p.usage}-${idx + 1}: ${p.hex}; /* inferred */`);
      });
    lines.push("}");
    return lines.join("\n");
  }
  if (format === "tailwind") {
    const colors: Record<string, string> = {};
    for (const v of inv.cssVariables.filter((x) => x.resolvedHex).slice(0, 30)) {
      colors[v.name.replace(/^--/, "")] = v.resolvedHex!;
    }
    inv.palette
      .filter((p) => p.source === "inferred")
      .slice(0, 12)
      .forEach((p, idx) => {
        colors[`inferred-${p.usage}-${idx + 1}`] = p.hex;
      });
    return JSON.stringify({ theme: { extend: { colors } } }, null, 2);
  }
  return JSON.stringify(
    {
      sourceDefinedVariables: inv.cssVariables,
      inferredPalette: inv.palette,
      gradients: inv.gradients,
      typography: inv.typography,
    },
    null,
    2,
  );
}

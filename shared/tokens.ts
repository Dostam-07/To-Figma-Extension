/**
 * Shared visual design tokens and outline icons for To Figma UI surfaces.
 * Uses #171717 graphite, #FAFAFA off-white, and #ED795F coral accent with
 * dark, light, and system themes. Zero emoji and zero decorative gradients.
 */

export const DESIGN_TOKENS = {
  colors: {
    graphite: "#171717",
    graphiteElevated: "#222222",
    graphiteSubtle: "#2A2A2A",
    offWhite: "#FAFAFA",
    surfaceLight: "#FFFFFF",
    surfaceLightSubtle: "#F4F4F5",
    coral: "#ED795F",
    coralHover: "#F18A73",
    coralInkOnLight: "#C24A30",
    coralSoftDark: "rgba(237, 121, 95, 0.16)",
    coralSoftLight: "rgba(237, 121, 95, 0.12)",
    inkDark: "#FAFAFA",
    mutedDark: "#A3A3A3",
    borderDark: "#2E2E2E",
    borderDarkStrong: "#3F3F46",
    inkLight: "#171717",
    mutedLight: "#525252",
    borderLight: "#E5E5E5",
    borderLightStrong: "#D4D4D4",
    successDark: "#4ADE80",
    successLight: "#15803D",
    warnDark: "#FBBF24",
    warnLight: "#B45309",
    dangerDark: "#F87171",
    dangerLight: "#B91C1C",
  },
  font: {
    sans: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  radius: {
    sm: "6px",
    md: "8px",
    lg: "10px",
    xl: "12px",
    pill: "9999px",
  },
  shadow: {
    dock: "0 14px 36px rgba(0, 0, 0, 0.34), 0 1px 0 rgba(255, 255, 255, 0.06) inset",
    popover: "0 18px 48px rgba(0, 0, 0, 0.42)",
    lightCard: "0 12px 32px rgba(23, 23, 23, 0.12)",
  },
  motion: {
    fast: "120ms cubic-bezier(0.2, 0.8, 0.2, 1)",
    normal: "180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
  },
} as const;

export const TO_FIGMA_MARK_SVG =
  `<svg viewBox="0 0 1024 1024" width="18" height="18" aria-hidden="true">` +
  `<rect width="1024" height="1024" rx="220" fill="#171717"/>` +
  `<g fill="none" stroke-width="58" stroke-linecap="round" stroke-linejoin="round">` +
  `<rect x="174" y="238" width="234" height="176" rx="34" stroke="#FAFAFA"/>` +
  `<rect x="174" y="424" width="234" height="176" rx="34" stroke="#FAFAFA"/>` +
  `<rect x="174" y="610" width="234" height="176" rx="34" stroke="#FAFAFA"/>` +
  `<path d="M510 512H622" stroke="#ED795F"/>` +
  `<path d="M582 470L628 512L582 554" stroke="#ED795F"/>` +
  `<path d="M746 238H684C648 238 620 266 620 302V350C620 386 648 414 684 414H746V238Z" stroke="#ED795F"/>` +
  `<rect x="746" y="238" width="124" height="176" rx="62" stroke="#ED795F"/>` +
  `<path d="M746 424H684C648 424 620 452 620 488V536C620 572 648 600 684 600H746V424Z" stroke="#ED795F"/>` +
  `<circle cx="808" cy="512" r="64" stroke="#ED795F"/>` +
  `<path d="M746 610H684C648 610 620 638 620 674V722C620 758 648 786 684 786C718 786 746 758 746 722V610Z" stroke="#ED795F"/>` +
  `</g></svg>`;

export function iconSvg(
  name:
    | "cursor"
    | "inspect"
    | "measure"
    | "palette"
    | "responsive"
    | "assets"
    | "copy"
    | "bundle"
    | "more"
    | "close"
    | "grid"
    | "motion"
    | "code"
    | "sun"
    | "moon"
    | "bridge"
    | "up"
    | "down"
    | "download",
  size = 15,
): string {
  const paths: Record<typeof name, string> = {
    cursor: '<path d="M5 3l12 7-5 2-2 5-5-14z"/>',
    inspect: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M3 9h18"/>',
    measure: '<path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v3"/>',
    palette: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="14" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.2" fill="currentColor" stroke="none"/>',
    responsive: '<rect x="2" y="4" width="14" height="11" rx="2"/><rect x="14" y="9" width="8" height="11" rx="1.5"/><path d="M6 19h5"/>',
    assets: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-4 4-3-3-6 6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    bundle: '<path d="M21 8l-9-4-9 4v8l9 4 9-4V8z"/><path d="M3 8l9 4 9-4M12 12v8"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    grid: '<path d="M4 4h16v16H4zM9 4v16M15 4v16M4 9h16M4 15h16"/>',
    motion: '<path d="M4 17l5-10 4 6 3-4 4 8"/>',
    code: '<path d="M8 9l-4 3 4 3M16 9l4 3-4 3M13 7l-2 10"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
    bridge: '<path d="M4 17v-5a8 8 0 0 1 16 0v5M2 17h20M8 12v5M16 12v5"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 19h16"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

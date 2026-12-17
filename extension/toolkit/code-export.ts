import { rgbStringToHex } from "./inspector";

export type CodeExportFormat = "html-css" | "tailwind" | "react" | "vue";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function classForLayout(cs: CSSStyleDeclaration): string[] {
  const tw: string[] = [];
  if (cs.display === "flex") {
    tw.push("flex", cs.flexDirection === "column" ? "flex-col" : "flex-row");
  } else if (cs.display === "grid") {
    tw.push("grid");
  }
  const gap = Math.round(parseFloat(cs.gap) || 0);
  if (gap > 0) tw.push(`gap-[${gap}px]`);
  const pt = Math.round(parseFloat(cs.paddingTop) || 0);
  const pr = Math.round(parseFloat(cs.paddingRight) || 0);
  const pb = Math.round(parseFloat(cs.paddingBottom) || 0);
  const pl = Math.round(parseFloat(cs.paddingLeft) || 0);
  if (pt === pr && pr === pb && pb === pl && pt > 0) tw.push(`p-[${pt}px]`);
  else {
    if (pt > 0) tw.push(`pt-[${pt}px]`);
    if (pr > 0) tw.push(`pr-[${pr}px]`);
    if (pb > 0) tw.push(`pb-[${pb}px]`);
    if (pl > 0) tw.push(`pl-[${pl}px]`);
  }
  const radius = Math.round(parseFloat(cs.borderRadius) || 0);
  if (radius > 0) tw.push(`rounded-[${radius}px]`);
  if (!/rgba?\(0,\s*0,\s*0,\s*0\)/.test(cs.backgroundColor)) {
    tw.push(`bg-[${rgbStringToHex(cs.backgroundColor).split(" ")[0]}]`);
  }
  return tw;
}

function renderTreeHtml(el: Element, depth: number, maxNodes: { n: number }, tailwind: boolean): string {
  if (maxNodes.n <= 0 || el.closest("[data-to-figma-overlay]")) return "";
  maxNodes.n -= 1;
  const tag = el.tagName.toLowerCase();
  const indent = "  ".repeat(depth);
  const cs = getComputedStyle(el);

  if (el.children.length === 0) {
    const text = (el.textContent || "").trim();
    const attr = tailwind ? `class="${classForLayout(cs).join(" ")}"` : "";
    return `${indent}<${tag}${attr ? " " + attr : ""}>${escapeHtml(text)}</${tag}>`;
  }

  const classes = tailwind ? classForLayout(cs) : [];
  const classAttr = classes.length > 0 ? ` class="${classes.join(" ")}"` : "";
  const children = Array.from(el.children)
    .map((c) => renderTreeHtml(c, depth + 1, maxNodes, tailwind))
    .filter(Boolean)
    .join("\n");
  return `${indent}<${tag}${classAttr}>\n${children}\n${indent}</${tag}>`;
}

/**
 * Generates reconstructed UI code from rendered DOM geometry and computed
 * CSS of the selected element. Explicitly marked as reconstructed output.
 */
export function generateCodeSnippet(el: Element, format: CodeExportFormat): string {
  const cs = getComputedStyle(el);
  const tag = el.tagName.toLowerCase();
  const rect = el.getBoundingClientRect();

  if (format === "tailwind") {
    const markup = renderTreeHtml(el, 0, { n: 40 }, true);
    return `<!-- Reconstructed from rendered DOM and computed styles -->\n${markup}`;
  }

  if (format === "react") {
    const markup = renderTreeHtml(el, 2, { n: 40 }, true).replace(/ class="/g, ' className="');
    return `// Reconstructed from rendered DOM and computed styles\nexport function ReconstructedComponent() {\n  return (\n${markup}\n  );\n}`;
  }

  if (format === "vue") {
    const markup = renderTreeHtml(el, 1, { n: 40 }, true);
    return `<!-- Reconstructed from rendered DOM and computed styles -->\n<template>\n${markup}\n</template>`;
  }

  const styles = [
    `width: ${Math.round(rect.width)}px;`,
    `min-height: ${Math.round(rect.height)}px;`,
    `display: ${cs.display};`,
    cs.display === "flex" ? `flex-direction: ${cs.flexDirection};` : "",
    parseFloat(cs.gap) > 0 ? `gap: ${cs.gap};` : "",
    `padding: ${cs.padding};`,
    `border-radius: ${cs.borderRadius};`,
    `background: ${cs.backgroundColor};`,
    `color: ${cs.color};`,
    `font-family: ${cs.fontFamily};`,
    `font-size: ${cs.fontSize};`,
  ]
    .filter(Boolean)
    .map((line) => `  ${line}`)
    .join("\n");

  const html = renderTreeHtml(el, 0, { n: 40 }, false);
  return `<!-- Reconstructed from rendered DOM and computed styles -->\n<style>\n.to-figma-root {\n${styles}\n}\n</style>\n${html.replace(`<${tag}`, `<${tag} class="to-figma-root"`)}`;
}

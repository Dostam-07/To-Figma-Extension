import { rgbStringToHex } from "./inspector";

export type CodeExportFormat = "html-css" | "tailwind" | "react" | "react-tailwind" | "vue" | "json" | "svg";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeJsxText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/{/g, "&#123;")
    .replace(/}/g, "&#125;");
}

function extractAuthoredStyles(cs: CSSStyleDeclaration, element: Element): string[] {
  const declarations: string[] = [];
  const skipProps = new Set(["width", "height", "min-width", "max-width", "min-height", "max-height"]);
  for (let i = 0; i < cs.length; i++) {
    const prop = cs[i];
    if (skipProps.has(prop)) continue;
    const value = cs.getPropertyValue(prop);
    if (!value) continue;
    declarations.push(`${prop}: ${value};`);
  }
  // Add element-specific styles for inline elements
  if (element.id) declarations.unshift(`/* #${element.id} */`);
  return declarations;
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
  const bgColor = rgbStringToHex(cs.backgroundColor);
  if (!/rgba?\(0,\s*0,\s*0,\s*0\)/.test(cs.backgroundColor) && bgColor) {
    tw.push(`bg-[${bgColor.split(" ")[0]}]`);
  }
  const textColor = rgbStringToHex(cs.color);
  if (textColor && !/rgba?\(0,\s*0,\s*0,\s*1\)/.test(cs.color)) {
    tw.push(`text-[${textColor.split(" ")[0]}]`);
  }
  if (cs.fontWeight !== "400" && cs.fontWeight !== "normal") {
    const fw = cs.fontWeight === "bold" || parseInt(cs.fontWeight) >= 700 ? "font-bold" : cs.fontWeight;
    tw.push(`font-[${fw}]`);
  }
  const fs = Math.round(parseFloat(cs.fontSize) || 0);
  if (fs > 0 && fs !== 16) tw.push(`text-[${fs}px]`);
  return tw;
}

function collectCssVariables(): string[] {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const vars: string[] = [];
  for (let i = 0; i < cs.length; i++) {
    const prop = cs[i];
    if (prop.startsWith("--")) {
      const value = cs.getPropertyValue(prop).trim();
      if (value) vars.push(`  ${prop}: ${value};`);
    }
  }
  return vars;
}

function renderTreeHtml(
  el: Element,
  depth: number,
  maxNodes: { n: number },
  tailwind: boolean,
  parentClasses: string[] = []
): string {
  if (maxNodes.n <= 0 || el.closest("[data-to-figma-overlay]")) return "";
  maxNodes.n -= 1;
  const tag = el.tagName.toLowerCase();
  const indent = "  ".repeat(depth);
  const cs = getComputedStyle(el);
  const childNodes = Array.from(el.childNodes);

  // Skip text nodes that are only whitespace
  const hasNonWhitespaceText = childNodes.some(n => n.nodeType === 3 && n.textContent?.trim());
  const childElements = Array.from(el.children);

  if (childElements.length === 0 && !hasNonWhitespaceText) {
    const text = (el.textContent || "").trim();
    const classes = tailwind ? classForLayout(cs) : [];
    const classAttr = classes.length > 0 ? ` class="${classes.join(" ")}"` : "";
    return `${indent}<${tag}${classAttr}>${escapeHtml(text)}</${tag}>`;
  }

  const classes = tailwind ? classForLayout(cs) : [];
  const classAttr = classes.length > 0 ? ` class="${classes.join(" ")}"` : "";
  const children = childNodes
    .map((c) => {
      if (c.nodeType === 3) {
        const text = (c.textContent || "").trim();
        if (!text) return "";
        return `${indent}  ${escapeHtml(text)}`;
      }
      if (c.nodeType === 1) {
        return renderTreeHtml(c as Element, depth + 1, maxNodes, tailwind, classes);
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");

  return `${indent}<${tag}${classAttr}>\n${children}\n${indent}</${tag}>`;
}

function renderTreeJsx(
  el: Element,
  depth: number,
  maxNodes: { n: number },
  tailwind: boolean,
  parentClasses: string[] = []
): string {
  if (maxNodes.n <= 0 || el.closest("[data-to-figma-overlay]")) return "";
  maxNodes.n -= 1;
  const tag = el.tagName.toLowerCase();
  const indent = "  ".repeat(depth);
  const cs = getComputedStyle(el);
  const childNodes = Array.from(el.childNodes);

  // SVG elements need special handling
  const isSvg = el.namespaceURI === "http://www.w3.org/2000/svg";
  const jsxTag = isSvg ? tag : tag;

  if (childNodes.length === 0) {
    const text = (el.textContent || "").trim();
    const classes = tailwind ? classForLayout(cs) : [];
    const classAttr = classes.length > 0 ? ` className="${classes.join(" ")}"` : "";
    return `${indent}<${jsxTag}${classAttr}>${escapeJsxText(text)}</${jsxTag}>`;
  }

  const classes = tailwind ? classForLayout(cs) : [];
  const classAttr = classes.length > 0 ? ` className="${classes.join(" ")}"` : "";
  const children = childNodes
    .map((c) => {
      if (c.nodeType === 3) {
        const text = (c.textContent || "").trim();
        if (!text) return "";
        return `${indent}  {${JSON.stringify(escapeJsxText(text))}}`;
      }
      if (c.nodeType === 1) {
        return renderTreeJsx(c as Element, depth + 1, maxNodes, tailwind, classes);
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");

  return `${indent}<${jsxTag}${classAttr}>\n${children}\n${indent}</${jsxTag}>`;
}

function renderTreeVue(
  el: Element,
  depth: number,
  maxNodes: { n: number },
  tailwind: boolean
): string {
  if (maxNodes.n <= 0 || el.closest("[data-to-figma-overlay]")) return "";
  maxNodes.n -= 1;
  const tag = el.tagName.toLowerCase();
  const indent = "  ".repeat(depth);
  const cs = getComputedStyle(el);

  if (el.children.length === 0) {
    const text = (el.textContent || "").trim();
    const classes = tailwind ? classForLayout(cs) : [];
    const classAttr = classes.length > 0 ? ` class="${classes.join(" ")}"` : "";
    return `${indent}<${tag}${classAttr}>${escapeHtml(text)}</${tag}>`;
  }

  const classes = tailwind ? classForLayout(cs) : [];
  const classAttr = classes.length > 0 ? ` class="${classes.join(" ")}"` : "";
  const children = Array.from(el.children)
    .map((c) => renderTreeVue(c, depth + 1, maxNodes, tailwind))
    .filter(Boolean)
    .join("\n");
  return `${indent}<${tag}${classAttr}>\n${children}\n${indent}</${tag}>`;
}

function generateStyleBlock(el: Element, root: Element, format: CodeExportFormat): string {
  const cs = getComputedStyle(el);
  const rootCs = getComputedStyle(root);
  const vars = collectCssVariables();

  if (format === "tailwind" || format === "react-tailwind") {
    // Tailwind doesn't need a style block - uses utility classes
    return vars.length > 0 ? `/* CSS Variables required for Tailwind config:\n${vars.join("\n")}\n*/\n` : "";
  }

  if (format === "react") {
    // React with CSS modules or styled-components approach
    const declarations = extractAuthoredStyles(cs, el);
    if (declarations.length === 0) return "";
    const className = `reconstructed-${el.tagName.toLowerCase()}`;
    return `.${className} {\n${declarations.map(d => `  ${d}`).join("\n")}\n}\n`;
  }

  // HTML+CSS or Vue
  const declarations = extractAuthoredStyles(cs, el);
  if (declarations.length === 0) return "";
  const className = `to-figma-root`;
  return `.${className} {\n${declarations.map(d => `  ${d}`).join("\n")}\n}\n`;
}

function generateComponentName(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `-${el.id}` : "";
  const role = el.getAttribute("role") ? `-${el.getAttribute("role")}` : "";
  const base = `${tag}${role}${id}`.replace(/[^a-zA-Z0-9-]/g, "");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function generateCodeSnippet(el: Element, format: CodeExportFormat): string {
  const cs = getComputedStyle(el);
  const tag = el.tagName.toLowerCase();
  const rect = el.getBoundingClientRect();

  if (format === "svg" && el instanceof SVGSVGElement) {
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    if (!clone.getAttribute("viewBox")) {
      clone.setAttribute("viewBox", `0 0 ${Math.round(rect.width)} ${Math.round(rect.height)}`);
    }
    clone.setAttribute("width", String(Math.round(rect.width)));
    clone.setAttribute("height", String(Math.round(rect.height)));
    return new XMLSerializer().serializeToString(clone);
  }

  if (format === "json") {
    const data = {
      element: tag,
      dimensions: { width: Math.round(rect.width), height: Math.round(rect.height) },
      computedStyles: {
        display: cs.display,
        flexDirection: cs.flexDirection,
        gap: cs.gap,
        padding: cs.padding,
        borderRadius: cs.borderRadius,
        backgroundColor: cs.backgroundColor,
        color: cs.color,
        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight,
      },
      children: Array.from(el.children).map(c => ({
        tag: c.tagName.toLowerCase(),
        dimensions: c.getBoundingClientRect(),
      })),
    };
    return JSON.stringify(data, null, 2);
  }

  if (format === "tailwind") {
    const markup = renderTreeHtml(el, 0, { n: 60 }, true);
    const vars = collectCssVariables();
    const varComment = vars.length > 0 ? `<!-- CSS Variables required:\n${vars.join("\n")}\n-->\n` : "";
    return `<!-- Reconstructed from rendered DOM and computed styles -->\n${varComment}${markup}`;
  }

  if (format === "react-tailwind") {
    const markup = renderTreeJsx(el, 2, { n: 60 }, true);
    const vars = collectCssVariables();
    const varComment = vars.length > 0 ? `/* CSS Variables required for Tailwind config:\n${vars.join("\n")}\n*/\n` : "";
    const componentName = generateComponentName(el);
    return `// Reconstructed from rendered DOM and computed styles\n${varComment}export function ${componentName}() {\n  return (\n${markup}\n  );\n}`;
  }

  if (format === "react") {
    const markup = renderTreeJsx(el, 2, { n: 60 }, false);
    const styleBlock = generateStyleBlock(el, el, "react");
    const componentName = generateComponentName(el);
    const imports = styleBlock ? "import './styles.css';" : "";
    return `// Reconstructed from rendered DOM and computed styles\n${imports}\nexport function ${componentName}() {\n  return (\n${markup}\n  );\n}`;
  }

  if (format === "vue") {
    const markup = renderTreeVue(el, 1, { n: 60 }, true);
    const vars = collectCssVariables();
    const varComment = vars.length > 0 ? `<!-- CSS Variables required:\n${vars.join("\n")}\n-->\n` : "";
    return `<!-- Reconstructed from rendered DOM and computed styles -->\n<template>\n${markup}\n</template>\n\n<script setup>\n${vars.length > 0 ? "/* Define CSS variables in your global CSS */" : ""}\n</script>\n\n<style scoped>\n${varComment}\n</style>`;
  }

  // Default: html-css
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

  const html = renderTreeHtml(el, 0, { n: 60 }, false);
  return `<!-- Reconstructed from rendered DOM and computed styles -->\n<style>\n.to-figma-root {\n${styles}\n}\n</style>\n${html.replace(`<${tag}`, `<${tag} class="to-figma-root"`)}`;
}
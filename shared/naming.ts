import type { Layer } from "./schema";

const GENERIC_TAGS = new Set(["div", "span", "section", "p", "a", "h1", "h2", "h3", "h4", "h5", "h6"]);

/**
 * Produces human-readable Figma layer names while preserving explicit labels
 * (`aria-label`, alt text, semantic container names).
 */
export function semanticLayerName(layer: Layer): string {
  const raw = (layer.name || "Layer").trim();
  if (layer.kind === "text") {
    const snippet = layer.text.value.replace(/\s+/g, " ").trim().slice(0, 32);
    if (layer.role === "heading" && snippet) return `Heading · ${snippet}`;
    if (snippet && GENERIC_TAGS.has(raw.toLowerCase())) return snippet;
    return raw;
  }

  if (layer.kind === "svg") {
    return raw === "svg" ? "Vector Icon" : raw;
  }

  if (layer.kind === "image") {
    return raw === "img" ? "Image Asset" : raw;
  }

  if (layer.role === "action") {
    const textChild = layer.children.find((c) => c.kind === "text");
    const label = textChild && textChild.kind === "text" ? textChild.text.value.trim().slice(0, 24) : "";
    if (label && GENERIC_TAGS.has(raw.toLowerCase())) return `Button · ${label}`;
    if (raw === "button") return label ? `Button · ${label}` : "Button";
  }

  switch (raw.toLowerCase()) {
    case "nav": return "Navigation";
    case "header": return "Header";
    case "footer": return "Footer";
    case "main": return "Main Content";
    case "aside": return "Sidebar";
    case "table": return "Data Table";
    case "form": return "Form";
    case "dialog": return "Dialog";
    case "ul":
    case "ol": return "List";
    case "article": return "Card / Article";
    case "section": {
      const heading = layer.children.find(
        (c) => c.kind === "text" && c.role === "heading",
      );
      if (heading && heading.kind === "text") {
        const title = heading.text.value.trim().slice(0, 28);
        if (title) return `Section · ${title}`;
      }
      return "Section";
    }
    case "div": {
      if (layer.scroll) return "Scroll Container";
      if (layer.children.length === 0) return "Rectangle";
      return "Frame";
    }
    default:
      return raw;
  }
}

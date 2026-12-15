import type { Box, Layer } from "../shared/schema";
import type { Mapping } from "./responsive";

export type LayoutIntegrity = {
  sourceTextSegments: number;
  duplicateOwners: number;
  overlaps: number;
  overflow: number;
  unexpectedClipping: number;
  outOfOrder: number;
  absolute: number;
  measuredBlocks: number;
  invalidSizing: number;
  missingLayouts: number;
  incomplete: boolean;
  // New structural defect categories
  textOverlappingImage: number;
  textOverlappingText: number;
  ancestorOverflow: number;
  parentChildMismatch: number;
  circularSizing: number;
  destroyedNodes: number;
};

type Geometry = { source: Layer; expected: Box; actual: Box };
const tolerance = 1;
function overlaps(a: Box, b: Box) {
  return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > tolerance &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > tolerance;
}
function outside(child: Box, parent: Box) {
  return child.x < parent.x - tolerance || child.y < parent.y - tolerance ||
    child.x + child.w > parent.x + parent.w + tolerance ||
    child.y + child.h > parent.y + parent.h + tolerance;
}
function translated(parent: Box, child: Box): Box {
  return { ...child, x: parent.x + child.x, y: parent.y + child.y };
}
function label(source: Layer) {
  return source.kind === "text" && source.text.metrics?.owner
    ? source.text.metrics.owner + " " + source.name
    : source.name;
}
function hasLayout(node: Mapping["node"]) {
  return "layoutMode" in node && node.layoutMode !== "NONE";
}

export function auditLayout(viewports: Map<Layer, Mapping>[], warnings: Set<string>, smart: boolean): LayoutIntegrity {
  const result: LayoutIntegrity = {
    sourceTextSegments: 0, duplicateOwners: 0, overlaps: 0, overflow: 0,
    unexpectedClipping: 0, outOfOrder: 0, absolute: 0, measuredBlocks: 0,
    invalidSizing: 0, missingLayouts: 0, incomplete: false,
    textOverlappingImage: 0, textOverlappingText: 0, ancestorOverflow: 0,
    parentChildMismatch: 0, circularSizing: 0, destroyedNodes: 0,
  };
  for (const mappings of viewports) {
    const root = mappings.keys().next().value;
    if (root) auditViewport(root, mappings, warnings, smart, result);
  }
  return result;
}

function auditViewport(root: Layer, mappings: Map<Layer, Mapping>, warnings: Set<string>, smart: boolean, result: LayoutIntegrity) {
  const owners = new Set<string>();
  const ancestors: Geometry[] = [];
  const leaves: Geometry[] = [];
  const origin = { x: 0, y: 0, w: 0, h: 0 };
  const transforms = new Map<SceneNode, Box>();
  function nativeBox(node: SceneNode): Box {
    const transform = node.absoluteTransform;
    if (transform) return { x: transform[0][2], y: transform[1][2], w: node.width, h: node.height };
    const parent = node.parent;
    const parentBox = parent && "x" in parent ? transforms.get(parent) ?? nativeBox(parent) : origin;
    return translated(parentBox, { x: node.x, y: node.y, w: node.width, h: node.height });
  }

  function visit(source: Layer, parent: Box, intentional: boolean) {
    const mapping = mappings.get(source);
    if (!mapping || mapping.node.removed) {
      result.incomplete = true;
      warnings.add(label(source) + " · Native source mapping missing after reconstruction");
      return;
    }
    const { node, stack, grid } = mapping;
    const expected = translated(parent, source.box);
    const actual = nativeBox(node);
    transforms.set(node, actual);
    const entry = { source, expected, actual };
    const absolute = node.layoutPositioning === "ABSOLUTE";
    if (source.floating || absolute) result.absolute++;
    const overlay = intentional || source.floating;
    if (absolute && !source.floating) {
      result.invalidSizing++;
      warnings.add(label(source) + " · Unexpected absolute positioning");
    }
    if ((stack || grid) && !hasLayout(node)) {
      result.missingLayouts++;
      warnings.add(label(source) + " · Planned native layout missing");
    }
    if (smart && source.documentFlow && source.children.length > 1 && !hasLayout(node))
      result.measuredBlocks++;
    if (!absolute && ancestors.length) {
      const parentEntry = ancestors[ancestors.length - 1];
      const parentNode = mappings.get(parentEntry.source)?.node;
      if (parentNode && hasLayout(parentNode) &&
          (node.layoutSizingHorizontal === "FILL" && parentNode.layoutSizingHorizontal === "HUG" ||
           node.layoutSizingVertical === "FILL" && parentNode.layoutSizingVertical === "HUG") ) {
        result.invalidSizing++;
        warnings.add(label(source) + " · Fill child under a Hug parent on the same axis");
      }
      // An Auto Layout sizing mode on a child whose parent has no layout at all
      // cannot be honoured: it is a mode the reconstruction invented.
      if (parentNode && !hasLayout(parentNode) &&
          [node.layoutSizingHorizontal, node.layoutSizingVertical].some(
            (mode) => mode === "FILL" || mode === "HUG",
          )) {
        result.parentChildMismatch++;
        warnings.add(
          label(source) + " · Auto Layout sizing on a child whose parent has no layout",
        );
      }
      // Geometry that left its ancestor although the source stayed inside.
      // Text has its own counter (`overflow`), so it is excluded here.
      if (
        !overlay &&
        source.kind !== "text" &&
        outside(actual, parentEntry.actual) &&
        !outside(expected, parentEntry.expected)
      ) {
        result.ancestorOverflow++;
        warnings.add(
          label(source) + " · Outside its ancestor bounds in Figma only",
        );
      }
    }

    if (source.kind === "text" && node.type === "TEXT") {
      const metrics = source.text.metrics;
      result.sourceTextSegments += metrics?.segments ?? 1;
      if (metrics?.owner && owners.has(metrics.owner)) {
        result.duplicateOwners++;
        warnings.add(label(source) + " · Repeated source text owner");
      }
      if (metrics?.owner) owners.add(metrics.owner);
      if (metrics?.sizing === "wrap" && Math.abs(node.height - source.box.h) > tolerance)
        warnings.add(label(source) + " · Figma text height " + node.height.toFixed(1) +
          " px; source " + source.box.h.toFixed(1) + " px");
      if (!overlay && metrics?.sizing !== "clipped") {
        const violated = ancestors.filter(ancestor => {
          const scroll = ancestor.source.scroll;
          const sourceBox = scroll ? { ...ancestor.expected, w: scroll.width, h: scroll.height } : ancestor.expected;
          const scrollNode = scroll && mappings.get(ancestor.source)?.node;
          const content = scrollNode && "children" in scrollNode ? scrollNode.children[0] : undefined;
          const nativeBounds = content && "width" in content
            ? { ...ancestor.actual, w: content.width, h: content.height } : ancestor.actual;
          return outside(actual, nativeBounds) && !outside(expected, sourceBox);
        });
        if (violated.length) {
          result.overflow++;
          if (violated.some(a => a.source.clip && !a.source.scroll)) result.unexpectedClipping++;
          warnings.add(label(source) + " · Text outside ancestor bounds of " + label(violated[violated.length - 1].source));
        }
        leaves.push(entry);
      }
    } else if (!overlay && source.kind === "image") {
      leaves.push(entry);
    }

    if (stack && hasLayout(node)) {
      const order = stack.order ?? source.children.filter(child => !child.floating);
      let previous: Box | undefined;
      for (const child of order) {
        const native = mappings.get(child)?.node;
        if (!native || native.removed) continue;
        const current = nativeBox(native);
        const wrong = previous && (stack.axis === "column"
          ? current.y < previous.y - tolerance
          : stack.wrapGap === undefined ? current.x < previous.x - tolerance
            : current.y < previous.y - tolerance && current.y + current.h <= previous.y);
        if (wrong) {
          result.outOfOrder++;
          warnings.add(label(child) + " · Unexpected order in Auto Layout");
        }
        previous = current;
      }
    }

    // Check for circular Hug/Fill dependencies
    if (hasLayout(node) && ancestors.length) {
      const parentNode = mappings.get(ancestors[ancestors.length - 1].source)?.node;
      if (parentNode && hasLayout(parentNode)) {
        const childHug = node.layoutSizingHorizontal === "HUG" || node.layoutSizingVertical === "HUG";
        const parentHug = parentNode.layoutSizingHorizontal === "HUG" || parentNode.layoutSizingVertical === "HUG";
        const childFill = node.layoutSizingHorizontal === "FILL" || node.layoutSizingVertical === "FILL";
        const parentFill = parentNode.layoutSizingHorizontal === "FILL" || parentNode.layoutSizingVertical === "FILL";
        if (childHug && parentFill && parentNode.layoutSizingHorizontal === node.layoutSizingHorizontal) {
          result.circularSizing++;
          warnings.add(label(source) + " · Circular HUG/FILL dependency with parent");
        }
      }
    }

    // Check for destroyed nodes
    if (node.removed) {
      result.destroyedNodes++;
      warnings.add(label(source) + " · Node was destroyed during import");
    }

    ancestors.push(entry);
    for (const child of source.children) visit(child, expected, overlay);
    ancestors.pop();
  }
  visit(root, origin, false);

  // Sweep the painted text and image bounds in page coordinates. Bounding the
  // candidate work avoids quadratic diagnostics on dense, very large captures.
  leaves.sort((a, b) => a.actual.y - b.actual.y);
  let checks = 0;
  for (let i = 0; i < leaves.length; i++) {
    const a = leaves[i];
    for (let j = i + 1; j < leaves.length; j++) {
      const b = leaves[j];
      if (b.actual.y >= a.actual.y + a.actual.h - tolerance) break;
      if (++checks > 120000) {
        result.incomplete = true;
        warnings.add("Overlap audit reached its candidate limit");
        return;
      }
      if (a.source.kind !== "text" && b.source.kind !== "text" ||
          !overlaps(a.actual, b.actual) || overlaps(a.expected, b.expected)) continue;
      result.overlaps++;
      if (a.source.kind === "text" && b.source.kind === "image") {
        result.textOverlappingImage++;
        warnings.add(label(a.source) + " · Text overlaps image: " + label(b.source));
      } else if (a.source.kind === "image" && b.source.kind === "text") {
        result.textOverlappingImage++;
        warnings.add(label(b.source) + " · Text overlaps image: " + label(a.source));
      } else if (a.source.kind === "text" && b.source.kind === "text") {
        result.textOverlappingText++;
        warnings.add(label(a.source) + " · Text overlaps text: " + label(b.source));
      } else {
        warnings.add(label(a.source) + " · Unexpected overlap with " + label(b.source));
      }
    }
  }
}

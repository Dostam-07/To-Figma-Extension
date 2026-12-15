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
};

function overlaps(a: Box, b: Box) {
  return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
}

function box({ x, y, width, height }: Mapping["node"]): Box {
  return { x, y, w: width, h: height };
}

function label(source: Layer) {
  return source.kind === "text" && source.text.metrics?.owner
    ? source.text.metrics.owner + " " + source.name
    : source.name;
}

export function auditLayout(viewports: Map<Layer, Mapping>[], warnings: Set<string>, smart: boolean): LayoutIntegrity {
  const result: LayoutIntegrity = {
    sourceTextSegments: 0, duplicateOwners: 0, overlaps: 0, overflow: 0,
    unexpectedClipping: 0, outOfOrder: 0, absolute: 0, measuredBlocks: 0,
  };
  for (const mappings of viewports) auditViewport(mappings, warnings, smart, result);
  return result;
}

function auditViewport(mappings: Map<Layer, Mapping>, warnings: Set<string>, smart: boolean, result: LayoutIntegrity) {
  const owners = new Set<string>();
  for (const { node, source, stack } of mappings.values()) {
    if (node.removed) continue;
    if (source.floating || node.layoutPositioning === "ABSOLUTE") result.absolute++;
    if (source.kind === "text" && node.type === "TEXT") {
      const metrics = source.text.metrics;
      result.sourceTextSegments += metrics?.segments ?? 1;
      if (metrics?.owner && owners.has(metrics.owner)) {
        result.duplicateOwners++;
        warnings.add(label(source) + " · Repeated source text owner");
      }
      if (metrics?.owner) owners.add(metrics.owner);
      if (metrics?.sizing === "wrap" && node.height > source.box.h + 1)
        warnings.add(label(source) + " · Text grew to " + node.height.toFixed(1) +
          " px from " + source.box.h.toFixed(1) + " px after Figma typesetting");
      continue;
    }
    if (node.type !== "FRAME" || source.scroll) continue;
    if (smart && source.documentFlow && source.children.length > 1 && !stack)
      result.measuredBlocks++;
    const children = source.children.flatMap(child => {
      if (child.floating) return [];
      const mapped = mappings.get(child);
      return mapped && !mapped.node.removed ? [mapped] : [];
    });
    let lastOrigin = -Infinity;
    for (let i = 0; i < children.length; i++) {
      const a = children[i];
      const actual = box(a.node);
      const expected = a.source.box;
      if (stack) {
        const origin = stack.axis === "row" ? actual.x : actual.y;
        if (origin < lastOrigin - 1) {
          result.outOfOrder++;
          warnings.add(label(a.source) + " · Unexpected order in Auto Layout");
        }
        lastOrigin = origin;
      }
      if (a.node.type !== "TEXT" || a.source.kind !== "text" ||
          a.source.text.metrics?.sizing === "clipped") continue;
      const outside = (b: Box, width: number, height: number) =>
        b.x < -1 || b.y < -1 || b.x + b.w > width + 1 || b.y + b.h > height + 1;
      if (outside(actual, node.width, node.height) && !outside(expected, source.box.w, source.box.h)) {
        result.overflow++;
        if (node.clipsContent) result.unexpectedClipping++;
        warnings.add(label(a.source) + " · Text outside parent bounds");
      }
      for (let j = 0; j < children.length; j++) {
        const b = children[j];
        if (i === j || (b.node.type === "TEXT" && j < i) ||
            overlaps(expected, b.source.box) || !overlaps(actual, box(b.node))) continue;
        result.overlaps++;
        warnings.add(label(a.source) + " · Unexpected overlap with " + label(b.source));
      }
    }
  }
}

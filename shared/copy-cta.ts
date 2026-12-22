export type CopyRoute = "quick" | "plugin";
export type CopyScope = "element" | "full" | "visible";
export type CopySessionState =
  | "idle"
  | "disabled"
  | "capturing"
  | "partial"
  | "done"
  | "cancelled"
  | "failed"
  | "stale";

export interface CopyCtaInput {
  route: CopyRoute;
  scope: CopyScope;
  viewportCount: number;
  hasSelection: boolean;
  state: CopySessionState;
  capturedCount?: number;
  activeIndex?: number;
  failedLabels?: string[];
  hasBundle?: boolean;
}

export interface CopyCtaOutput {
  effectiveRoute: CopyRoute;
  routeLabel: "Quick Copy" | "Copy to Figma";
  scopeLabel: "Component" | "Full page" | "Visible area";
  primaryLabel: string;
  primaryDisabled: boolean;
  quickDisabled: boolean;
  quickDisabledReason: string | null;
  panelStatus: string;
  saveFileVisible: boolean;
  sizeChipsVisible: boolean;
}

export const SCOPE_LABELS: Record<CopyScope, "Component" | "Full page" | "Visible area"> = {
  element: "Component",
  full: "Full page",
  visible: "Visible area",
};

export function transferRouteForSizes(preference: CopyRoute, count: number): CopyRoute {
  return count > 1 ? "plugin" : preference;
}

export function formatCopyCta(input: CopyCtaInput): CopyCtaOutput {
  const scopeLabel = SCOPE_LABELS[input.scope];
  const multi = input.viewportCount > 1;
  const quickDisabled = multi;
  const quickDisabledReason = multi
    ? "Quick Copy supports one screen size. Use Copy to Figma or select 1 size."
    : null;
  const effectiveRoute = transferRouteForSizes(input.route, input.viewportCount);
  const routeLabel = effectiveRoute === "quick" ? "Quick Copy" : "Copy to Figma";

  const primaryLabel = multi
    ? `${routeLabel} · ${scopeLabel} · ${input.viewportCount} screen sizes`
    : `${routeLabel} · ${scopeLabel}`;

  const needsElement = input.scope === "element" && !input.hasSelection;
  const canReuseBundle =
    (input.state === "partial" || input.state === "done" || input.state === "failed") &&
    !!input.hasBundle;
  const primaryDisabled =
    input.state === "disabled" ||
    input.state === "capturing" ||
    input.viewportCount <= 0 ||
    (needsElement && !canReuseBundle);

  let panelStatus = "";
  if (input.viewportCount <= 0) {
    panelStatus = "Choose at least one screen size.";
  } else if (needsElement && input.state !== "capturing" && !canReuseBundle) {
    panelStatus = "Click an element on the page to copy a component.";
  } else if (input.state === "capturing") {
    panelStatus = multi
      ? `Capturing size ${input.activeIndex ?? 1} of ${input.viewportCount}…`
      : `Capturing ${scopeLabel.toLowerCase()}…`;
  } else if (input.state === "partial") {
    const captured = input.capturedCount ?? 0;
    const retryTarget = input.failedLabels?.length
      ? ` Retry ${input.failedLabels.join(", ")}`
      : "";
    panelStatus = `${captured} of ${input.viewportCount} sizes captured.${retryTarget}`;
  } else if (input.state === "cancelled") {
    panelStatus = input.failedLabels?.length
      ? `Capture cancelled (${input.failedLabels.join(", ")}).`
      : "Capture cancelled.";
  } else if (input.state === "failed") {
    panelStatus = input.failedLabels?.length
      ? `Capture failed (${input.failedLabels.join(", ")}). Retry or Save as file.`
      : "Copy failed. Retry or Save as file.";
  } else if (input.state === "stale") {
    panelStatus = `Settings changed. Press ${primaryLabel} to update.`;
  } else if (input.state === "done") {
    panelStatus =
      effectiveRoute === "quick"
        ? "Copied. Click the Figma canvas and press Ctrl/Cmd+V."
        : "Copied. Open To Figma · Local in Figma and paste into the Clipboard tab.";
  } else if (effectiveRoute === "quick") {
    panelStatus = "Paste straight into Figma with Ctrl/Cmd+V. No plugin needed.";
  } else if (multi) {
    panelStatus = `Captures ${input.viewportCount} screen sizes for the To Figma plugin.`;
  } else {
    panelStatus = "Creates a structured bundle for the To Figma plugin.";
  }

  return {
    effectiveRoute,
    routeLabel,
    scopeLabel,
    primaryLabel,
    primaryDisabled,
    quickDisabled,
    quickDisabledReason,
    panelStatus,
    saveFileVisible: effectiveRoute === "plugin",
    sizeChipsVisible: effectiveRoute === "plugin",
  };
}

export interface QuickBudgetEstimate {
  nodeCount: number;
  estimatedBytes: number;
  label: string;
  overNodeLimit: boolean;
  overByteLimit: boolean;
  exceeds: boolean;
  reason: string | null;
}

export function estimateQuickCopyBudget(
  nodeCount: number,
  estimatedBytes: number,
  maxNodes = 2500,
  maxBytes = 24 * 1024 * 1024,
): QuickBudgetEstimate {
  const safeNodes = Math.max(0, Math.round(nodeCount));
  const safeBytes = Math.max(0, Math.round(estimatedBytes));
  const sizeLabel =
    safeBytes >= 1024 * 1024
      ? `${(safeBytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(safeBytes / 1024))} KB`;
  const overNodeLimit = safeNodes >= maxNodes;
  const overByteLimit = safeBytes > maxBytes;
  const exceeds = overNodeLimit || overByteLimit;

  let reason: string | null = null;
  if (overNodeLimit && overByteLimit) {
    reason = `Full page exceeds ${maxNodes.toLocaleString()} nodes and ${(maxBytes / (1024 * 1024)).toFixed(0)} MB Quick Copy limits.`;
  } else if (overNodeLimit) {
    reason = `Full page has ~${safeNodes.toLocaleString()} DOM elements (Quick Copy cap: ${maxNodes.toLocaleString()} nodes). Switch to Copy to Figma to avoid truncation.`;
  } else if (overByteLimit) {
    reason = `Estimated size (~${sizeLabel}) exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB direct clipboard limit. Switch to Copy to Figma or save as file.`;
  }

  return {
    nodeCount: safeNodes,
    estimatedBytes: safeBytes,
    label: `~${safeNodes.toLocaleString()} elements · ~${sizeLabel}`,
    overNodeLimit,
    overByteLimit,
    exceeds,
    reason,
  };
}

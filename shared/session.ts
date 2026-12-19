import { bundleCaptures } from "./bundle";
import type { Capture } from "./schema";
import { prefix } from "./transfer";

/**
 * Request-scoped capture state. The browser workflow, the bridge workflow and
 * tests all build one of these, so a retry can replace a single viewport without
 * throwing away the captures that already worked.
 */

/** How a selection is re-identified after the page is rendered at another width. */
export type TargetRef = {
  selector: string;
  tag: string;
  role: string;
  name: string;
  /** Selector of the nearest ancestor with an id or test id, for structural context. */
  ancestor: string;
  /** True when the selector itself is stable (id, test id, aria-label). */
  stable: boolean;
};

export type Scope = {
  mode: "element" | "multi" | "full" | "visible";
  targets: TargetRef[];
};

export type ViewportSpec = {
  /** Stable, unique key. Display labels may repeat; ids may not. */
  id: string;
  label: string;
  /** 0 × 0 means "whatever the browser window is when the job starts". */
  width: number;
  height: number;
};

export type CaptureConfig = Readonly<{
  sessionId: string;
  documentId?: string;
  assetRevision?: number;
  sourceUrl: string;
  routeKey: string;
  scope: Scope;
  includeScrollable: boolean;
  includeHiddenOpacity0?: boolean;
  fullPage?: boolean;
  nestedScrollables?: boolean;
  depth?: "quick" | "deep";
  deepCapture?: boolean;
  includeHorizontalScrollables?: boolean;
  includeVerticalScrollables?: boolean;
  loadLazyContent?: boolean;
  generatePrototype?: boolean;
  preserveScroll?: boolean;
  maxScrollSteps?: number;
  maxScrollDurationMs?: number;
  maxScrollItems?: number;
  maxScrollExtent: number;
  maxNodes: number;
  allowFrame: boolean;
  captureMapStates?: boolean;
  maxMapStates?: number;
  privacy?: { redactEmails?: boolean; redactTokens?: boolean };
  viewports: ViewportSpec[];
  multiPage?: MultiPageConfig;
}>;

export type RequestOptions = Omit<
  CaptureConfig,
  | "sessionId"
  | "documentId"
  | "assetRevision"
  | "sourceUrl"
  | "routeKey"
  | "scope"
  | "viewports"
  | "multiPage"
>;

export function requestOptions(config: CaptureConfig): RequestOptions {
  const {
    sessionId,
    documentId,
    assetRevision,
    sourceUrl,
    routeKey,
    scope,
    viewports,
    multiPage,
    ...options
  } = config;
  return Object.freeze(options);
}

export type MultiPageConfig = {
  urls: string[];
  captureAllViewports?: boolean;
  continueOnError?: boolean;
};

export type CaptureMethod = "live-tab" | "live-iframe";
export type ViewportState =
  | "pending"
  | "capturing"
  | "captured"
  | "partial"
  | "truncated"
  | "failed"
  | "cancelled";

export type ViewportResult = {
  capture: Capture;
  measured: { width: number; height: number };
  method: CaptureMethod;
};

export type SessionViewport = ViewportSpec & {
  state: ViewportState;
  /** The size actually requested after Current viewport was resolved. */
  resolved: { width: number; height: number } | null;
  measured?: { width: number; height: number };
  method?: CaptureMethod;
  reason?: string;
};

export type CaptureSession = {
  config: CaptureConfig;
  viewports: SessionViewport[];
  results: Record<string, ViewportResult>;
  restoration: string;
  startedAt: string;
};

export const MIN_VIEWPORT = 240;
export const MAX_VIEWPORT = 3840;

/** Validate before any resize happens. Invalid numbers are errors, never "current". */
export function validateViewports(
  raw: Array<Partial<ViewportSpec>>,
  current: { width: number; height: number },
): { ok: true; viewports: ViewportSpec[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0)
    return { ok: false, error: "Select at least one viewport." };
  if (raw.length > 12)
    return { ok: false, error: "Select at most 12 viewports per capture." };
  const seen = new Set<string>();
  const viewports: ViewportSpec[] = [];
  for (const [index, entry] of raw.entries()) {
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id)
      return { ok: false, error: `Viewport ${index + 1} has no identifier.` };
    if (seen.has(id))
      return { ok: false, error: `Duplicate viewport identifier: ${id}.` };
    seen.add(id);
    const label =
      typeof entry.label === "string" && entry.label.trim()
        ? entry.label.trim().slice(0, 40)
        : id;
    const width = entry.width!;
    const height = entry.height!;
    const current = width === 0 && height === 0;
    if (current) {
      viewports.push({ id, label, width: 0, height: 0 });
      continue;
    }
    if (!Number.isFinite(width) || !Number.isFinite(height))
      return { ok: false, error: `${label} has a non-finite size.` };
    if (width <= 0 || height <= 0)
      return {
        ok: false,
        error: `${label} needs both a width and a height.`,
      };
    if (!Number.isInteger(width) || !Number.isInteger(height))
      return { ok: false, error: `${label} needs whole-pixel dimensions.` };
    if (
      width < MIN_VIEWPORT ||
      height < MIN_VIEWPORT ||
      width > MAX_VIEWPORT ||
      height > MAX_VIEWPORT
    )
      return {
        ok: false,
        error: `${label} must be between ${MIN_VIEWPORT} and ${MAX_VIEWPORT} px.`,
      };
    viewports.push({ id, label, width, height });
  }
  void current;
  return { ok: true, viewports };
}

/**
 * Resolve "current" against the size measured before any resize, so a Current
 * entry placed last cannot pick up a previous viewport's dimensions.
 */
export function resolveViewports(
  viewports: ViewportSpec[],
  current: { width: number; height: number },
): SessionViewport[] {
  return viewports.map((v) => ({
    ...v,
    state: "pending" as const,
    resolved:
      v.width === 0 && v.height === 0
        ? { width: current.width, height: current.height }
        : { width: v.width, height: v.height },
  }));
}

export function newSession(
  config: CaptureConfig,
  current: { width: number; height: number },
): CaptureSession {
  return {
    config: Object.freeze(structuredClone(config)),
    viewports: resolveViewports(config.viewports, current),
    results: {},
    restoration: "",
    startedAt: new Date().toISOString(),
  };
}

/** A stable key for "is this the same capture configuration". */
export function configKey(config: CaptureConfig): string {
  return JSON.stringify({
    url: config.sourceUrl,
    route: config.routeKey,
    document: config.documentId,
    assets: config.assetRevision,
    scope: config.scope.mode,
    targets: config.scope.targets.map((t) => [
      t.selector,
      t.tag,
      t.role,
      t.ancestor,
      t.name,
      t.stable,
    ]),
    options: requestOptions(config),
    multiPage: config.multiPage,
    viewports: config.viewports.map((v) => [v.id, v.width, v.height]),
  });
}

export function viewportById(
  session: CaptureSession,
  id: string,
): SessionViewport | undefined {
  return session.viewports.find((v) => v.id === id);
}

/** Record results for specific viewports, replacing only those ids. */
export function applyResults(
  session: CaptureSession,
  results: Record<string, ViewportResult>,
  failures: Record<string, string>,
  cancelled: string[] = [],
): CaptureSession {
  const next: CaptureSession = {
    ...session,
    viewports: session.viewports.map((v) => ({ ...v })),
    results: { ...session.results },
  };
  for (const viewport of next.viewports) {
    if (results[viewport.id]) {
      next.results[viewport.id] = results[viewport.id];
      const { meta, variants } = results[viewport.id].capture;
      const all = [meta, ...(variants ?? []).map((v) => v.meta)];
      viewport.state = all.some(
        (m) =>
          m?.status === "truncated" ||
          m?.captureCompleteness?.truncated ||
          m?.truncation,
      )
        ? "truncated"
        : all.some(
              (m) =>
                m?.status === "partial" ||
                m?.captureCompleteness?.complete === false ||
                m?.textIntegrity?.settledTimedOut,
            )
          ? "partial"
          : "captured";
      viewport.measured = results[viewport.id].measured;
      viewport.method = results[viewport.id].method;
      delete viewport.reason;
      continue;
    }
    if (failures[viewport.id] || cancelled.includes(viewport.id))
      delete next.results[viewport.id];
    if (failures[viewport.id]) {
      viewport.state = "failed";
      viewport.reason = failures[viewport.id];
      continue;
    }
    if (cancelled.includes(viewport.id)) viewport.state = "cancelled";
  }
  return next;
}

export function capturedCount(session: CaptureSession): number {
  return session.viewports.filter(
    (v) => v.state === "captured" && session.results[v.id],
  ).length;
}

export function failedViewports(session: CaptureSession): SessionViewport[] {
  return session.viewports.filter((v) => v.state === "failed");
}

/** Rebuild the clipboard bundle from the session, in the original order. */
export function sessionBundle(session: CaptureSession): string | null {
  const ordered = session.viewports
    .map((v) => ({ viewport: v, result: session.results[v.id] }))
    .filter((entry) => entry.result);
  if (!ordered.length) return null;
  const warnings = session.restoration ? [session.restoration] : [];
  const raw = bundleCaptures(
    ordered.map(({ viewport, result }) => ({
      label: viewport.label,
      capture: {
        ...result.capture,
        meta: { ...result.capture.meta, viewportId: viewport.id },
        warnings: [...result.capture.warnings, ...warnings],
      },
    })),
    session.config.sessionId,
  );
  const missing = session.viewports.length - ordered.length;
  if (!missing) return raw;
  const bundle = JSON.parse(raw.slice(prefix.length)) as Capture;
  const reason = `${missing} requested viewport(s) unavailable.`;
  bundle.warnings.push(reason);
  const truncated = bundle.meta?.status === "truncated";
  bundle.meta = {
    ...bundle.meta,
    status: truncated ? "truncated" : "partial",
    captureCompleteness: {
      complete: false,
      truncated,
      reasons: [
        reason,
        ...(bundle.meta?.captureCompleteness?.reasons ?? []),
      ].slice(0, 32),
    },
  };
  return prefix + JSON.stringify(bundle);
}

/** Human-readable state list, used by the picker and by job reports. */
export function sessionLines(session: CaptureSession): string[] {
  return session.viewports.map((v) => {
    const size = v.resolved
      ? `${v.resolved.width}×${v.resolved.height}`
      : "current";
    const measured = v.measured
      ? ` measured ${v.measured.width}×${v.measured.height}`
      : "";
    const method = v.method ? ` · ${v.method}` : "";
    const reason = v.reason ? ` · ${v.reason}` : "";
    return `${v.state.toUpperCase()} ${v.label} (${size})${measured}${method}${reason}`;
  });
}

/** The payload is only valid when every captured viewport is in it exactly once. */
export function bundleContainsSession(
  raw: string,
  session: CaptureSession,
): boolean {
  if (!raw.startsWith(prefix)) return false;
  try {
    const parsed = JSON.parse(raw.slice(prefix.length)) as Capture;
    const expected = session.viewports.filter((v) => session.results[v.id]);
    if (expected.length === 1)
      return (
        parsed.meta?.captureId ===
        session.results[expected[0].id]?.capture.meta?.captureId
      );
    const variants = parsed.variants ?? [];
    if (variants.length !== expected.length) return false;
    return expected.every((viewport, index) => {
      const capture = session.results[viewport.id].capture;
      return variants[index]?.meta?.captureId === capture.meta?.captureId;
    });
  } catch {
    return false;
  }
}

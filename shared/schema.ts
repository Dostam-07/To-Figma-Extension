import { z } from "zod";
import { sanitizeSvgText } from "./svg.ts";
import { prefix } from "./transfer.ts";

// The extension and plugin use restrictive script policies.
z.config({ jitless: true });

export const MAX_RAW_CAPTURE_CHARS = 128 * 1024 * 1024;
export const MAX_TREE_DEPTH = 256;

const number = z.number().finite();
const size = number.nonnegative();
const alpha = size.max(1);
const color = z.object({ r: alpha, g: alpha, b: alpha, a: alpha });
const edges = z.tuple([size, size, size, size]);
// CSS margins may be negative (for example margin-inline: -4px), so they use
// their own signed tuple instead of the non-negative edges used for padding.
const offset = number.min(-1_000_000).max(1_000_000);
const margins = z.tuple([offset, offset, offset, offset]);
const box = z.object({
  x: number,
  y: number,
  w: number.positive(),
  h: number.positive(),
});
const shadow = z.object({
  color,
  x: number,
  y: number,
  blur: size,
  spread: number,
  inset: z.boolean(),
});
const gradient = z.object({
  angle: number,
  type: z.enum(["linear", "radial", "conic"]).optional(),
  shape: z.enum(["circle", "ellipse"]).optional(),
  size: z.string().optional(),
  position: z.string().optional(),
  radial: z.object({
    cx: number.min(-1000).max(1000),
    cy: number.min(-1000).max(1000),
    rx: number.min(0.000001).max(1000),
    ry: number.min(0.000001).max(1000),
  }).optional(),
  conic: z.object({
    cx: number.min(-1000).max(1000),
    cy: number.min(-1000).max(1000),
  }).optional(),
  stops: z
    .array(z.object({ position: alpha, color }))
    .min(2)
    .max(16),
});
const textStyle = z.object({
  family: z.string(),
  localFonts: z.array(z.string().min(1).max(128)).max(4).optional(),
  weight: number,
  italic: z.boolean(),
  size: number.positive(),
  line: number.positive(),
  tracking: number,
  color,
  decoration: z.enum(["UNDERLINE", "STRIKETHROUGH"]).optional(),
  textCase: z.enum(["UPPER", "LOWER"]).optional(),
  href: z
    .string()
    .max(4096)
    .regex(/^https?:\/\//)
    .optional(),
});
const textRun = textStyle.extend({
  start: size.int(),
  end: size.int(),
  // Per-run line height for precise typography control
  line: number.positive().optional(),
});
const text = textStyle
  .extend({
    value: z.string(),
    align: z.enum(["left", "center", "right", "justify"]),
    runs: z.array(textRun).max(2048).optional(),
    metrics: z
      .object({
        owner: z.string().max(96).optional(),
        segments: size.int().positive(),
        rects: z.array(box).max(2048),
        content: box,
        direction: z.enum(["ltr", "rtl"]),
        whiteSpace: z.string().max(64),
        wordSpacing: number,
        wordBreak: z.string().max(64),
        overflowWrap: z.string().max(64),
        writingMode: z.string().max(64),
        sizing: z.enum(["wrap", "intrinsic", "clipped"]),
      })
      .optional(),
  })
  .superRefine(({ value, runs }, ctx) => {
    let end = 0;
    for (const run of runs ?? []) {
      if (run.start !== end || run.end <= run.start || run.end > value.length) {
        ctx.addIssue({
          code: "custom",
          message: "Invalid or overlapping text range",
        });
        return;
      }
      end = run.end;
    }
    if (runs?.length && end !== value.length)
      ctx.addIssue({ code: "custom", message: "Incomplete text ranges" });
  });
export type CapturedTextStyle = z.infer<typeof textStyle>;
const base = z.object({
  name: z.string(),
  box,
  opacity: alpha,
  paint: color,
  radii: edges,
  stroke: z.object({ width: size, color }),
  borderWidths: edges.optional(),
  borderStyle: z.enum(["solid", "dashed", "dotted", "other"]).optional(),
  gradient: gradient.optional(),
  gradientUnderlays: z.array(gradient).max(15).optional(),
  zIndex: number.optional(),
  shadows: z.array(shadow),
  background: z
    .object({
      asset: z.number().int().nonnegative().optional(),
      svg: z.string().min(1).optional(),
      fit: z.enum(["cover", "contain"]),
    })
    .refine((bg) => bg.asset !== undefined || bg.svg !== undefined, {
      message: "Background needs an asset or SVG markup",
    })
    .optional(),
  clip: z.boolean(),
  floating: z.boolean(),
  grow: z.boolean(),
  widthPolicy: z.enum(["auto", "relative", "fixed"]).optional(),
  heightPolicy: z.enum(["auto", "relative", "fixed"]).optional(),
  role: z
    .enum(["action", "heading", "paragraph", "label", "skeleton"])
    .optional(),
  justify: z.enum(["start", "end", "between", "center"]).optional(),
  align: z.enum(["start", "center", "end"]).optional(),
  flow: z.enum(["row", "column", "infer", "free"]),
  documentFlow: z.literal(true).optional(),
  padding: edges,
  margin: margins.optional(),
  positioning: z
    .enum(["static", "relative", "absolute", "fixed", "sticky"])
    .optional(),
  identity: z.string().max(160).optional(),
  scroll: z
    .object({
      x: number,
      y: number,
      width: size,
      height: size,
      horizontal: z.boolean(),
      vertical: z.boolean(),
      totalWidth: size.optional(),
      totalHeight: size.optional(),
      virtualized: z.boolean().optional(),
      mountedRange: z
        .object({
          x: z.number(),
          y: z.number(),
          width: z.number(),
          height: z.number(),
        })
        .optional(),
      overflowX: z.string().max(48).optional(),
      overflowY: z.string().max(48).optional(),
      snapType: z.string().max(96).optional(),
      position: z
        .enum(["static", "relative", "absolute", "fixed", "sticky"])
        .optional(),
      itemIdentities: z.array(z.string().max(160)).max(512).optional(),
      traversal: z
        .object({
          steps: size.int(),
          discovered: size.int(),
          retained: size.int().optional(),
          durationMs: size,
          truncated: z.boolean().optional(),
          restored: z.boolean().optional(),
          lazyLoaded: size.int().optional(),
        })
        .optional(),
    })
    .optional(),
  flexWrap: z.enum(["nowrap", "wrap", "wrap-reverse"]).optional(),
  rowGap: size.optional(),
  columnGap: size.optional(),
  flexDirection: z
    .enum(["row", "row-reverse", "column", "column-reverse"])
    .optional(),
  gridAutoFlow: z
    .enum(["row", "column", "dense", "row dense", "column dense"])
    .optional(),
  gridAutoRows: z.string().optional(),
  gridAutoColumns: z.string().optional(),
  gridTemplateColumns: z.string().optional(),
  gridTemplateRows: z.string().optional(),
  gridColumn: z.string().optional(),
  gridRow: z.string().optional(),
  isTable: z.boolean().optional(),
  tableRows: z.number().optional(),
  tableColumns: z.number().optional(),
  interactiveState: z
    .enum([
      "normal",
      "hover",
      "focus",
      "active",
      "pressed",
      "selected",
      "expanded",
      "collapsed",
      "open",
      "closed",
      "disabled",
    ])
    .optional(),
  map: z
    .object({
      provider: z.enum([
        "leaflet",
        "maplibre",
        "mapbox",
        "google",
        "arcgis",
        "bing",
        "here",
        "openstreetmap",
        "generic",
      ]),
      role: z.enum([
        "container",
        "surface",
        "tile",
        "vector",
        "marker",
        "control",
        "search",
        "legend",
        "popup",
        "attribution",
        "label",
      ]),
      state: z
        .object({
          center: z.tuple([number, number]).optional(),
          zoom: number.optional(),
          bounds: z.tuple([number, number, number, number]).optional(),
          marker: z.tuple([number, number]).optional(),
          layer: z.string().max(40).optional(),
        })
        .optional(),
    })
    .optional(),
  containerName: z.string().optional(),
  inShadowDom: z.boolean().optional(),
  shadowHostTag: z.string().optional(),
  isIframe: z.boolean().optional(),
  iframeSrc: z.string().optional(),
  iframeSameOrigin: z.boolean().optional(),
  containerType: z.string().optional(),
  wrapperScore: z.number().optional(),
  /** Flow distance removed from a synthetic ScrollTrigger pin spacer. */
  pinSpacerRemoved: z.number().nonnegative().optional(),
});
const leaf = z.discriminatedUnion("kind", [
  base.extend({ kind: z.literal("text"), text }),
  base.extend({
    kind: z.literal("image"),
    asset: z.number().int().nonnegative().nullable(),
    fit: z.enum(["cover", "contain"]),
  }),
  base.extend({
    kind: z.literal("svg"),
    svg: z.string().min(1),
  }),
  base.extend({ kind: z.literal("frame") }),
]);
export type Color = z.infer<typeof color>;
export type Box = z.infer<typeof box>;
export type Gradient = z.infer<typeof gradient>;
export type Layer = z.infer<typeof leaf> & { children: Layer[] };
const layer: z.ZodType<Layer> = z.lazy(() =>
  leaf.and(z.object({ children: z.array(layer) })),
);

const prototypeInteraction = z.object({
  trigger: z.object({
    type: z.enum([
      "ON_CLICK",
      "ON_DRAG",
      "ON_HOVER",
      "ON_PRESS",
      "MOUSE_ENTER",
      "MOUSE_LEAVE",
      "MOUSE_DOWN",
      "MOUSE_UP",
      "AFTER_TIMEOUT",
      "ON_FOCUS",
      "SCROLL",
    ]),
    delayMs: size.max(10000).optional(),
  }),
  action: z.object({
    type: z.enum([
      "SCROLL_TO",
      "NAVIGATE",
      "OPEN_OVERLAY",
      "CLOSE_OVERLAY",
      "SWAP_OVERLAY",
      "BACK",
      "CHANGE_TO",
      "STATE_CHANGE",
    ]),
    destinationId: z.string().optional(),
    navigation: z
      .enum(["NAVIGATE", "SWAP", "PUSH", "OVERLAY", "SCROLL_TO", "CHANGE_TO"])
      .optional(),
    scrollBehavior: z.enum(["INSTANT", "AUTO"]).optional(),
    targetLayerPath: z
      .array(z.number().int().min(0).max(4096))
      .max(64)
      .optional(),
    inferred: z.boolean().optional(),
  }),
});
export type PrototypeInteraction = z.infer<typeof prototypeInteraction>;

const cssToken = z.object({
  name: z.string().min(1).max(120),
  value: z.string().min(1).max(200),
  kind: z.enum(["color", "number", "other"]),
  mode: z.enum(["light", "dark", "custom"]).optional(),
});

const truncationInfo = z.object({
  nodesOmitted: size.optional(),
  scrollClamped: z.boolean().optional(),
  imagesDownscaled: size.optional(),
  inaccessibleFrames: size.optional(),
  reasons: z.array(z.string()).max(32).optional(),
});

const textIntegrity = z.object({
  domNonEmptyTextNodes: size.int(),
  domVisibleTextNodes: size.int(),
  capturedTextLayers: size.int(),
  skipped: z.object({
    opacity0: size.int(),
    visibilityHidden: size.int(),
    displayNone: size.int(),
    contentVisibilityHidden: size.int(),
    clipped: size.int(),
    privateField: size.int(),
    textSecurity: size.int(),
    transparentFill: size.int(),
    emptyRect: size.int(),
    nodeLimit: size.int(),
  }),
  settled: z.boolean().optional(),
  settledTimedOut: z.boolean().optional(),
  requestedFonts: z.array(z.string().max(120)).max(64).optional(),
  skeletonsDetected: size.int().optional(),
});

const meta = z
  .object({
    viewportId: z.string().max(128).optional(),
    captureId: z.string().min(1).max(128).optional(),
    requestId: z.string().min(1).max(128).optional(),
    routeKey: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    resolved: z.object({ width: size, height: size }).optional(),
    requested: z.object({ width: size, height: size }).optional(),
    captureType: z.enum(["live-tab", "live-iframe", "static"]).optional(),
    devicePixelRatio: number.positive().optional(),
    zoom: number.positive().optional(),
    sourceUrl: z.string().max(512).optional(),
    viewport: z.object({ width: size, height: size }).optional(),
    capturedAt: z.string().max(64).optional(),
    scope: z.enum(["selection", "multi", "full", "visible"]).optional(),
    options: z
      .object({
        fullPage: z.boolean().optional(),
        includeHiddenOpacity0: z.boolean().optional(),
        nestedScrollables: z.boolean().optional(),
        includeScrollable: z.boolean().optional(),
        includeHorizontalScrollables: z.boolean().optional(),
        includeVerticalScrollables: z.boolean().optional(),
        loadLazyContent: z.boolean().optional(),
        depth: z.enum(["quick", "deep"]).optional(),
        deepCapture: z.boolean().optional(),
        recordInteractions: z.boolean().optional(),
        generatePrototype: z.boolean().optional(),
        generateDesignSystem: z.boolean().optional(),
        extractComponents: z.boolean().optional(),
        preserveScroll: z.boolean().optional(),
        maxNodes: size.optional(),
        maxScrollExtent: size.optional(),
        maxImageDimension: size.optional(),
        maxScrollSteps: size.optional(),
        maxScrollDurationMs: size.optional(),
        maxScrollItems: size.optional(),
      })
      .optional(),
    theme: z.enum(["light", "dark", "custom"]).optional(),
    status: z.enum(["complete", "partial", "truncated"]).optional(),
    captureCompleteness: z
      .object({
        complete: z.boolean(),
        truncated: z.boolean().optional(),
        reasons: z.array(z.string().max(300)).max(32).optional(),
      })
      .optional(),
    truncation: truncationInfo.optional(),
    textIntegrity: textIntegrity.optional(),
    breakpoints: z.array(size).optional(),
    selectionCount: z.number().int().positive().optional(),
    mode: z.enum(["quick", "full", "multi"]).optional(),
    cssTokens: z.array(cssToken).max(256).optional(),
    cssTokenModes: z
      .array(
        z.object({
          mode: z.enum(["light", "dark", "custom"]),
          tokens: z.array(cssToken).max(256),
          viewport: z.object({ width: size, height: size }),
        }),
      )
      .max(8)
      .optional(),
    containerQueries: z
      .array(
        z.object({
          name: z.string().max(120).optional(),
          condition: z.string().max(500).optional(),
        }),
      )
      .max(32)
      .optional(),
  })
  .optional();

const variant = z.object({
  label: z.string(),
  viewport: z.object({ width: size, height: size }),
  root: layer,
  meta: meta.optional(),
  kind: z
    .enum(["viewport", "interaction", "component-state", "map-state"])
    .optional(),
  baseVariant: z.number().int().min(0).max(64).optional(),
  state: z.string().max(80).optional(),
  observed: z.boolean().optional(),
  inferred: z.boolean().optional(),
  interactionId: z.string().max(80).optional(),
});

const mapInteraction = z.object({
  variant: z.number().int().min(0).max(64),
  fromVariant: z.number().int().min(0).max(64).optional(),
  layerPath: z.array(z.number().int().min(0).max(4096)).max(64),
  svgPath: z.array(z.number().int().min(0).max(4096)).max(32).optional(),
  trigger: z.enum([
    "ON_CLICK",
    "ON_HOVER",
    "ON_PRESS",
    "ON_DRAG",
    "MOUSE_ENTER",
    "MOUSE_LEAVE",
    "AFTER_TIMEOUT",
    "ON_FOCUS",
    "SCROLL",
  ]),
  action: z
    .enum([
      "NAVIGATE",
      "STATE_CHANGE",
      "OPEN_OVERLAY",
      "CLOSE_OVERLAY",
      "SCROLL_TO",
      "CHANGE_TO",
    ])
    .optional(),
  state: z.string().max(80).optional(),
  label: z.string().max(160).optional(),
  observed: z.boolean().optional(),
  inferred: z.boolean().optional(),
  delayMs: size.max(10000).optional(),
  scrollAxis: z.enum(["x", "y"]).optional(),
});

const capture = z.object({
  version: z.literal(1),
  root: layer,
  warnings: z.array(z.string()),
  // Embedded image assets travel as PNG or JPEG base64 (opaque photos use JPEG
  // to keep memory and transfer size bounded).
  assets: z.array(z.string().regex(/^(?:iVBORw0KGgo|\/9j\/)[A-Za-z0-9+/]*={0,2}$/)),
  meta,
  variants: z.array(variant).optional(),
  interactions: z.array(mapInteraction).max(32).optional(),
});
export type Capture = z.infer<typeof capture>;
export type CaptureMeta = NonNullable<Capture["meta"]>;

/** Strip credentials, query strings, fragments, and filesystem paths from source URLs without browser globals. */
export function sanitizeSourceUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const noQuery = trimmed.split(/[?#]/)[0];
  if (/^file:\/\//i.test(noQuery)) {
    const segs = noQuery.slice(7).split("/").filter(Boolean);
    const fileName = segs[segs.length - 1] || "local.html";
    return `file://local-file/${fileName}`;
  }
  const m =
    /^(https?):\/\/(?:[^/@]+@)?(\[[^\]]+\]|[^/:]+)(?::(\d+))?(\/.*)?$/i.exec(
      noQuery,
    );
  if (!m) return "";
  const proto = m[1].toLowerCase();
  const host = m[2].toLowerCase();
  const port = m[3] ? `:${m[3]}` : "";
  const path = (m[4] || "/").replace(/\/+$/, "") || "/";
  return `${proto}://${host}${port}${path}`;
}

/** Check JSON nesting depth cleanly without risking JS call-stack overflow. */
function validateDepthIterative(roots: Layer[], maxDepth: number) {
  const stack: Array<{ node: Layer; depth: number }> = [];
  for (const r of roots) stack.push({ node: r, depth: 1 });
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (depth > maxDepth) {
      throw Error(`Layer tree exceeds maximum depth of ${maxDepth}.`);
    }
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push({ node: node.children[i], depth: depth + 1 });
    }
  }
}

export function unpack(raw: string): Capture {
  if (typeof raw !== "string" || !raw.startsWith(prefix)) {
    throw Error("Paste a To Figma v1 capture.");
  }
  if (raw.length > MAX_RAW_CAPTURE_CHARS) {
    throw Error(
      `Capture payload (${(raw.length / (1024 * 1024)).toFixed(1)} MB) exceeds safety limit.`,
    );
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw.slice(prefix.length));
  } catch {
    throw Error("Invalid or incomplete v1 capture. Copy the element again.");
  }
  const parsed = capture.safeParse(parsedJson);
  if (!parsed.success) {
    const locations = parsed.error.issues.slice(0, 4).map((issue) => {
      const path = issue.path.map((part) => String(part)).join(".");
      return (path || "capture") + " (" + issue.code + ")";
    });
    throw Error(
      "Invalid or incomplete v1 capture. Schema at " +
        locations.join(", ") +
        ".",
    );
  }
  const data = parsed.data;
  const allRoots = [data.root, ...(data.variants?.map((v) => v.root) ?? [])];
  validateDepthIterative(allRoots, MAX_TREE_DEPTH);

  const stack = [...allRoots];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.kind !== "frame" && node.children.length) {
      throw Error("Invalid leaf node.");
    }
    if (
      node.kind === "image" &&
      node.asset !== null &&
      !data.assets[node.asset]
    ) {
      throw Error("Missing image data.");
    }
    if (
      node.background &&
      node.background.asset !== undefined &&
      !data.assets[node.background.asset]
    ) {
      throw Error("Missing background image data.");
    }
    if (node.kind === "svg") {
      const checked = sanitizeSvgText(node.svg);
      if (!checked.ok) {
        throw Error(
          `Unsafe or invalid SVG in capture payload: ${checked.reason}`,
        );
      }
      node.svg = checked.svg;
    }
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push(node.children[i]);
    }
  }
  return data;
}

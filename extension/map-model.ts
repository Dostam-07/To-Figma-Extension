const providers = [
  "leaflet",
  "maplibre",
  "mapbox",
  "google",
  "arcgis",
  "bing",
  "here",
  "openstreetmap",
  "generic",
] as const;
export type MapProvider = (typeof providers)[number];

const roles = [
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
] as const;
export type MapRole = (typeof roles)[number];

export type MapState = {
  center?: [number, number];
  zoom?: number;
  bounds?: [number, number, number, number];
  marker?: [number, number];
  layer?: string;
};

export type MapInfo = {
  provider: MapProvider;
  role: MapRole;
  state?: MapState;
};

function providerFromText(text: string): MapProvider | undefined {
  if (/maplibre/i.test(text)) return "maplibre";
  if (/mapbox/i.test(text)) return "mapbox";
  if (/arcgis|esri/i.test(text)) return "arcgis";
  if (/openstreetmap\.org\/export\/embed|openstreetmap/i.test(text))
    return "openstreetmap";
  if (/leaflet/i.test(text)) return "leaflet";
  if (/google\.com\/maps|maps\.google\.|gm-style/i.test(text)) return "google";
  if (/bing\.com\/maps|embedmap|bing maps/i.test(text)) return "bing";
  if (/here\.com|wego\.here|here maps/i.test(text)) return "here";
  return;
}

/** Attributes only, never provider-specific styling alone where a generic cue exists. */
function providerOf(el: Element, url?: string): MapProvider | undefined {
  const attr = ["class", "id", "aria-label", "title", "name", "data-testid", "src"]
    .map((name) => el.getAttribute(name) ?? "")
    .join(" ");
  const direct = providerFromText(attr);
  if (direct) return direct;
  if (el.localName === "iframe") {
    const src = (el as HTMLIFrameElement).src ?? "";
    if (/openstreetmap\.org\/export\/embed/.test(src)) return "openstreetmap";
    const fromSrc = providerFromText(src);
    if (fromSrc) return fromSrc;
    if (/(?:^|[^a-z])map(?:s)?(?:[^a-z]|$)/i.test(attr)) return "generic";
    return;
  }
  if (el.localName === "canvas" || el.localName === "img") {
    const parent = el.parentElement;
    const mapped = parent ? providerOf(parent, url) : undefined;
    if (mapped) return mapped;
  }
  if (url) {
    const fromUrl = providerFromText(url);
    if (fromUrl) return fromUrl;
  }
  const generic = attr.toLowerCase();
  if (
    /(?:^|[^a-z])(?:maps?|gm-style|esri-view|leaflet|mapboxgl|maplibregl)(?:[^a-z]|$)/.test(
      generic,
    ) ||
    /role="?application/.test(attr)
  )
    return "generic";
  return;
}

function isContainer(el: Element): boolean {
  if (el.localName === "iframe") return isMapFrame(el as HTMLIFrameElement);
  if (el.localName === "canvas" || el.localName === "a" || el.localName === "button")
    return false;
  const names = (el.getAttribute("class") ?? "") + " " + (el.getAttribute("id") ?? "") +
    " " + (el.getAttribute("data-testid") ?? "");
  if (
    /(?:^|[^a-z])(?:leaflet-container|maplibregl-map|mapboxgl-map|esri-view|gm-style|embedmap|map-container|map-view|mapview|google-maps|interactive-map)(?:[^a-z]|$)/i.test(
      names,
    )
  )
    return true;
  if (
    el.getAttribute("role") === "application" &&
    /^\s*(?:use arrow keys to pan the )?map(?![a-z])/i.test(
      (el.getAttribute("aria-label") ?? "") + " " + (el.getAttribute("title") ?? ""),
    )
  )
    return true;
  return false;
}

function isMapFrame(frame: HTMLIFrameElement) {
  const labels = ["title", "aria-label", "name", "id", "class", "src"]
    .map((attribute) => frame.getAttribute(attribute) ?? "")
    .join(" ");
  return /(?:^|[^a-z])(?:maps?|mapbox|maplibre|leaflet|openstreetmap|arcgis|gismaps|herewego|waze)(?:[^a-z]|$)/i.test(
    labels,
  );
}

function numberTuple(value: string, separator: string): number[] | undefined {
  const parts = value.split(separator).map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return;
  return parts;
}

/** Read only state the page exposes in attributes, permalinks or an embed URL. */
export function parseMapState(url: string): MapState | undefined {
  if (!url) return;
  const state: MapState = {};
  let parsed: URL | undefined;
  try {
    parsed = new URL(url, "https://example.invalid/");
  } catch {
    parsed = undefined;
  }
  const query = parsed?.searchParams;
  const bbox = query?.get("bbox");
  if (bbox) {
    const values = numberTuple(bbox, ",");
    if (values?.length === 4) state.bounds = values as [number, number, number, number];
  }
  const marker = query?.get("marker");
  if (marker) {
    const values = numberTuple(marker, ",");
    if (values?.length === 2) state.marker = values as [number, number];
  }
  const layer = query?.get("layer");
  if (layer && /^[a-z0-9 _-]{1,40}$/i.test(layer)) state.layer = layer;
  const hash = parsed?.hash ?? "";
  const osm = /^#map=(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(hash);
  if (osm) {
    state.zoom = Number(osm[1]);
    state.center = [Number(osm[2]), Number(osm[3])];
  }
  const google = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)z/.exec(
    parsed?.pathname + (parsed?.search ?? "") + hash,
  );
  if (google) {
    state.center = [Number(google[1]), Number(google[2])];
    state.zoom = Number(google[3]);
  }
  const mapbox = /^#(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(hash);
  if (mapbox && !osm) {
    state.zoom = Number(mapbox[1]);
    state.center = [Number(mapbox[2]), Number(mapbox[3])];
  }
  return Object.keys(state).length ? state : undefined;
}

/** The closest element that represents a map container (or a map iframe). */
export function mapContainerOf(el: Element, win: Window): Element | undefined {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (providerOf(node, win.location.href) && isContainer(node)) return node;
    if (node === win.document.body || node === win.document.documentElement) break;
  }
  return;
}

function classText(el: Element) {
  return (el.getAttribute("class") ?? "") + " " + (el.getAttribute("id") ?? "");
}

/** Semantic role from generic accessible cues first, then provider conventions. */
export function mapRoleOf(
  el: Element,
  container: Element,
  provider: MapProvider,
): MapRole | undefined {
  if (el === container) return "container";
  const cls = classText(el).toLowerCase();
  const aria = (
    (el.getAttribute("aria-label") ?? "") +
    " " +
    (el.getAttribute("title") ?? "")
  ).toLowerCase();
  const tag = el.localName;
  const inSvg = !!el.closest("svg");
  if (inSvg) {
    if (["svg", "path", "polyline", "polygon", "circle", "ellipse", "line", "rect", "g"].includes(tag))
      return "vector";
  }
  if (tag === "canvas") return "surface";
  if (el.matches("input[type=search], input[type=text], [role=search], textarea"))
    return "search";
  if (/(?:^|[-_ ])(search|geocoder?)(?:[-_ ]|$)/.test(cls) || /search/.test(aria))
    return "search";
  const parentCls = el.parentElement ? classText(el.parentElement).toLowerCase() : "";
  const parentAria = el.parentElement
    ? ((el.parentElement.getAttribute("aria-label") ?? "") + " " +
        (el.parentElement.getAttribute("title") ?? "")).toLowerCase()
    : "";
  const popupClass = (text: string) =>
    /(?:^|[\s_-])(popup|infowindow|info-window|gm-style-iw)(?:$|[\s_-])/.test(text) &&
    !/popup-(pane|content|tip|close)/.test(text) &&
    !/(infowindow|info-window)-(content|tip|close)/.test(text);
  if (popupClass(cls)) return "popup";
  if (el.getAttribute("role") === "dialog" && container.contains(el) && !popupClass(parentCls))
    return "popup";
  if (/attribution|attrib/.test(parentCls) || /attribution/.test(parentAria)) return;
  if (/attribution|attrib/.test(cls) || /attribution/.test(aria)) return "attribution";
  if ((el.getAttribute("href") ?? "").match(/openstreetmap\.org\/copyright|mapbox\.com\/about\/maps|mapbox\.com\/attribution|here\.com\/legal/i) || (el.querySelector?.("a[href*='openstreetmap.org/copyright']") && el.querySelectorAll("a").length <= 2))
    return "attribution";
  if (/legend/.test(cls) || /legend/.test(aria)) return "legend";
  if (/marker|pin/.test(cls) || /marker|pin|station|location/.test(aria))
    return "marker";
  if (
    tag === "button" ||
    el.getAttribute("role") === "button" ||
    /control|ctrl|esri-ui/.test(cls) ||
    /zoom|pan|layers|locate|compass|fullscreen|street view|3d|scale/.test(aria)
  ) {
    if (/marker|pin/.test(cls)) return "marker";
    return "control";
  }
  if (/leaflet-tile|maplibregl-tile|mapboxgl-tile|tile/.test(cls)) return "tile";
  if (provider === "arcgis" && /esri-view|esri-ui/.test(cls)) return "control";
  return;
}

export function mapInfoOf(
  el: Element,
  win: Window,
  forcedRole?: MapRole,
): MapInfo | undefined {
  const container = mapContainerOf(el, win);
  if (!container) return;
  const provider = providerOf(container, win.location.href) ?? "generic";
  let role = forcedRole ?? mapRoleOf(el, container, provider);
  if (!role) return;
  let state: MapState | undefined;
  if (el === container) {
    state = parseMapState(
      container.localName === "iframe"
        ? (container as HTMLIFrameElement).src
        : win.location.href,
    );
    if (container.localName !== "iframe") {
      for (const link of Array.from(container.querySelectorAll("a[href]"))) {
        const parsed = parseMapState(link.getAttribute("href") ?? "");
        if (parsed) {
          state = { ...parsed, ...state };
          break;
        }
      }
    }
  }
  return state ? { provider, role, state } : { provider, role };
}

export type MapSummary = {
  provider: MapProvider;
  role: MapRole;
  state?: MapState;
  markers: number;
  controls: number;
  popups: number;
  labels: number;
  vectors: number;
  tiles: number;
  surfaces: number;
  other: number;
};

/** Count native overlays and raster surfaces under each tagged map container. */
export function summarizeMaps(root: {
  map?: MapInfo;
  children: any[];
}): MapSummary[] {
  const result: MapSummary[] = [];
  const visit = (layer: any, current?: MapSummary) => {
    let summary = current;
    if (layer.map?.role === "container") {
      summary = {
        provider: layer.map.provider,
        role: "container",
        state: layer.map.state,
        markers: 0,
        controls: 0,
        popups: 0,
        labels: 0,
        vectors: 0,
        tiles: 0,
        surfaces: 0,
        other: 0,
      };
      result.push(summary);
    } else if (summary && layer.map?.role) {
      const role = layer.map.role as MapRole;
      if (role === "marker") summary.markers++;
      else if (role === "control") summary.controls++;
      else if (role === "popup") summary.popups++;
      else if (role === "label") summary.labels++;
      else if (role === "vector") summary.vectors++;
      else if (role === "tile") summary.tiles++;
      else if (role === "surface") summary.surfaces++;
      else summary.other++;
    }
    for (const child of layer.children ?? []) visit(child, summary);
  };
  visit(root);
  return result;
}

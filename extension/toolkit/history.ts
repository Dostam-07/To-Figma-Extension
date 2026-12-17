export interface CaptureHistoryEntry {
  id: string;
  title: string;
  url: string;
  capturedAt: string;
  viewport: { width: number; height: number };
  layers: number;
  texts: number;
  favorite: boolean;
  bundle: string;
}

export interface ShortcutConfig {
  select: string;
  inspect: string;
  measure: string;
  colors: string;
  quickCopy: string;
  copyBundle: string;
}

export const DEFAULT_SHORTCUTS: ShortcutConfig = {
  select: "v",
  inspect: "i",
  measure: "m",
  colors: "c",
  quickCopy: "q",
  copyBundle: "b",
};

const HISTORY_KEY = "toFigmaCaptureHistory";
const ONBOARD_KEY = "toFigmaOnboarded";
const SHORTCUT_KEY = "toFigmaShortcuts";
const MAX_HISTORY_ITEMS = 12;
const MAX_ENTRY_CHARS = 900_000;

function hasLocalStorage(): boolean {
  return typeof chrome !== "undefined" && !!chrome.storage?.local;
}

export async function loadHistory(): Promise<CaptureHistoryEntry[]> {
  if (!hasLocalStorage()) return [];
  try {
    const data = await chrome.storage.local.get(HISTORY_KEY);
    const list = data?.[HISTORY_KEY];
    return Array.isArray(list) ? (list as CaptureHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export async function saveHistoryEntry(
  entry: Omit<CaptureHistoryEntry, "id" | "capturedAt" | "favorite">,
): Promise<CaptureHistoryEntry[]> {
  const clean: CaptureHistoryEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    capturedAt: new Date().toISOString(),
    favorite: false,
    // Cap stored bundle size per entry so local storage stays fast & within quota.
    bundle: entry.bundle.length <= MAX_ENTRY_CHARS ? entry.bundle : "",
  };
  const existing = await loadHistory();
  const favorites = existing.filter((e) => e.favorite);
  const regular = existing.filter((e) => !e.favorite);
  const next = [clean, ...favorites, ...regular].slice(0, MAX_HISTORY_ITEMS);
  if (hasLocalStorage()) {
    try {
      await chrome.storage.local.set({ [HISTORY_KEY]: next });
    } catch {
      // Storage quota exceeded: keep favorites and latest entry only.
      const trimmed = [clean, ...favorites.slice(0, 3)];
      await chrome.storage.local.set({ [HISTORY_KEY]: trimmed }).catch(() => {});
      return trimmed;
    }
  }
  return next;
}

export async function toggleHistoryFavorite(id: string): Promise<CaptureHistoryEntry[]> {
  const list = await loadHistory();
  const next = list.map((item) =>
    item.id === id ? { ...item, favorite: !item.favorite } : item,
  );
  if (hasLocalStorage()) {
    await chrome.storage.local.set({ [HISTORY_KEY]: next }).catch(() => {});
  }
  return next;
}

export async function deleteHistoryEntry(id: string): Promise<CaptureHistoryEntry[]> {
  const next = (await loadHistory()).filter((item) => item.id !== id);
  if (hasLocalStorage()) {
    await chrome.storage.local.set({ [HISTORY_KEY]: next }).catch(() => {});
  }
  return next;
}

export async function clearNonFavoriteHistory(): Promise<CaptureHistoryEntry[]> {
  const next = (await loadHistory()).filter((item) => item.favorite);
  if (hasLocalStorage()) {
    await chrome.storage.local.set({ [HISTORY_KEY]: next }).catch(() => {});
  }
  return next;
}

export async function loadOnboardingSeen(): Promise<boolean> {
  if (!hasLocalStorage()) return true;
  try {
    const data = await chrome.storage.local.get(ONBOARD_KEY);
    return data?.[ONBOARD_KEY] === true;
  } catch {
    return false;
  }
}

export async function markOnboardingSeen(): Promise<void> {
  if (!hasLocalStorage()) return;
  await chrome.storage.local.set({ [ONBOARD_KEY]: true }).catch(() => {});
}

export async function loadShortcuts(): Promise<ShortcutConfig> {
  if (!hasLocalStorage()) return { ...DEFAULT_SHORTCUTS };
  try {
    const data = await chrome.storage.local.get(SHORTCUT_KEY);
    const saved = data?.[SHORTCUT_KEY] as Partial<ShortcutConfig> | undefined;
    return {
      select: saved?.select || DEFAULT_SHORTCUTS.select,
      inspect: saved?.inspect || DEFAULT_SHORTCUTS.inspect,
      measure: saved?.measure || DEFAULT_SHORTCUTS.measure,
      colors: saved?.colors || DEFAULT_SHORTCUTS.colors,
      quickCopy: saved?.quickCopy || DEFAULT_SHORTCUTS.quickCopy,
      copyBundle: saved?.copyBundle || DEFAULT_SHORTCUTS.copyBundle,
    };
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export async function saveShortcuts(next: ShortcutConfig): Promise<void> {
  if (!hasLocalStorage()) return;
  await chrome.storage.local.set({ [SHORTCUT_KEY]: next }).catch(() => {});
}

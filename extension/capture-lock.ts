/**
 * One capture job may own a browser window at a time. The picker's manual job,
 * the bridge job and every tab share this lock, and each job keeps its own
 * restoration record so one job can never restore or delete another's state.
 */

const LOCK_KEY = "captureLock";
let queue = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const result = queue.then(fn);
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}
const RESTORE_PREFIX = "captureRestore:";
/** A worker that dies mid-job leaves a lock behind; after this it is recoverable. */

export type CaptureLock = {
  ownerId: string;
  sessionId: string;
  windowId: number;
  tabId: number;
  acquiredAt: number;
  heartbeat: number;
  /** Unique request identifier for this capture job */
  requestId: string;
};

export type Busy = {
  reason: "busy";
  lock: CaptureLock;
  message: string;
};

/** Capture coordinator state for request-scoped ownership */
export type CaptureCoordinator = {
  /** Active capture per window */
  activeByWindow: Map<number, CaptureLock>;
  /** Pending captures waiting for a window */
  pendingByWindow: Map<number, CaptureLock[]>;
};

const isBusy = (value: unknown): value is Busy =>
  !!value && typeof value === "object" && (value as Busy).reason === "busy";

const describe = (lock: CaptureLock) =>
  lock.sessionId
    ? `A capture is already running in this browser window (${lock.sessionId}). Finish or cancel it first.`
    : "A capture is already running in this browser window. Finish or cancel it first.";

async function locks(): Promise<CaptureLock[]> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith(LOCK_KEY + ":"))
    .map(([, v]) => v as CaptureLock);
}
export const interruptedLocks = locks;

async function writeLock(lock: CaptureLock) {
  await chrome.storage.session.set({ [LOCK_KEY + ":" + lock.windowId]: lock });
}

/** Take the window lock or report who holds it. Never steals a live lock. */
async function acquireLockInner(
  lock: Omit<CaptureLock, "acquiredAt" | "heartbeat">,
): Promise<{ ok: true } | Busy> {
  const existing = (await locks()).find((l) => l.windowId === lock.windowId);
  const now = Date.now();
  if (existing)
    return { reason: "busy", lock: existing, message: describe(existing) };
  await writeLock({ ...lock, acquiredAt: now, heartbeat: now });
  return { ok: true };
}

export const acquireLock = (
  lock: Omit<CaptureLock, "acquiredAt" | "heartbeat">,
) => exclusive(() => acquireLockInner(lock));
async function renewInner(ownerId: string, sessionId: string) {
  const existing = (await locks()).find(
    (l) => l.ownerId === ownerId && l.sessionId === sessionId,
  );
  if (
    !existing ||
    existing.ownerId !== ownerId ||
    existing.sessionId !== sessionId
  )
    return false;
  await writeLock({ ...existing, heartbeat: Date.now() });
  return true;
}

/** Release only your own lock. */
async function releaseInner(ownerId: string, sessionId: string) {
  const existing = (await locks()).find(
    (l) => l.ownerId === ownerId && l.sessionId === sessionId,
  );
  if (!existing) return true;
  if (existing.ownerId !== ownerId || existing.sessionId !== sessionId)
    return false;
  await chrome.storage.session.remove(LOCK_KEY + ":" + existing.windowId);
  return true;
}

export const renewLock = (o: string, s: string) =>
  exclusive(() => renewInner(o, s));
export const releaseLock = (o: string, s: string) =>
  exclusive(() => releaseInner(o, s));
export function lockIsBusy(value: unknown): value is Busy {
  return isBusy(value);
}

export type RestoreRecord = {
  sessionId: string;
  ownerId: string;
  channel: {
    tabId: number;
    documentId?: string;
    key: string;
    url: string;
  };
  win: chrome.windows.Window;
  normal?: chrome.windows.Window;
  metrics: {
    availableWidth: number;
    availableHeight: number;
    innerWidth: number;
    innerHeight: number;
    outerWidth: number;
    outerHeight: number;
    devicePixelRatio: number;
    key: string;
  };
  zoom: number;
  changed: boolean;
  createdAt: number;
  lastError?: string;
};

/** Request-scoped restoration record: `captureRestore:<sessionId>`. */
export async function saveRestore(record: RestoreRecord) {
  await chrome.storage.session.set({
    [RESTORE_PREFIX + record.sessionId]: record,
  });
}

export async function clearRestore(sessionId: string) {
  await chrome.storage.session.remove(RESTORE_PREFIX + sessionId);
}

/** Only removed after a verified restoration; kept (with the error) otherwise. */
export async function markRestoreError(sessionId: string, error: string) {
  const key = RESTORE_PREFIX + sessionId;
  const state = await chrome.storage.session.get(key);
  const record = state?.[key] as RestoreRecord | undefined;
  if (!record) return;
  await chrome.storage.session.set({ [key]: { ...record, lastError: error } });
}

/** Restore records left behind by an interrupted or failed job. */
export async function pendingRestoreRecords(): Promise<RestoreRecord[]> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all)
    .filter(([key]) => key.startsWith(RESTORE_PREFIX))
    .map(([, value]) => value as RestoreRecord)
    .filter((record) => !!record?.channel)
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

/** Release a lock whose owner is gone. */
export async function releaseInterruptedLock(lock: CaptureLock) {
  await releaseLock(lock.ownerId, lock.sessionId);
}

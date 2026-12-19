export function bounded<T>(
  promise: PromiseLike<T>,
  signal: AbortSignal,
  ms = 4000,
) {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      done();
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      done();
      reject(Error("Page did not settle in time"));
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise).then(
      (x) => {
        done();
        resolve(x);
      },
      (e) => {
        done();
        reject(e);
      },
    );
  });
}

const SKELETON_SELECTOR =
  '[aria-busy="true"], [class*="skeleton" i], [class*="shimmer" i], [class*="placeholder" i], [data-skeleton], [data-loading="true"]';

export type SettleOutcome = {
  settled: boolean;
  settledTimedOut: boolean;
  scrolledThrough: boolean;
};

function pauseWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(signal.reason);
    };
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Observe only the requested subtree. Asset and motion deadlines are advisory. */
export async function settleForCapture(
  win: Window,
  target: Element,
  signal: AbortSignal,
  { capMs = 1400, scrolling = false, viewportOnly = false } = {},
): Promise<SettleOutcome> {
  const start = performance.now();
  let changed = start;
  let last = "";
  let settled = false;
  const observer = new MutationObserver((records) => {
    if (
      records.some((r) => {
        const el =
          r.target.nodeType === 1
            ? (r.target as Element)
            : r.target.parentElement;
        return el && !el.closest("[data-to-figma-overlay]") && visible(el);
      })
    )
      changed = performance.now();
  });
  observer.observe(target, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "src",
      "srcset",
      "class",
      "hidden",
      "aria-busy",
      "data-loading",
    ],
  });
  const visible = (el: Element) => {
    const b = el.getBoundingClientRect();
    if (
      !b.width ||
      !b.height ||
      win.getComputedStyle(el).visibility !== "visible"
    )
      return false;
    if (!scrolling && !viewportOnly) return true;
    const t = target.getBoundingClientRect();
    const doc =
      target === win.document.body || target === win.document.documentElement;
    return (
      b.bottom > (doc ? 0 : t.top) &&
      b.top < (doc ? win.innerHeight : t.bottom) &&
      b.right > (doc ? 0 : t.left) &&
      b.left < (doc ? win.innerWidth : t.right)
    );
  };
  try {
    do {
      signal.throwIfAborted();
      const b = target.getBoundingClientRect();
      const key = [
        Math.round(b.width),
        Math.round(b.height),
        target.scrollWidth,
        target.scrollHeight,
        target.childElementCount,
      ].join("/");
      if (key !== last) {
        last = key;
        changed = performance.now();
      }
      const now = performance.now();
      if (now - changed >= (scrolling ? 85 : 120)) {
        const images = target.matches("img")
          ? [target as HTMLImageElement]
          : Array.from(target.querySelectorAll("img"));
        const busy =
          Array.from(target.querySelectorAll(SKELETON_SELECTOR)).some(
            visible,
          ) ||
          target.matches('[aria-busy="true"]') ||
          images.some(
            (i) =>
              !i.complete && visible(i) && (scrolling || i.loading !== "lazy"),
          ) ||
          target.getAnimations?.({ subtree: true }).some((a) => {
            const el = (a.effect as KeyframeEffect | null)?.target;
            return (
              el &&
              a.playState === "running" &&
              a.effect?.getComputedTiming().iterations !== Infinity &&
              visible(el)
            );
          });
        // FontFaceSet.ready can depend on fonts used elsewhere. Check local faces only.
        const fontsPending =
          win.document.fonts.status === "loading" &&
          [
            target,
            ...Array.from(
              target.querySelectorAll("p,span,h1,h2,a,button"),
            ).slice(0, 48),
          ].some((el) => {
            try {
              const s = win.getComputedStyle(el);
              return (
                visible(el) &&
                !win.document.fonts.check(s.fontSize + " " + s.fontFamily)
              );
            } catch {
              return false;
            }
          });
        if (!busy && !fontsPending) {
          settled = true;
          break;
        }
      }
      await pauseWithAbort(
        Math.min(45, Math.max(1, capMs - (now - start))),
        signal,
      );
    } while (performance.now() - start < capMs);
  } finally {
    observer.disconnect();
  }
  return { settled, settledTimedOut: !settled, scrolledThrough: scrolling };
}

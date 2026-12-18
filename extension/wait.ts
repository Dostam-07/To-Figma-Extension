export function bounded<T>(promise: PromiseLike<T>, signal: AbortSignal, ms = 4000) {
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

export async function stable(win: Window, signal: AbortSignal) {
  const doc = win.document;
  await bounded(
    Promise.all([
      doc.fonts.ready,
      ...Array.from(doc.images)
        .filter((i) => i.loading !== "lazy")
        .map((i) => i.decode().catch(() => {})),
    ]),
    signal,
  );
  let last = "";
  let same = 0;
  for (let i = 0; i < 18; i++) {
    await bounded(new Promise((r) => setTimeout(r, 60)), signal);
    const key = [
      win.innerWidth,
      win.innerHeight,
      doc.body.scrollHeight,
      doc.body.scrollWidth,
      doc.body.childElementCount,
    ].join("/");
    same = last === key ? same + 1 : 0;
    if (same >= 2) return;
    last = key;
  }
  throw Error("Unstable layout");
}

const SKELETON_SELECTOR =
  '[aria-busy="true"], [class*="skeleton" i], [class*="shimmer" i], [class*="placeholder" i], [data-skeleton], [data-loading="true"]';

function hasAnimatedGradientPlaceholder(doc: Document, win: Window): boolean {
  if (typeof doc.getAnimations !== "function") return false;
  for (const anim of doc.getAnimations()) {
    if (anim.playState !== "running") continue;
    const effect = anim.effect as KeyframeEffect | null;
    const el = effect?.target;
    if (!(el instanceof Element)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 32 || r.height < 12) continue;
    const s = win.getComputedStyle(el);
    if (s.display !== "none" && s.visibility === "visible" && /gradient/i.test(s.backgroundImage)) {
      return true;
    }
  }
  return false;
}

function hasBusyOrSkeletonState(doc: Document, win: Window): boolean {
  const candidates = doc.querySelectorAll(SKELETON_SELECTOR);
  for (const el of Array.from(candidates)) {
    const r = el.getBoundingClientRect();
    if (r.width >= 32 && r.height >= 12) {
      const s = win.getComputedStyle(el);
      if (s.display !== "none" && s.visibility === "visible") return true;
    }
  }
  return hasAnimatedGradientPlaceholder(doc, win);
}

export type SettleOptions = {
  fullPage?: boolean;
  scrollThrough?: boolean;
  animationCapMs?: number;
  busyCapMs?: number;
  maxScrollExtent?: number;
};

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

async function waitForFiniteAnimations(doc: Document, signal: AbortSignal, capMs: number): Promise<boolean> {
  if (typeof doc.getAnimations !== "function") return true;
  const animations = doc.getAnimations().filter((anim) => {
    if (anim.playState !== "running") return false;
    const timing = anim.effect?.getComputedTiming();
    if (!timing) return false;
    return timing.iterations !== Infinity && Number.isFinite(timing.duration);
  });
  if (!animations.length) return true;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(animations.map((a) => a.finished.catch(() => {}))),
      new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          if (timer) clearTimeout(timer);
          reject(signal.reason);
        };
        timer = setTimeout(() => {
          signal.removeEventListener("abort", onAbort);
          timedOut = true;
          resolve();
        }, capMs);
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  return !timedOut;
}

/** Settle fonts, finite CSS/WAAPI animations, reveal-on-scroll targets, and loading placeholders. */
export async function settleForCapture(
  win: Window,
  target: Element,
  signal: AbortSignal,
  options: SettleOptions = {},
): Promise<SettleOutcome> {
  const doc = win.document;
  let settledTimedOut = false;
  let scrolledThrough = false;

  await bounded(
    Promise.all([
      doc.fonts.ready,
      ...Array.from(doc.images)
        .filter((i) => i.loading !== "lazy")
        .map((i) => i.decode().catch(() => {})),
    ]),
    signal,
    4000,
  ).catch((err) => {
    if (signal.aborted) throw err;
    settledTimedOut = true;
  });

  const animCap = options.animationCapMs ?? 3000;
  if (!(await waitForFiniteAnimations(doc, signal, animCap))) {
    settledTimedOut = true;
  }

  const shouldScroll = options.scrollThrough ?? !!options.fullPage;
  const maxExtent = options.maxScrollExtent ?? 12000;
  if (shouldScroll && doc.scrollingElement) {
    const targetRect = target.getBoundingClientRect();
    const savedX = win.scrollX;
    const savedY = win.scrollY;
    const rootScroll =
      options.fullPage === true || target === doc.body || target === doc.documentElement;
    const startY = rootScroll
      ? 0
      : Math.max(0, Math.floor(savedY + targetRect.top));
    const targetBottom = Math.min(
      maxExtent,
      rootScroll
        ? doc.scrollingElement.scrollHeight
        : Math.max(startY, Math.ceil(savedY + targetRect.bottom)),
    );
    const step = Math.max(360, Math.round((win.innerHeight || 800) * 0.85));
    if (targetBottom > (win.innerHeight || 800) + 40 || startY > 0) {
      scrolledThrough = true;
      try {
        let steps = 0;
        for (let y = startY; y <= targetBottom && steps < 18; y += step) {
          signal.throwIfAborted();
          win.scrollTo({ left: savedX, top: y, behavior: "instant" });
          await pauseWithAbort(45, signal);
          steps++;
        }
        // Wait briefly for newly triggered reveal animations triggered by scrolling.
        if (!(await waitForFiniteAnimations(doc, signal, Math.min(1200, animCap)))) {
          settledTimedOut = true;
        }
      } finally {
        win.scrollTo({ left: savedX, top: savedY, behavior: "instant" });
        await pauseWithAbort(16, signal).catch(() => {});
      }
    }
  }

  const busyCap = options.busyCapMs ?? 5000;
  if (hasBusyOrSkeletonState(doc, win)) {
    const deadline = performance.now() + busyCap;
    while (hasBusyOrSkeletonState(doc, win)) {
      signal.throwIfAborted();
      if (performance.now() >= deadline) {
        settledTimedOut = true;
        break;
      }
      await pauseWithAbort(150, signal);
    }
  }

  return {
    settled: !settledTimedOut,
    settledTimedOut,
    scrolledThrough,
  };
}

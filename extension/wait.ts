import { isSkeletonClassString } from "./skeleton";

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

// Substring selectors only narrow the candidate set. isSkeletonElement applies
// the same class-token predicate as capture tagging, so wait and capture agree.
const SKELETON_SELECTOR =
  '[aria-busy="true"], [data-skeleton], [data-loading="true"], [class*="skeleton" i], [class*="shimmer" i], [class*="loading" i], [class*="placeholder" i]';

function isSkeletonElement(el: Element): boolean {
  if (
    el.getAttribute("aria-busy") === "true" ||
    el.hasAttribute("data-skeleton") ||
    el.getAttribute("data-loading") === "true"
  )
    return true;
  const className = (el as HTMLElement).className;
  const cls = typeof className === "string" ? className : "";
  return isSkeletonClassString(cls) && !(el as HTMLElement).innerText?.trim();
}

const REVEAL_WAIT_SELECTOR =
  '[data-aos]:not(.aos-animate), .aos-init:not(.aos-animate), [data-animate], [data-scroll], [data-reveal], .reveal, [class*="reveal" i], [class*="fade" i], [class*="slide-in" i], [class*="zoom-in" i], [data-settle="armed"] [data-settle-item]';

// Scroll listeners in reveal libraries fire asynchronously after an instant
// scroll; give a visible not-yet-revealed element this long to gain its reveal
// class before deciding it is permanently hidden.
const REVEAL_TRIGGER_GRACE_MS = 450;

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

const ANIMATION_KEYFRAME_KEYS = new Set([
  "offset",
  "computedOffset",
  "easing",
  "composite",
]);

// Only properties that reveal content or change layout can make a snapshot
// stale. Long decorative transitions (parallax transforms, marquees, header
// chrome) restart on every scroll step and must not hold the capture until the
// settle cap expires.
const CONTENT_ANIMATION_PROPERTY =
  /^(?:opacity|visibility|display|width|height|min-(?:width|height)|max-(?:width|height)|top|right|bottom|left|inset(?:-.+)?|margin(?:-.+)?|padding(?:-.+)?|font-size|line-height|letter-spacing|gap|row-gap|column-gap|flex-basis|grid-template-.+)$/i;

function animatedProperties(animation: Animation): string[] {
  const transition = (animation as CSSTransition).transitionProperty;
  if (typeof transition === "string" && transition && transition !== "none")
    return transition
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  const effect = animation.effect as KeyframeEffect | null;
  if (!effect || typeof effect.getKeyframes !== "function") return [];
  try {
    const keys = new Set<string>();
    for (const frame of effect.getKeyframes())
      for (const key of Object.keys(frame))
        if (!ANIMATION_KEYFRAME_KEYS.has(key)) keys.add(key);
    return [...keys];
  } catch {
    return [];
  }
}

function animationBlocksCapture(
  animation: Animation,
  win: Window,
  visible: (el: Element) => boolean,
): boolean {
  if (animation.playState !== "running") return false;
  const effect = animation.effect as KeyframeEffect | null;
  const el = effect?.target as Element | null;
  if (!el || !visible(el)) return false;
  if (effect?.getComputedTiming().iterations === Infinity) return false;
  const properties = animatedProperties(animation);
  // Unknown keyframes could move or reveal content; wait for them.
  if (!properties.length) return true;
  if (properties.some((property) => CONTENT_ANIMATION_PROPERTY.test(property)))
    return true;
  // A purely decorative transform/filter/colour transition still matters while
  // the element itself is fading in, because it is an entrance reveal.
  const opacity = Number(win.getComputedStyle(el).opacity);
  return Number.isFinite(opacity) && opacity < 0.99;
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
  let pendingRevealSince: number | undefined;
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
  // Geometry/visibility only: an entrance reveal starts at opacity 0 and its
  // running opacity transition must still hold the snapshot.
  const visible = (el: Element) => {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const style = win.getComputedStyle(node);
      if (style.display === "none" || style.visibility !== "visible")
        return false;
      if (node === win.document.documentElement) break;
    }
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
  const rendered = (el: Element) => {
    if (!visible(el)) return false;
    let opacity = 1;
    for (let node: Element | null = el; node; node = node.parentElement) {
      opacity *= Number(win.getComputedStyle(node).opacity);
      if (!Number.isFinite(opacity) || opacity < 0.01) return false;
      if (node === win.document.documentElement) break;
    }
    return true;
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
        const pendingReveal = Array.from(
          target.querySelectorAll(REVEAL_WAIT_SELECTOR),
        ).some((el) => {
          if (!visible(el)) return false;
          const style = win.getComputedStyle(el);
          return (
            Number(style.opacity) < 0.99 &&
            style.display !== "none" &&
            style.visibility === "visible"
          );
        });
        if (pendingReveal) {
          pendingRevealSince ??= now;
        } else {
          pendingRevealSince = undefined;
        }
        const revealWaiting =
          pendingReveal &&
          now - (pendingRevealSince ?? now) < REVEAL_TRIGGER_GRACE_MS;
        const skeletonCandidates = Array.from(
          target.querySelectorAll(SKELETON_SELECTOR),
        );
        if (isSkeletonElement(target)) skeletonCandidates.push(target);
        const busy =
          skeletonCandidates.some(
            (el) => rendered(el) && isSkeletonElement(el),
          ) ||
          images.some(
            (i) =>
              !i.complete &&
              i.loading !== "lazy" &&
              rendered(i),
          ) ||
          revealWaiting ||
          target
            .getAnimations?.({ subtree: true })
            .some((a) => animationBlocksCapture(a, win, visible));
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

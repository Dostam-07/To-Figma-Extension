export interface AnimationInspection {
  transitions: Array<{ property: string; duration: string; delay: string; timing: string }>;
  cssAnimations: Array<{ name: string; duration: string; delay: string; timing: string; iterationCount: string }>;
  waapi: Array<{ id: string; animationName: string; durationMs: number; delayMs: number; easing: string; playState: string }>;
  keyframes: Array<{ name: string; stops: string[] }>;
}

function splitComma(raw: string): string[] {
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

export function inspectElementAnimations(el: Element): AnimationInspection {
  const cs = getComputedStyle(el);

  const tProps = splitComma(cs.transitionProperty);
  const tDur = splitComma(cs.transitionDuration);
  const tDel = splitComma(cs.transitionDelay);
  const tEase = splitComma(cs.transitionTimingFunction);

  const transitions: AnimationInspection["transitions"] = [];
  for (let i = 0; i < tProps.length; i++) {
    const prop = tProps[i];
    const dur = tDur[i % tDur.length] || "0s";
    if (prop === "none" || (parseFloat(dur) === 0 && parseFloat(tDel[i % tDel.length] || "0s") === 0)) {
      continue;
    }
    transitions.push({
      property: prop,
      duration: dur,
      delay: tDel[i % tDel.length] || "0s",
      timing: tEase[i % tEase.length] || "ease",
    });
  }

  const aNames = splitComma(cs.animationName).filter((n) => n !== "none");
  const aDur = splitComma(cs.animationDuration);
  const aDel = splitComma(cs.animationDelay);
  const aEase = splitComma(cs.animationTimingFunction);
  const aIter = splitComma(cs.animationIterationCount);

  const cssAnimations = aNames.map((name, i) => ({
    name,
    duration: aDur[i % aDur.length] || "0s",
    delay: aDel[i % aDel.length] || "0s",
    timing: aEase[i % aEase.length] || "ease",
    iterationCount: aIter[i % aIter.length] || "1",
  }));

  const wantedNames = new Set(aNames);
  const keyframes: AnimationInspection["keyframes"] = [];
  if (wantedNames.size > 0) {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule instanceof CSSKeyframesRule && wantedNames.has(rule.name)) {
            keyframes.push({
              name: rule.name,
              stops: Array.from(rule.cssRules).map((kf) => (kf as CSSKeyframeRule).keyText),
            });
          }
        }
      } catch {
        // Cross-origin stylesheet skipped
      }
    }
  }

  const waapi: AnimationInspection["waapi"] = [];
  if (typeof el.getAnimations === "function") {
    for (const anim of el.getAnimations().slice(0, 12)) {
      const timing = anim.effect?.getComputedTiming();
      const dur = typeof timing?.duration === "number" ? timing.duration : 0;
      const delay = typeof timing?.delay === "number" ? timing.delay : 0;
      const name = "animationName" in anim ? String((anim as CSSAnimation).animationName) : anim.id || "WAAPI";
      waapi.push({
        id: anim.id || "",
        animationName: name,
        durationMs: Math.round(dur),
        delayMs: Math.round(delay),
        easing: String(timing?.easing || "linear"),
        playState: anim.playState,
      });
    }
  }

  return { transitions, cssAnimations, waapi, keyframes };
}

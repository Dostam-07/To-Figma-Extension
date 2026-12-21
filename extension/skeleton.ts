// Class tokens that mark a loading placeholder. Tokens containing a colon are
// CSS variant utilities (for example Tailwind's `placeholder:text-ink-500`),
// not class names, so they are ignored. Wait settling and capture tagging use
// this same predicate so they agree on which elements are placeholders.
export function isSkeletonClassToken(token: string): boolean {
  if (!token || token.includes(":")) return false;
  const t = token.toLowerCase();
  if (t.includes("skeleton") || t.includes("shimmer")) return true;
  if (t === "loading" || t === "placeholder" || t === "loading-placeholder")
    return true;
  if (/^(?:loading|placeholder)[-_]/.test(t)) return true;
  return /(?:^|[-_])(?:loading|placeholder)$/.test(t);
}

export function isSkeletonClassString(cls: string): boolean {
  return cls.split(/\s+/).some((token) => isSkeletonClassToken(token));
}

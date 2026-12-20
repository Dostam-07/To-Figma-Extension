// Class tokens that mark a loading placeholder. Tokens containing a colon are
// CSS variant utilities (for example Tailwind's `placeholder:text-ink-500`),
// not class names, so they are ignored.
const SKELETON_TOKENS = ["skeleton", "shimmer", "placeholder", "loading", "loading-placeholder"];

export function isSkeletonClassToken(token: string): boolean {
  if (token.includes(":")) return false;
  const t = token.toLowerCase();
  if (SKELETON_TOKENS.includes(t)) return true;
  return /^(?:skeleton|shimmer|loading|loading-placeholder|placeholder)[-_]/.test(t) || /^(?:.*[-_])?(?:skeleton|shimmer|placeholder)$/.test(t);
}

export function isSkeletonClassString(cls: string): boolean {
  return cls.split(/\s+/).some((token) => isSkeletonClassToken(token));
}

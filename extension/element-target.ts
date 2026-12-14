import type { TargetRef } from "../shared/session";

const escape = (value: string) =>
  typeof CSS !== "undefined" && CSS.escape
    ? CSS.escape(value)
    : value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");

function unique(doc: Document, selector: string): Element | null {
  try {
    const found = doc.querySelectorAll(selector);
    return found.length === 1 ? found[0] : null;
  } catch {
    return null;
  }
}

function pathOf(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== cur.ownerDocument.body && parts.length < 12) {
    const parent: Element | null = cur.parentElement;
    if (!parent) break;
    const siblings = Array.from(parent.children).filter(
      (n) => n.localName === cur!.localName,
    );
    parts.unshift(
      cur.localName +
        (siblings.length > 1
          ? `:nth-of-type(${siblings.indexOf(cur) + 1})`
          : ""),
    );
    const candidate = parts.join(" > ");
    if (unique(cur.ownerDocument, candidate)) return candidate;
    cur = parent;
  }
  return parts.join(" > ");
}

const roleMap: Record<string, string> = {
  a: "link",
  button: "button",
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  nav: "navigation",
  header: "banner",
  footer: "contentinfo",
  main: "main",
  aside: "complementary",
  section: "region",
  article: "article",
  ul: "list",
  ol: "list",
  li: "listitem",
  table: "table",
  img: "img",
  input: "textbox",
  form: "form",
  figure: "figure",
  dialog: "dialog",
};

export function targetRole(el: Element): string {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit.split(/\s+/)[0];
  return roleMap[el.localName] ?? el.localName;
}

export function targetName(el: Element): string {
  const label =
    el.getAttribute("aria-label") ||
    (el.getAttribute("aria-labelledby")
      ? el.ownerDocument
          .getElementById(el.getAttribute("aria-labelledby")!)!
          ?.textContent?.replace(/\s+/g, " ")
          .trim()
      : "") ||
    el.textContent ||
    "";
  return String(label).replace(/\s+/g, " ").trim().slice(0, 60);
}

function ancestorIdentity(el: Element): string {
  let cur = el.parentElement;
  while (cur && cur !== el.ownerDocument.body) {
    if (cur.id) return "#" + escape(cur.id);
    for (const attribute of ["data-testid", "data-test", "data-qa"]) {
      const value = cur.getAttribute(attribute);
      if (value) return `${cur.localName}[${attribute}="${value}"]`;
    }
    const aria = cur.getAttribute("aria-label");
    if (
      aria &&
      unique(cur.ownerDocument, `${cur.localName}[aria-label="${aria}"]`)
    )
      return `${cur.localName}[aria-label="${aria.replace(/"/g, '\\"')}"]`;
    cur = cur.parentElement;
  }
  return "";
}

/**
 * Build a reference that can be re-resolved at another width. The `stable` flag
 * records whether the selector is an identity (id, test id, aria-label) or only
 * a structural position, which decides how much the name may change.
 */
export function targetRef(el: Element): TargetRef {
  const doc = el.ownerDocument;
  let selector = "";
  let stable = false;
  if (el.id) {
    const id = "#" + escape(el.id);
    if (unique(doc, id) === el) {
      selector = id;
      stable = true;
    }
  }
  if (!selector)
    for (const attribute of ["data-testid", "data-test", "data-qa", "name"]) {
      const value = el.getAttribute(attribute);
      if (!value) continue;
      const candidate = `${el.localName}[${attribute}="${value.replace(/"/g, '\\"')}"]`;
      if (unique(doc, candidate) === el) {
        selector = candidate;
        stable = true;
        break;
      }
    }
  if (!selector) {
    const aria = el.getAttribute("aria-label");
    if (aria) {
      const candidate = `${el.localName}[aria-label="${aria.replace(/"/g, '\\"')}"]`;
      if (unique(doc, candidate) === el) {
        selector = candidate;
        stable = true;
      }
    }
  }
  if (!selector) selector = pathOf(el);
  return {
    selector,
    tag: el.localName,
    role: targetRole(el),
    name: targetName(el),
    ancestor: ancestorIdentity(el),
    stable,
  };
}

export type ResolvedTarget =
  | { ok: true; element: Element; warning?: string; confidence: number }
  | { ok: false; reason: string };

function isHidden(doc: Document, element: Element): boolean {
  const rect = element.getBoundingClientRect();
  const style = doc.defaultView?.getComputedStyle(element);
  return (
    rect.width < 1 ||
    rect.height < 1 ||
    element.getClientRects().length === 0 ||
    style?.display === "none" ||
    style?.visibility === "hidden" ||
    style?.visibility === "collapse"
  );
}

/**
 * Resolve a stored reference in the document being captured. A different element
 * that merely sits in the same structural position is refused, not substituted.
 */
export function resolveTarget(doc: Document, ref: TargetRef): ResolvedTarget {
  let found: Element[];
  try {
    found = Array.from(doc.querySelectorAll(ref.selector));
  } catch {
    return { ok: false, reason: `Selector ${ref.selector} is no longer valid` };
  }
  if (found.length === 0)
    return {
      ok: false,
      reason: `${ref.tag} matching ${ref.selector} is not present at this width`,
    };
  if (found.length > 1)
    return {
      ok: false,
      reason: `${found.length} elements match ${ref.selector} at this width; ambiguous, not substituting`,
    };
  const element = found[0];
  if (element.localName !== ref.tag)
    return {
      ok: false,
      reason: `A ${element.localName} replaced the selected ${ref.tag} at this width`,
    };
  const role = targetRole(element);
  if (ref.role && role !== ref.role)
    return {
      ok: false,
      reason: `The element at this position became a ${role} instead of a ${ref.role}`,
    };
  if (
    ref.ancestor &&
    unique(doc, ref.ancestor) !== element.closest(ref.ancestor)
  )
    return {
      ok: false,
      reason: `The element is no longer inside ${ref.ancestor}`,
    };
  if (isHidden(doc, element))
    return {
      ok: false,
      reason: `${ref.name || ref.tag} is hidden at this width`,
    };

  const name = targetName(element);
  const nameChanged = name !== ref.name;
  const oldWords = new Set(
    ref.name
      .toLowerCase()
      .split(/\\W+/)
      .filter((w) => w.length > 2),
  );
  const newWords = new Set(
    name
      .toLowerCase()
      .split(/\\W+/)
      .filter((w) => w.length > 2),
  );
  const overlap =
    [...oldWords].filter((w) => newWords.has(w)).length /
    Math.max(oldWords.size, newWords.size, 1);
  if (nameChanged && overlap < 0.5)
    return {
      ok: false,
      reason:
        "The selected element has unrelated or missing content at this width.",
    };
  if (
    nameChanged &&
    (!ref.stable ||
      ref.selector.includes("aria-label") ||
      (!ref.selector.startsWith("#") &&
        !/data-test|data-qa/.test(ref.selector)))
  )
    return {
      ok: false,
      reason: `A different element now occupies this position ("${ref.name}" became "${name}")`,
    };
  let confidence = 1;
  if (ref.stable) confidence += 2;
  if (!nameChanged) confidence += 2;
  if (ref.role && role === ref.role) confidence += 1;
  return {
    ok: true,
    element,
    confidence,
    warning: nameChanged
      ? `${ref.name} now reads ${name} at this width`
      : undefined,
  };
}

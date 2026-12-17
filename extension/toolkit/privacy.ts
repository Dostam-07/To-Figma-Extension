export interface PrivacyFilterOptions {
  redactEmails: boolean;
  redactTokens: boolean;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_RE = /\b(Bearer\s+[A-Za-z0-9\-._~+/]+=*|sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,})\b/g;

export function applyPrivacyRedaction(
  text: string,
  opts?: Partial<PrivacyFilterOptions>,
): { text: string; redactedCount: number } {
  if (!text || (!opts?.redactEmails && !opts?.redactTokens)) {
    return { text, redactedCount: 0 };
  }
  let out = text;
  let redactedCount = 0;

  if (opts.redactEmails) {
    out = out.replace(EMAIL_RE, () => {
      redactedCount += 1;
      return "[email hidden]";
    });
  }
  if (opts.redactTokens) {
    out = out.replace(BEARER_RE, () => {
      redactedCount += 1;
      return "[credential hidden]";
    });
  }
  return { text: out, redactedCount };
}

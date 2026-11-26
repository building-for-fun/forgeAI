// Redacts high-confidence sensitive values before text reaches the model
// or is persisted. FORGE_REDACT=off disables it; FORGE_REDACT=strict also
// masks emails and phone numbers.

export interface RedactionResult {
  text: string;
  counts: Record<string, number>;
}

function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;

  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;

    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }

    sum += n;
    double = !double;
  }

  return sum % 10 === 0;
}

interface Rule {
  label: string;
  pattern: RegExp;
  strictOnly?: boolean;
  validate?: (match: string) => boolean;
  replace?: (match: string, ...groups: string[]) => string;
}

const RULES: Rule[] = [
  {
    label: "private-key",
    pattern:
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  },
  { label: "aws-key", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  {
    label: "api-key",
    pattern:
      /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[A-Za-z0-9_-]{35})\b/g,
  },
  {
    label: "jwt",
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },
  {
    label: "secret-assignment",
    pattern:
      /\b([A-Za-z0-9_]*(?:password|passwd|secret|token|api[_-]?key)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?)([^\s"',;]{8,})/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED:secret]`,
  },
  {
    label: "credit-card",
    pattern: /\b(?:\d[ -]?){12,18}\d\b/g,
    validate: (m) => {
      const digits = m.replace(/[ -]/g, "");
      return digits.length >= 13 && digits.length <= 19 && luhn(digits);
    },
  },
  { label: "ssn", pattern: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g },
  {
    label: "email",
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    strictOnly: true,
  },
  {
    label: "phone",
    pattern: /(?<![\w.])\+?\d{1,3}[ -]?\(?\d{3}\)?[ -]\d{3}[ -]\d{4}\b/g,
    strictOnly: true,
  },
];

function mode(): "off" | "default" | "strict" {
  const value = (process.env.FORGE_REDACT ?? "").toLowerCase();

  if (["off", "0", "false"].includes(value)) return "off";
  return value === "strict" ? "strict" : "default";
}

export function redactSensitive(text: string): RedactionResult {
  const current = mode();
  const counts: Record<string, number> = {};

  if (current === "off" || !text) {
    return { text, counts };
  }

  let result = text;

  for (const rule of RULES) {
    if (rule.strictOnly && current !== "strict") continue;

    result = result.replace(rule.pattern, (match, ...groups) => {
      if (rule.validate && !rule.validate(match)) return match;

      counts[rule.label] = (counts[rule.label] ?? 0) + 1;
      return rule.replace
        ? rule.replace(match, ...(groups as string[]))
        : `[REDACTED:${rule.label}]`;
    });
  }

  return { text: result, counts };
}

export function redact(text: string): string {
  return redactSensitive(text).text;
}

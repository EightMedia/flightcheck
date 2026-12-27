import type { SecretFinding, SecretSeverity } from "./schema.js";

type SecretPattern = {
  type: string;
  provider: string;
  severity: SecretSeverity;
  regex: RegExp;
  group?: number; // capture group holding the value; default = whole match
  generic?: boolean; // generic patterns skip values already matched by a specific one
  ignore?: RegExp; // matches that are placeholders or local examples, not real credentials
  display?: string; // fixed placeholder for masked field (used when the match itself is boilerplate)
};

const PATTERNS: SecretPattern[] = [
  { type: "google-api-key", provider: "google", severity: "review", regex: /\bAIzaSy[0-9A-Za-z_-]{33}\b/g },
  { type: "aws-access-key-id", provider: "aws", severity: "critical", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { type: "stripe-secret-key", provider: "stripe", severity: "critical", regex: /\b[sr]k_live_[0-9a-zA-Z]{24,}\b/g },
  { type: "stripe-publishable-key", provider: "stripe", severity: "review", regex: /\bpk_live_[0-9a-zA-Z]{24,}\b/g },
  { type: "github-token", provider: "github", severity: "critical", regex: /\b(?:gh[posru]_[0-9A-Za-z]{36,}|github_pat_\w{82})\b/g },
  {
    type: "sanity-token",
    provider: "sanity",
    severity: "critical",
    // Exactly "sk" + 178 alphanumerics; the lookarounds skip slices of longer base64 blobs.
    regex: /(?<![0-9A-Za-z+/=_-])sk[0-9A-Za-z]{178}(?![0-9A-Za-z+/=_-])/g,
  },
  { type: "gitlab-token", provider: "gitlab", severity: "critical", regex: /\bglpat-[\w-]{20,}/g },
  { type: "npm-token", provider: "npm", severity: "critical", regex: /\bnpm_[0-9A-Za-z]{36}\b/g },
  { type: "slack-token", provider: "slack", severity: "critical", regex: /\bxox[abeoprs]-\d[0-9A-Za-z-]{20,}/g },
  {
    type: "slack-webhook",
    provider: "slack",
    severity: "critical",
    regex: /https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[0-9A-Za-z+/]{40,60}/g,
  },
  {
    type: "openai-api-key",
    provider: "openai",
    severity: "critical",
    regex: /\bsk-[\w-]{20,100}T3BlbkFJ[\w-]{20,100}/g,
  },
  {
    type: "anthropic-api-key",
    provider: "anthropic",
    severity: "critical",
    regex: /\bsk-ant-(?:api|admin)\d{2}-[\w-]{80,}/g,
  },
  {
    type: "sendgrid-api-key",
    provider: "sendgrid",
    severity: "critical",
    regex: /\bSG\.[\w-]{22}\.[\w-]{43}/g,
  },
  {
    type: "database-url",
    provider: "database",
    severity: "critical",
    regex:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mssql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:@/"'`<>{}\\]{0,100}:[^\s@/"'`<>{}\\]{1,200}@[^\s:/?"'`<>{}\\]{1,253}/g,
    ignore: /:(?:pass(?:word|wd)?|pwd|secret|your[^@]*|[*x]+)@|@(?:localhost|127\.0\.0\.1)$/i,
  },
  {
    type: "private-key",
    provider: "generic",
    severity: "critical",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g,
    display: "[PRIVATE KEY BLOCK]",
  },
  {
    type: "generic-secret",
    provider: "generic",
    severity: "critical",
    regex: /["']?(?:secret|password|api[_-]?secret)["']?\s*[:=]\s*["']([^"'\s]{8,})["']/gi,
    group: 1,
    generic: true,
  },
  {
    type: "generic-api-key",
    provider: "generic",
    severity: "review",
    regex: /["']?(?:api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["']([^"'\s]{12,})["']/gi,
    group: 1,
    generic: true,
  },
];

export function maskSecret(value: string): string {
  if (value.length <= 10) {
    return `${value.slice(0, 2)}…${value.slice(-2)}`;
  }
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function scanText(text: string, source: string, reveal = false): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const seen = new Set<string>(); // dedup: type + raw value
  const specificValues = new Set<string>(); // raw values from non-generic patterns

  const collect = (pattern: SecretPattern): void => {
    const re = new RegExp(pattern.regex.source, pattern.regex.flags);
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const raw = pattern.group ? match[pattern.group] : match[0];
      if (!raw || pattern.ignore?.test(raw)) continue;
      if (pattern.generic && specificValues.has(raw)) continue;
      const key = `${pattern.type}:${raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!pattern.generic) specificValues.add(raw);
      findings.push({
        type: pattern.type,
        provider: pattern.provider,
        severity: pattern.severity,
        masked: pattern.display ?? (reveal ? raw : maskSecret(raw)),
        source,
      });
    }
  };

  for (const pattern of PATTERNS.filter((p) => !p.generic)) collect(pattern);
  for (const pattern of PATTERNS.filter((p) => p.generic)) collect(pattern);

  return findings;
}

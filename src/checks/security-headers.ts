import { DEFAULT_USER_AGENT } from "../crawler/defaults.js";
import { issue, type CheckIssue } from "./issues.js";

export type AnalyzeSecurityHeadersOptions = {
  isHttps?: boolean;
  /** Response headers for a request sent with this foreign `Origin`. */
  corsProbe?: { origin: string; headers: Headers };
};

/** 180 days: the shortest max-age commonly accepted as effective HSTS. */
const MIN_HSTS_MAX_AGE = 180 * 24 * 60 * 60;
const CORS_PROBE_ORIGIN = "https://cors-probe.example";
const CORS_PROBE_TIMEOUT_MS = 10_000;

type CspPolicy = Map<string, string[]>;

function headerValue(headers: Headers, name: string): string | undefined {
  return headers.get(name) ?? undefined;
}

/** Several CSP headers arrive comma-separated; browsers enforce all of them. */
function parseCsp(csp: string | undefined): CspPolicy[] {
  if (!csp) return [];
  return csp
    .split(",")
    .map((policy) => {
      const directives: CspPolicy = new Map();
      for (const directive of policy.split(";")) {
        const [name, ...values] = directive.trim().toLowerCase().split(/\s+/);
        // Browsers ignore repeated directives.
        if (name && !directives.has(name)) directives.set(name, values);
      }
      return directives;
    })
    .filter((policy) => policy.size > 0);
}

const isBroadSource = (source: string): boolean => /^(?:\*|https?:|https?:\/\/\*|data:|blob:)$/.test(source);

function scriptWeaknesses(policy: CspPolicy): Set<string> {
  const sources = policy.get("script-src") ?? policy.get("default-src");
  if (!sources) return new Set(["csp-no-script-restriction", "csp-unsafe-inline", "csp-unsafe-eval", "csp-broad-script-source"]);

  const weaknesses = new Set<string>();
  const strictDynamic = sources.includes("'strict-dynamic'");
  // Browsers ignore 'unsafe-inline' when a nonce, hash or 'strict-dynamic' is present.
  const inlineIgnored = strictDynamic || sources.some((source) => /^'(?:nonce|sha256|sha384|sha512)-/.test(source));
  if (sources.includes("'unsafe-inline'") && !inlineIgnored) weaknesses.add("csp-unsafe-inline");
  if (sources.includes("'unsafe-eval'")) weaknesses.add("csp-unsafe-eval");
  if (!strictDynamic && sources.some(isBroadSource)) weaknesses.add("csp-broad-script-source");
  return weaknesses;
}

function cspIssues(policies: CspPolicy[]): CheckIssue[] {
  if (policies.length === 0) return [];
  // A weakness only counts when no other enforced policy covers it.
  const perPolicy = policies.map(scriptWeaknesses);
  const isWeak = (id: string): boolean => perPolicy.every((weaknesses) => weaknesses.has(id));

  if (isWeak("csp-no-script-restriction")) {
    return [
      issue(
        "csp-no-script-restriction",
        "warning",
        "Content-Security-Policy does not restrict scripts: script-src and default-src are both missing.",
        "Add a `script-src` (or `default-src`) directive that lists only the script sources you use."
      ),
    ];
  }

  const issues: CheckIssue[] = [];
  if (isWeak("csp-unsafe-inline")) {
    issues.push(
      issue(
        "csp-unsafe-inline",
        "warning",
        "Content-Security-Policy allows inline scripts ('unsafe-inline'), so it does not stop most XSS.",
        "Allow inline scripts through a nonce or hash and remove `'unsafe-inline'` from the script sources."
      )
    );
  }
  if (isWeak("csp-broad-script-source")) {
    issues.push(
      issue(
        "csp-broad-script-source",
        "warning",
        "Content-Security-Policy allows scripts from any host or from data:/blob: URLs.",
        "Replace `*`, `https:`, `http:`, `data:` and `blob:` in the script sources with the exact hosts you use."
      )
    );
  }
  if (isWeak("csp-unsafe-eval")) {
    issues.push(
      issue(
        "csp-unsafe-eval",
        "review",
        "Content-Security-Policy allows eval() in scripts ('unsafe-eval').",
        "Remove `'unsafe-eval'` unless a library you depend on requires it."
      )
    );
  }
  return issues;
}

function hstsIssue(hsts: string): CheckIssue | undefined {
  // Browsers only process the first HSTS header.
  const match = /(?:^|;)\s*max-age\s*=\s*"?(\d+)"?\s*(?:;|$)/i.exec(hsts.split(",")[0]);
  const maxAge = match ? Number(match[1]) : 0;
  const fix = "Send `Strict-Transport-Security: max-age=31536000; includeSubDomains`.";
  if (maxAge === 0) {
    return issue("weak-hsts", "error", "Strict-Transport-Security has no effect: max-age is missing, invalid or 0.", fix);
  }
  if (maxAge < MIN_HSTS_MAX_AGE) {
    return issue(
      "weak-hsts",
      "warning",
      `Strict-Transport-Security max-age is ${maxAge} seconds, shorter than 180 days.`,
      fix
    );
  }
  return undefined;
}

type ClickjackingProtection = "missing" | "weak" | "ok";

function clickjackingProtection(policies: CspPolicy[], xFrameOptions: string | undefined): ClickjackingProtection {
  const frameAncestors = policies.flatMap((policy) => {
    const sources = policy.get("frame-ancestors");
    return sources ? [sources] : [];
  });
  // Browsers ignore X-Frame-Options when frame-ancestors is present.
  if (frameAncestors.length > 0) {
    return frameAncestors.some((sources) => !sources.some(isBroadSource)) ? "ok" : "weak";
  }
  if (!xFrameOptions) return "missing";
  return xFrameOptions.split(",").every((value) => /^\s*(?:deny|sameorigin)\s*$/i.test(value)) ? "ok" : "weak";
}

function allowsAnyOriginWithCredentials({ origin, headers }: { origin: string; headers: Headers }): boolean {
  const allowed = headers.get("access-control-allow-origin");
  const credentials = headers.get("access-control-allow-credentials");
  return allowed === origin && credentials === "true";
}

export function analyzeSecurityHeaders(
  headers: Headers,
  options: AnalyzeSecurityHeadersOptions = {}
): CheckIssue[] {
  const isHttps = options.isHttps ?? true;
  const issues: CheckIssue[] = [];

  const hsts = headerValue(headers, "strict-transport-security");
  const csp = headerValue(headers, "content-security-policy");
  const xFrameOptions = headerValue(headers, "x-frame-options");
  const nosniff = headerValue(headers, "x-content-type-options");
  const referrerPolicy = headerValue(headers, "referrer-policy");
  const permissionsPolicy = headerValue(headers, "permissions-policy");

  if (isHttps && !hsts) {
    issues.push(
      issue(
        "missing-hsts",
        "error",
        "Strict-Transport-Security header is missing on HTTPS.",
        "Send `Strict-Transport-Security: max-age=31536000; includeSubDomains` on HTTPS responses (hosting or app headers)."
      )
    );
  }

  const weakHsts = isHttps && hsts ? hstsIssue(hsts) : undefined;
  if (weakHsts) issues.push(weakHsts);

  const policies = parseCsp(csp);
  if (!csp) {
    issues.push(
      issue(
        "missing-csp",
        "warning",
        "Content-Security-Policy header is missing.",
        "Add a Content-Security-Policy header tailored to your app (start with report-only if needed)."
      )
    );
  }

  issues.push(...cspIssues(policies));

  const clickjacking = clickjackingProtection(policies, xFrameOptions);
  if (clickjacking === "missing") {
    issues.push(
      issue(
        "missing-clickjacking-protection",
        "warning",
        "Neither X-Frame-Options nor CSP frame-ancestors is set.",
        "Set `X-Frame-Options: DENY` (or SAMEORIGIN) or add `frame-ancestors` to your Content-Security-Policy."
      )
    );
  }

  if (clickjacking === "weak") {
    issues.push(
      issue(
        "weak-clickjacking-protection",
        "warning",
        "The clickjacking header does not protect: frame-ancestors allows any host, or X-Frame-Options has a value browsers ignore.",
        "Set `frame-ancestors 'self'` (or list the exact hosts that may embed the site)."
      )
    );
  }

  if (!nosniff || nosniff.toLowerCase() !== "nosniff") {
    issues.push(
      issue(
        "missing-nosniff",
        "warning",
        "X-Content-Type-Options: nosniff is missing.",
        "Send `X-Content-Type-Options: nosniff` on all responses."
      )
    );
  }

  if (!referrerPolicy) {
    issues.push(
      issue(
        "missing-referrer-policy",
        "review",
        "Referrer-Policy header is missing.",
        "Send a Referrer-Policy such as `strict-origin-when-cross-origin`."
      )
    );
  }

  // Browsers use the last value; earlier ones are fallbacks.
  const effectiveReferrerPolicy = referrerPolicy?.split(",").at(-1)?.trim().toLowerCase();
  if (effectiveReferrerPolicy === "unsafe-url" || effectiveReferrerPolicy === "no-referrer-when-downgrade") {
    issues.push(
      issue(
        "weak-referrer-policy",
        "review",
        `Referrer-Policy \`${effectiveReferrerPolicy}\` sends full URLs, including query strings, to other sites.`,
        "Send `Referrer-Policy: strict-origin-when-cross-origin`."
      )
    );
  }

  if (options.corsProbe && allowsAnyOriginWithCredentials(options.corsProbe)) {
    issues.push(
      issue(
        "cors-any-origin-with-credentials",
        "error",
        "CORS accepts any origin with credentials, so other sites can read responses as the signed-in visitor.",
        "Return `Access-Control-Allow-Origin` only for origins on an allowlist, or drop `Access-Control-Allow-Credentials`."
      )
    );
  }

  if (!permissionsPolicy) {
    issues.push(
      issue(
        "missing-permissions-policy",
        "review",
        "Permissions-Policy header is missing.",
        "Add a Permissions-Policy header that disables unused browser features (camera, mic, geolocation, …)."
      )
    );
  }

  return issues;
}

const SESSION_COOKIE_NAME = /sess|sid\b|auth|token|jwt|login/i;
/** CSRF tokens are read by scripts on purpose. */
const CSRF_COOKIE_NAME = /csrf|xsrf/i;

/** Checks cookie attributes. Messages name the cookies but never contain their values. */
export function analyzeCookies(setCookies: string[], isHttps: boolean): CheckIssue[] {
  const cookies = setCookies.flatMap((header) => {
    const [pair, ...rest] = header.split(";");
    const [name, ...value] = pair.split("=");
    const attributes = rest.map((attribute) => attribute.trim().toLowerCase());
    const isDeletion = value.join("=").trim() === "" || attributes.includes("max-age=0");
    return isDeletion ? [] : [{ name: name.trim(), attributes }];
  });
  const missing = (attribute: string): string[] => [
    ...new Set(
      cookies
        .filter(({ attributes }) => !attributes.some((entry) => entry.split("=")[0].trim() === attribute))
        .map(({ name }) => name)
    ),
  ];
  const list = (names: string[]): string => names.map((name) => `\`${name}\``).join(", ");

  const issues: CheckIssue[] = [];
  const withoutSecure = isHttps ? missing("secure") : [];
  if (withoutSecure.length > 0) {
    issues.push(
      issue(
        "cookie-missing-secure",
        "warning",
        `Cookies without Secure can be sent over unencrypted HTTP: ${list(withoutSecure)}.`,
        "Add the `Secure` attribute to these cookies."
      )
    );
  }

  const withoutHttpOnly = missing("httponly");
  if (withoutHttpOnly.length > 0) {
    const hasSessionCookie = withoutHttpOnly.some(
      (name) => SESSION_COOKIE_NAME.test(name) && !CSRF_COOKIE_NAME.test(name)
    );
    issues.push(
      issue(
        "cookie-missing-httponly",
        hasSessionCookie ? "warning" : "review",
        `Cookies without HttpOnly can be read by any script on the page: ${list(withoutHttpOnly)}.`,
        "Add the `HttpOnly` attribute unless client-side code needs to read the cookie."
      )
    );
  }

  const withoutSameSite = missing("samesite");
  if (withoutSameSite.length > 0) {
    issues.push(
      issue(
        "cookie-missing-samesite",
        "review",
        `Cookies without SameSite rely on differing browser defaults: ${list(withoutSameSite)}.`,
        "Set `SameSite=Lax`, or `SameSite=None; Secure` for cookies that other sites need."
      )
    );
  }
  return issues;
}

export type SecurityHeadersCheckResult = {
  url: string;
  headers: Record<string, string>;
  issues: CheckIssue[];
};

async function probeCors(url: string): Promise<AnalyzeSecurityHeadersOptions["corsProbe"]> {
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(CORS_PROBE_TIMEOUT_MS),
      headers: { origin: CORS_PROBE_ORIGIN, "user-agent": DEFAULT_USER_AGENT },
    });
    await response.body?.cancel();
    return { origin: CORS_PROBE_ORIGIN, headers: response.headers };
  } catch {
    return undefined;
  }
}

export async function runSecurityHeadersCheck(startUrl: string): Promise<SecurityHeadersCheckResult> {
  const url = new URL(startUrl);
  const response = await fetch(url.origin, {
    redirect: "follow",
    headers: { "user-agent": DEFAULT_USER_AGENT },
  });
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    // Cookie values can be session tokens, so they stay out of the result.
    if (key.toLowerCase() !== "set-cookie") headers[key.toLowerCase()] = value;
  });

  const headerBag = new Headers(headers);
  const issues = analyzeSecurityHeaders(headerBag, {
    isHttps: url.protocol === "https:",
    corsProbe: await probeCors(url.origin),
  });

  issues.push(...analyzeCookies(response.headers.getSetCookie(), url.protocol === "https:"));

  return {
    url: url.origin,
    headers,
    issues,
  };
}

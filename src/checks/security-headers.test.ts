import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { analyzeCookies, analyzeSecurityHeaders, runSecurityHeadersCheck } from "./security-headers.js";

function headers(entries: Record<string, string>): Headers {
  return new Headers(entries);
}

describe("analyzeSecurityHeaders", () => {
  it("flags missing HSTS as error on HTTPS origins", () => {
    const issues = analyzeSecurityHeaders(headers({}), { isHttps: true });

    expect(issues).toContainEqual(
      expect.objectContaining({
        id: "missing-hsts",
        severity: "error",
      })
    );
  });

  it("does not require HSTS on HTTP origins", () => {
    const issues = analyzeSecurityHeaders(headers({}), { isHttps: false });

    expect(issues.find((issue) => issue.id === "missing-hsts")).toBeUndefined();
  });

  it("flags missing Content-Security-Policy as warning", () => {
    const issues = analyzeSecurityHeaders(headers({}), { isHttps: true });

    expect(issues).toContainEqual(
      expect.objectContaining({
        id: "missing-csp",
        severity: "warning",
      })
    );
  });

  it("flags missing X-Frame-Options when CSP frame-ancestors is absent", () => {
    const issues = analyzeSecurityHeaders(headers({}), { isHttps: true });

    expect(issues).toContainEqual(
      expect.objectContaining({
        id: "missing-clickjacking-protection",
        severity: "warning",
      })
    );
  });

  it("accepts CSP frame-ancestors instead of X-Frame-Options", () => {
    const issues = analyzeSecurityHeaders(
      headers({
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
        "strict-transport-security": "max-age=31536000",
        "x-content-type-options": "nosniff",
      }),
      { isHttps: true }
    );

    expect(issues.find((issue) => issue.id === "missing-clickjacking-protection")).toBeUndefined();
  });

  it("flags missing X-Content-Type-Options as warning", () => {
    const issues = analyzeSecurityHeaders(
      headers({
        "strict-transport-security": "max-age=31536000",
      }),
      { isHttps: true }
    );

    expect(issues).toContainEqual(
      expect.objectContaining({
        id: "missing-nosniff",
        severity: "warning",
      })
    );
  });

  it("returns no issues when required headers are present", () => {
    const issues = analyzeSecurityHeaders(
      headers({
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "content-security-policy": "default-src 'self'",
        "x-frame-options": "DENY",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "permissions-policy": "camera=()",
      }),
      { isHttps: true }
    );

    const blocking = issues.filter((issue) => issue.severity === "error" || issue.severity === "warning");
    expect(blocking).toHaveLength(0);
  });
});

function ids(entries: Record<string, string>): string[] {
  return analyzeSecurityHeaders(headers(entries)).map((entry) => entry.id);
}

describe("HSTS strength", () => {
  it.each([
    ["max-age=0", "error"],
    ["includeSubDomains", "error"],
    ["max-age=1", "warning"],
    ["max-age=86400; includeSubDomains", "warning"],
  ])("reports %s as %s", (value, severity) => {
    const issues = analyzeSecurityHeaders(headers({ "strict-transport-security": value }));
    expect(issues).toContainEqual(expect.objectContaining({ id: "weak-hsts", severity }));
  });

  it.each(["max-age=15552000", 'Max-Age="31536000"; preload', "max-age=63072000, max-age=0"])("accepts %s", (value) => {
    expect(ids({ "strict-transport-security": value })).not.toContain("weak-hsts");
  });
});

describe("CSP strength", () => {
  it.each([
    ["default-src 'self'; script-src 'self' 'unsafe-inline'", "csp-unsafe-inline"],
    ["default-src 'self' 'unsafe-inline'", "csp-unsafe-inline"],
    ["script-src 'self' 'unsafe-eval'", "csp-unsafe-eval"],
    ["script-src *", "csp-broad-script-source"],
    ["script-src 'self' https:", "csp-broad-script-source"],
    ["script-src 'self' data:", "csp-broad-script-source"],
    ["frame-ancestors 'none'", "csp-no-script-restriction"],
  ])("reports %s", (csp, id) => {
    expect(ids({ "content-security-policy": csp })).toContain(id);
  });

  it.each([
    "default-src 'none'",
    "default-src 'self' 'unsafe-inline'; script-src 'self'",
    "script-src 'self'; style-src 'unsafe-inline'; img-src * data:",
    "script-src 'nonce-abc123' 'unsafe-inline'",
    "script-src 'sha256-abc123=' 'unsafe-inline'",
    "script-src 'nonce-abc123' 'strict-dynamic' https: 'unsafe-inline'",
    "script-src 'self', script-src * 'unsafe-inline'",
  ])("accepts %s", (csp) => {
    expect(ids({ "content-security-policy": csp }).filter((id) => id.startsWith("csp-"))).toEqual([]);
  });
});

describe("clickjacking and referrer strength", () => {
  it.each<[Record<string, string>]>([
    [{ "x-frame-options": "ALLOW-FROM https://example.com" }],
    [{ "content-security-policy": "default-src 'self'; frame-ancestors *" }],
    [{ "content-security-policy": "frame-ancestors *", "x-frame-options": "DENY" }],
  ])("reports ineffective protection %o", (entries) => {
    expect(ids(entries)).toContain("weak-clickjacking-protection");
  });

  it("accepts a duplicated X-Frame-Options header", () => {
    expect(ids({ "x-frame-options": "SAMEORIGIN, sameorigin" })).not.toContain("weak-clickjacking-protection");
  });

  it("reports a Referrer-Policy that leaks full URLs", () => {
    expect(ids({ "referrer-policy": "unsafe-url" })).toContain("weak-referrer-policy");
  });

  it("uses the last Referrer-Policy value, as browsers do", () => {
    expect(ids({ "referrer-policy": "unsafe-url, strict-origin-when-cross-origin" })).not.toContain(
      "weak-referrer-policy"
    );
  });
});

async function runAgainst(listener: RequestListener): Promise<string[]> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const result = await runSecurityHeadersCheck(`http://127.0.0.1:${port}/some/page`);
    return result.issues.map((entry) => entry.id);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("CORS probe", () => {
  it("reports an origin that is reflected with credentials", async () => {
    const found = await runAgainst((req, res) => {
      if (req.headers.origin) {
        res.setHeader("access-control-allow-origin", req.headers.origin);
        res.setHeader("access-control-allow-credentials", "true");
      }
      res.end("ok");
    });
    expect(found).toContain("cors-any-origin-with-credentials");
  });

  it("accepts a public wildcard without credentials", async () => {
    const found = await runAgainst((_req, res) => {
      res.setHeader("access-control-allow-origin", "*");
      res.end("ok");
    });
    expect(found).not.toContain("cors-any-origin-with-credentials");
  });

  it("still reports the other headers when the probe request is refused", async () => {
    const found = await runAgainst((req, res) => {
      if (req.headers.origin) req.socket.destroy();
      else res.end("ok");
    });
    expect(found).toContain("missing-csp");
  });
});

describe("analyzeCookies", () => {
  it("accepts a fully protected session cookie", () => {
    expect(analyzeCookies(["session=abc; Path=/; Secure; HttpOnly; SameSite=Lax"], true)).toEqual([]);
  });

  it("reports each missing attribute once, naming the cookies but never their values", () => {
    const issues = analyzeCookies(["session=top-secret-value; Path=/", "auth_token=other-value"], true);
    expect(issues.map(({ id, severity }) => [id, severity])).toEqual([
      ["cookie-missing-secure", "warning"],
      ["cookie-missing-httponly", "warning"],
      ["cookie-missing-samesite", "review"],
    ]);
    expect(issues[0].message).toContain("session");
    expect(issues[0].message).toContain("auth_token");
    expect(JSON.stringify(issues)).not.toMatch(/top-secret-value|other-value/);
  });

  it.each(["cookie_consent=yes", "XSRF-TOKEN=abc"])("only asks to review HttpOnly on a cookie scripts may need: %s", (cookie) => {
    expect(analyzeCookies([`${cookie}; Secure; SameSite=Lax`], true)).toEqual([
      expect.objectContaining({ id: "cookie-missing-httponly", severity: "review" }),
    ]);
  });

  it("does not require Secure on HTTP and ignores cookies that are being deleted", () => {
    expect(analyzeCookies(["theme=dark; HttpOnly; SameSite=Lax"], false)).toEqual([]);
    expect(analyzeCookies(["session=; Max-Age=0", "old=x; max-age=0"], true)).toEqual([]);
  });
});

describe("cookies in the security headers check", () => {
  it("reports homepage cookies and keeps their values out of the result", async () => {
    const server = createServer((_req, res) => {
      res.setHeader("set-cookie", ["session=do-not-store; Path=/", "lang=nl; HttpOnly; SameSite=Lax"]);
      res.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const result = await runSecurityHeadersCheck(`http://127.0.0.1:${port}`);
    server.closeAllConnections();
    server.close();
    expect(result.issues.map((entry) => entry.id)).toContain("cookie-missing-httponly");
    expect(JSON.stringify(result)).not.toContain("do-not-store");
  });
});

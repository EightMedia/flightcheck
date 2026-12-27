import { describe, it, expect } from "vitest";
import { scanText, maskSecret } from "./secrets.js";

describe("maskSecret", () => {
  it("masks long values as first6…last4", () => {
    expect(maskSecret("AIzaSyBCb8P7RZHp0DcWeyhMr0ULIcqjCYEBC0Y")).toBe("AIzaSy…BC0Y");
  });
  it("masks short values as first2…last2", () => {
    expect(maskSecret("abcdef")).toBe("ab…ef");
  });
});

describe("scanText", () => {
  it("finds a Google API key as review severity, masked by default", () => {
    const findings = scanText(
      "var k='AIzaSyBCb8P7RZHp0DcWeyhMr0ULIcqjCYEBC0Y';",
      "html"
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      type: "google-api-key",
      provider: "google",
      severity: "review",
      masked: "AIzaSy…BC0Y",
      source: "html",
    });
  });

  it("finds an AWS access key as critical", () => {
    const findings = scanText("AKIAIOSFODNN7EXAMPLE", "app.js");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      type: "aws-access-key-id",
      provider: "aws",
      severity: "critical",
      source: "app.js",
    });
  });

  it("reveals full values when reveal=true", () => {
    const key = "AIzaSyBCb8P7RZHp0DcWeyhMr0ULIcqjCYEBC0Y";
    const findings = scanText(`x="${key}"`, "html", true);
    expect(findings[0].masked).toBe(key);
  });

  it("dedupes the same key found twice", () => {
    const key = "AIzaSyBCb8P7RZHp0DcWeyhMr0ULIcqjCYEBC0Y";
    const findings = scanText(`${key} and again ${key}`, "html");
    expect(findings).toHaveLength(1);
  });

  it("does not double-report a specific key also matching a generic assignment", () => {
    const findings = scanText(
      `apiKey: "AIzaSyBCb8P7RZHp0DcWeyhMr0ULIcqjCYEBC0Y"`,
      "html"
    );
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe("google-api-key");
  });

  it("produces no findings on clean text", () => {
    expect(scanText("<html><body>Hello world</body></html>", "html")).toHaveLength(0);
  });

  it("flags a private key block with a fixed placeholder, not a masked header", () => {
    const findings = scanText("-----BEGIN RSA PRIVATE KEY-----\nMIIE...", "app.js");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      type: "private-key",
      provider: "generic",
      severity: "critical",
      masked: "[PRIVATE KEY BLOCK]",
      source: "app.js",
    });
  });
});

// Tokens are assembled at runtime so secret scanners do not flag this file.
const PROVIDER_TOKENS: Array<[type: string, provider: string, token: string]> = [
  ["sanity-token", "sanity", `sk${"aB3".repeat(59)}x`],
  ["github-token", "github", `github_pat_${"a1B".repeat(27)}x`],
  ["gitlab-token", "gitlab", `glpat-${"a1B-".repeat(5)}`],
  ["stripe-secret-key", "stripe", `rk_live_${"a1B2".repeat(6)}`],
  ["slack-token", "slack", ["xoxb", "123456789012", "123456789012", "a1B2".repeat(6)].join("-")],
  ["slack-webhook", "slack", `https://hooks.slack.com/services/${["T0123ABCD", "B0123ABCD", "a1B2".repeat(6)].join("/")}`],
  ["openai-api-key", "openai", `sk-proj-${"a1B_".repeat(18)}T3BlbkFJ${"a1B-".repeat(18)}`],
  ["openai-api-key", "openai", `sk-${"a1B2".repeat(5)}T3BlbkFJ${"a1B2".repeat(5)}`],
  ["anthropic-api-key", "anthropic", `sk-ant-api03-${"a1_".repeat(31)}AA`],
  ["sendgrid-api-key", "sendgrid", `SG.${"a1".repeat(11)}.${"a1B".repeat(14)}x`],
  ["npm-token", "npm", `npm_${"a1B2".repeat(9)}`],
  ["database-url", "database", `postgresql://admin:${"s3cr3t"}Pw@db.acme.io:5432/app`],
  ["database-url", "database", `mongodb+srv://admin:${"s3cr3t"}Pw@cluster0.acme.mongodb.net/app`],
  ["database-url", "database", `rediss://:${"s3cr3t"}Pw@cache.acme.io:6379`],
];

describe("scanText provider tokens", () => {
  it.each(PROVIDER_TOKENS)("finds a %s from %s as one critical, masked finding", (type, provider, token) => {
    const findings = scanText(`{"token":"${token}"}`, "app.js");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ type, provider, severity: "critical" });
    expect(findings[0].masked).not.toContain(token);
    expect(findings[0].masked.length).toBeLessThanOrEqual(11);
  });

  it("ignores a Sanity-like string that is part of a longer encoded blob", () => {
    const token = `sk${"aB3".repeat(59)}x`;
    expect(scanText(`${token}A`, "app.js")).toHaveLength(0);
    expect(scanText(`data:font/woff2;base64,d09GMg/${token}`, "app.js")).toHaveLength(0);
  });

  it.each([
    "postgres://user:password@db.example.com:5432/app",
    `postgres://admin:${"s3cr3t"}Pw@localhost:5432/app`,
    "postgres://${DB_USER}:${DB_PASS}@db.acme.io/app",
    "mysql://<user>:<pass>@db.acme.io/app",
    "postgres://db.acme.io:5432/app",
  ])("ignores database URLs without a real credential: %s", (url) => {
    expect(scanText(`connect with "${url}"`, "html")).toHaveLength(0);
  });
});

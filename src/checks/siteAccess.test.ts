import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRedirect, analyzeWwwAliasRedirect } from "./redirect.js";
import { runChecks } from "./runner.js";
import { siteAccessIssue } from "./siteAccess.js";
import type { RunChecksResult } from "./types.js";

const PAGE = '<!doctype html><html lang="en"><head><title>Home</title></head><body><main><h1>Home</h1></main></body></html>';

/** Runs the default checks, without dns, against a local site. */
async function scan(respond: (path: string, res: ServerResponse) => void): Promise<RunChecksResult & { requests: string[] }> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? "/");
    respond(req.url ?? "/", res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(join(tmpdir(), "flightcheck-access-"));
  try {
    const startUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const result = await runChecks({
      startUrl,
      crawl: { startUrl, outputPath: join(dir, "raw.json"), delayMs: 0, quiet: true },
      analyze: { reportPath: join(dir, "report.md"), reportJsonPath: join(dir, "report.json") },
    });
    return { ...result, requests };
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
}

const deny = (res: ServerResponse, status = 403): void => {
  res.statusCode = status;
  res.setHeader("content-type", "text/html");
  res.end("<html><body>Checking your browser</body></html>");
};

const findingIds = (result: RunChecksResult): string[] =>
  (result.outputs.analyze?.report.findings ?? []).map((finding) => finding.id).filter((id) => !/spf|dmarc/.test(id));

describe("a site that blocks the scanner", () => {
  it.each([401, 403, 429, 503])("gives one finding instead of false alarms when it always answers %i", async (status) => {
    const result = await scan((_path, res) => deny(res, status));

    expect(findingIds(result)).toEqual(["site-not-checked"]);
    const finding = result.outputs.analyze!.report.findings.find((entry) => entry.id === "site-not-checked");
    expect(finding).toMatchObject({ severity: "error" });
    expect(finding?.message).toContain(String(status));
    expect(result.results.find((entry) => entry.id === "robots-txt")?.status).toBe("skipped");
    expect(result.requests).toHaveLength(1);
    expect(result.outputs.analyze!.markdown).toContain("could not be checked");
    expect(result.outputs.analyze!.markdown).not.toContain("Nice work");
  });

  it("drops results that were collected after the site started blocking", async () => {
    let blocked = false;
    const result = await scan((path, res) => {
      if (path === "/robots.txt") blocked = true;
      if (blocked) return deny(res);
      res.setHeader("content-type", "text/html");
      res.end(path === "/sitemap.xml" ? "" : PAGE);
    });

    const status = Object.fromEntries(result.results.map((entry) => [entry.id, entry.status]));
    expect(status).toMatchObject({
      crawl: "success",
      "security-headers": "success",
      "robots-txt": "failure",
      "agent-ready": "skipped",
      sitemap: "skipped",
      "public-files": "skipped",
      analyze: "success",
    });
    const ids = findingIds(result);
    expect(ids).toContain("site-not-checked");
    expect(ids).toContain("missing-csp");
    expect(ids.filter((id) => /^(robots|agent|sitemap|public-files)/.test(id))).toEqual([]);
  });

  it("does not report anything as unchecked on a normal site", async () => {
    const result = await scan((path, res) => {
      res.statusCode = path === "/" ? 200 : 404;
      res.setHeader("content-type", "text/html");
      res.end(path === "/" ? PAGE : "Not found");
    });

    expect(findingIds(result)).not.toContain("site-not-checked");
    expect(findingIds(result)).toContain("robots-missing");
  });
});

describe("redirect targets that block the scanner", () => {
  const redirect = {
    url: "https://example.com/",
    status: 308,
    location: "https://www.example.com/",
    resolvedTarget: "https://www.example.com/",
    headers: { "strict-transport-security": "max-age=31536000" },
    targetStatus: 403,
  };

  it("reports a blocked target as not checked instead of unreachable", () => {
    expect(analyzeRedirect(redirect).issues).toEqual([
      expect.objectContaining({ id: "redirect-target-not-checked", severity: "review" }),
    ]);
  });

  it("does not call the www alias target unreachable when it blocks the scanner", () => {
    expect(analyzeWwwAliasRedirect("https://www.example.com/", redirect)).toEqual([]);
  });

  it("does not claim that a blocked alternate host lacks a redirect", () => {
    const issues = analyzeWwwAliasRedirect("https://www.example.com/", {
      ...redirect,
      status: 403,
      location: null,
      resolvedTarget: null,
      targetStatus: null,
    });
    expect(issues).toEqual([expect.objectContaining({ id: "redirect-www-alias-not-checked", severity: "review" })]);
  });
});

describe("siteAccessIssue", () => {
  const issueFor = (status: number | null) =>
    siteAccessIssue({ url: "https://www.example.com/", status, unchecked: ["crawl"] });

  it("explains how to let the scanner through on Vercel when the site blocks it", () => {
    const { fix } = issueFor(403);
    expect(fix).toContain("`vercel firewall system-bypass add <your IP> --domain www.example.com`");
    expect(fix).toContain("Pro or Enterprise");
    expect(fix).toContain("https://vercel.com/docs/cli/firewall");
  });

  it.each([null, 503])("does not mention a firewall when the status is %s", (status) => {
    expect(issueFor(status).fix).not.toContain("firewall");
  });
});

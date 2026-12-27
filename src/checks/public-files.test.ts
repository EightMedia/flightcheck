import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCheck, runChecks } from "./runner.js";
import { runPublicFilesCheck, type PublicFilesCheckOptions, type PublicFilesCheckResult } from "./public-files.js";

type Route = { body: string | Buffer; type?: string; status?: number; location?: string; headers?: Record<string, string> };

const HOMEPAGE = '<html><script src="/app.js"></script><script src="/vendor.js?v=2"></script></html>';

async function check(
  routes: Record<string, Route>,
  fallback: Route | ((path: string) => Route) = { body: "Not found", status: 404 },
  options?: PublicFilesCheckOptions
): Promise<{ result: PublicFilesCheckResult; requests: string[] }> {
  const requests: string[] = [];
  const all: Record<string, Route> = { "/": { body: HOMEPAGE, type: "text/html" }, ...routes };
  const server = createServer((req, res) => {
    const path = req.url ?? "/";
    requests.push(path);
    const route = all[path] ?? (typeof fallback === "function" ? fallback(path) : fallback);
    res.statusCode = route.status ?? 200;
    res.setHeader("content-type", route.type ?? "application/octet-stream");
    for (const [name, value] of Object.entries(route.headers ?? {})) res.setHeader(name, value);
    if (route.location) res.setHeader("location", route.location);
    res.end(route.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    return { result: await runPublicFilesCheck(`http://127.0.0.1:${port}/nl`, options), requests };
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("runPublicFilesCheck", () => {
  it("reports nothing when the files do not exist", async () => {
    const { result } = await check({});
    expect(result.issues).toEqual([]);
    expect(result.exposed).toEqual([]);
    expect(result.unchecked).toEqual([]);
  });

  it.each([403, 429, 503])("reports that nothing could be checked when the site answers everything with %i", async (status) => {
    const { result } = await check({}, { body: "Denied", status });
    expect(result.unchecked).toContain("/.env");
    expect(result.unchecked).toContain("/app.js.map");
    expect(result.issues).toEqual([expect.objectContaining({ id: "public-files-not-checked", severity: "review" })]);
  });

  it("does not finish as a success when files could not be checked", async () => {
    const server = createServer((_req, res) => {
      res.statusCode = 403;
      res.end("Denied");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const outcome = await runCheck("public-files", { startUrl: `http://127.0.0.1:${port}/` });
    server.closeAllConnections();
    server.close();
    expect(outcome.status).toBe("failure");
    expect(outcome.error).toContain("could not be checked");
  });

  it("reports source maps as unchecked when the homepage itself is blocked", async () => {
    const { result } = await check({ "/": { body: "Denied", status: 403 } });
    expect(result.unchecked).toEqual(["source maps"]);
  });

  it("treats a 403 on only the sensitive paths as protected", async () => {
    const { result } = await check({ "/.env": { body: "Forbidden", status: 403 }, "/.git/HEAD": { body: "", status: 403 } });
    expect(result.unchecked).toEqual([]);
    expect(result.issues).toEqual([]);
  });

  it("still reports an exposed file when other paths are blocked", async () => {
    const { result } = await check({ "/.env": { body: "A=1\n" } }, { body: "Denied", status: 403 });
    expect(result.issues.map((entry) => entry.id)).toEqual(["exposed-env-file", "public-files-not-checked"]);
  });

  it.each<[string, string, Route]>([
    ["/.env", "exposed-env-file", { body: "# local\nDATABASE_HOST=db.acme.io\n" }],
    ["/.env.production", "exposed-env-file", { body: "export API_HOST=acme.io\n" }],
    ["/.git/HEAD", "exposed-git-directory", { body: "ref: refs/heads/main\n" }],
    ["/.git/HEAD", "exposed-git-directory", { body: `${"a1".repeat(20)}\n` }],
    ["/backup.sql", "exposed-backup-file", { body: "-- MySQL dump 10.13\nCREATE TABLE `users` (id int);" }],
    ["/backup.zip", "exposed-backup-file", { body: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]) }],
    ["/backup.tar.gz", "exposed-backup-file", { body: Buffer.from([0x1f, 0x8b, 0x08, 0x00]) }],
  ])("reports %s as critical %s", async (path, id, route) => {
    const { result } = await check({ [path]: route });
    expect(result.exposed).toEqual([path]);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({ id, severity: "critical" });
    expect(result.issues[0].message).toContain(path);
  });

  it("never copies file contents into the result", async () => {
    const { result } = await check({ "/.env": { body: "API_HOST=do-not-copy-me\n" } });
    expect(result.issues).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("do-not-copy-me");
  });

  it("ignores a site that answers every path with its HTML page", async () => {
    const { result } = await check(
      {},
      { body: "<!doctype html><html><script>\nVERSION=1\n</script></html>", type: "text/html" }
    );
    expect(result.issues).toEqual([]);
  });

  it("ignores redirects, even when the target looks like the file", async () => {
    const { result } = await check({
      "/.env": { body: "", status: 302, location: "/elsewhere" },
      "/elsewhere": { body: "API_HOST=acme.io\n" },
    });
    expect(result.issues).toEqual([]);
  });

  it("groups source maps of same-origin homepage scripts into one warning", async () => {
    const map = { body: '{"version":3,"sources":["src/app.ts"],"mappings":"AAAA"}', type: "application/json" };
    const { result } = await check({ "/app.js.map": map, "/vendor.js.map": map });
    expect(result.exposed).toEqual(["/app.js.map", "/vendor.js.map"]);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({ id: "exposed-source-maps", severity: "warning" });
    expect(result.issues[0].message).toContain("/app.js.map");
  });

  it("requests sensitive paths last, because firewalls start blocking after them", async () => {
    const { requests } = await check({});
    expect(requests.indexOf("/app.js.map")).toBeLessThan(requests.indexOf("/.env"));
  });

  it("caps the number of requests on a page with many scripts", async () => {
    const body = Array.from({ length: 200 }, (_, index) => `<script src="/chunk-${index}.js"></script>`).join("");
    const { requests } = await check({ "/": { body, type: "text/html" } });
    expect(requests.filter((path) => path.endsWith(".js.map"))).toHaveLength(5);
    expect(requests.length).toBeLessThanOrEqual(15);
  });

  it("only looks for a WordPress backup on a WordPress site", async () => {
    const plain = await check({});
    expect(plain.requests).not.toContain("/wp-config.php.bak");
    const { result } = await check({
      "/": { body: '<html><link href="/wp-content/themes/acme/style.css"></html>', type: "text/html" },
      "/wp-config.php.bak": { body: "<?php define('DB_NAME', 'acme');" },
    });
    expect(result.exposed).toEqual(["/wp-config.php.bak"]);
  });

  it("stops sending requests once the site blocks everything", async () => {
    const { result, requests } = await check({}, { body: "Denied", status: 403 });
    expect(requests).toEqual(["/", "/app.js.map", "/vendor.js.map", "/.env", "/.env.local", "/.env.production", "/flightcheck-control-request.txt"]);
    expect(result.unchecked).toContain("/backup.zip");
  });

  it("keeps a protected path apart from a block that starts later", async () => {
    let blocked = false;
    const { result } = await check({ "/.env": { body: "Forbidden", status: 403 } }, (path) => {
      blocked ||= path === "/dump.sql";
      return blocked ? { body: "Denied", status: 403 } : { body: "Not found", status: 404 };
    });
    expect(result.unchecked).not.toContain("/.env");
    expect(result.unchecked).toContain("/backup.zip");
  });

  it("explains how to let the scanner through on Vercel", async () => {
    const { result } = await check({}, { body: "Denied", status: 403 });
    expect(result.issues[0].fix).toContain("vercel firewall system-bypass add");
  });
});

describe("hosts that only serve build output", () => {
  const MAP = { body: '{"version":3,"sources":["src/app.ts"],"mappings":"AAAA"}', type: "application/json" };
  const homepage = (headers: Record<string, string>): Route => ({ body: HOMEPAGE, type: "text/html", headers });

  it.each([
    ["Vercel", { "x-vercel-id": "fra1::abc" }],
    ["Netlify", { server: "Netlify" }],
    ["Netlify", { "x-nf-request-id": "01ABC" }],
  ])("requests only source maps on %s", async (host, headers) => {
    const { result, requests } = await check({ "/": homepage(headers), "/.env": { body: "A=1\n" }, "/app.js.map": MAP });
    expect(requests).toEqual(["/", "/app.js.map", "/vendor.js.map"]);
    expect(result.skipped).toMatchObject({ host });
    expect(result.skipped?.paths).toContain("/.env");
    expect(result.unchecked).toEqual([]);
    expect(result.issues.map((entry) => entry.id)).toEqual(["exposed-source-maps"]);
  });

  it("requests sensitive paths on Vercel when asked to", async () => {
    const { result } = await check(
      { "/": homepage({ "x-vercel-id": "fra1::abc" }), "/.env": { body: "A=1\n" } },
      undefined,
      { checkSensitiveFiles: true }
    );
    expect(result.exposed).toEqual(["/.env"]);
    expect(result.skipped).toBeUndefined();
  });

  it("requests sensitive paths on other hosts", async () => {
    const { result } = await check({ "/": homepage({ server: "nginx" }), "/.env": { body: "A=1\n" } });
    expect(result.exposed).toEqual(["/.env"]);
    expect(result.skipped).toBeUndefined();
  });

  it.each([
    [undefined, true],
    [{ checkSensitiveFiles: true }, false],
  ])("explains the skipped files in the report with options %o: %s", async (publicFiles, explained) => {
    const server = createServer((req, res) => {
      res.setHeader("x-vercel-id", "fra1::abc");
      res.setHeader("content-type", "text/html");
      res.statusCode = req.url === "/" ? 200 : 404;
      res.end("<h1>Home</h1>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const dir = mkdtempSync(join(tmpdir(), "flightcheck-host-"));
    try {
      const startUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      const { results, outputs } = await runChecks({
        startUrl,
        checks: ["crawl", "public-files", "analyze"],
        crawl: { startUrl, outputPath: join(dir, "raw.json"), delayMs: 0, quiet: true },
        analyze: { reportPath: join(dir, "report.md"), reportJsonPath: join(dir, "report.json") },
        publicFiles,
      });
      expect(results.find((entry) => entry.id === "public-files")?.status).toBe("success");
      const { markdown, report } = outputs.analyze!;
      expect(Boolean(report.analysis.skippedFiles)).toBe(explained);
      expect(markdown.includes("Not checked on Vercel")).toBe(explained);
      expect(markdown.includes("--check-sensitive-files")).toBe(explained);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { runPublicFilesCheck, type PublicFilesCheckResult } from "./public-files.js";

type Route = { body: string | Buffer; type?: string; status?: number; location?: string };

const HOMEPAGE = '<html><script src="/app.js"></script><script src="/vendor.js?v=2"></script></html>';

async function check(
  routes: Record<string, Route>,
  fallback: Route = { body: "Not found", status: 404 }
): Promise<{ result: PublicFilesCheckResult; requests: string[] }> {
  const requests: string[] = [];
  const all: Record<string, Route> = { "/": { body: HOMEPAGE, type: "text/html" }, ...routes };
  const server = createServer((req, res) => {
    const path = req.url ?? "/";
    requests.push(path);
    const route = all[path] ?? fallback;
    res.statusCode = route.status ?? 200;
    res.setHeader("content-type", route.type ?? "application/octet-stream");
    if (route.location) res.setHeader("location", route.location);
    res.end(route.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    return { result: await runPublicFilesCheck(`http://127.0.0.1:${port}/nl`), requests };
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
  });

  it.each<[string, string, Route]>([
    ["/.env", "exposed-env-file", { body: "# local\nDATABASE_HOST=db.acme.io\n" }],
    ["/.env.production", "exposed-env-file", { body: "export API_HOST=acme.io\n" }],
    ["/.git/HEAD", "exposed-git-directory", { body: "ref: refs/heads/main\n" }],
    ["/.git/HEAD", "exposed-git-directory", { body: `${"a1".repeat(20)}\n` }],
    ["/backup.sql", "exposed-backup-file", { body: "-- MySQL dump 10.13\nCREATE TABLE `users` (id int);" }],
    ["/backup.zip", "exposed-backup-file", { body: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]) }],
    ["/backup.tar.gz", "exposed-backup-file", { body: Buffer.from([0x1f, 0x8b, 0x08, 0x00]) }],
    ["/wp-config.php.bak", "exposed-backup-file", { body: "<?php define('DB_NAME', 'acme');" }],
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

  it("caps the number of requests on a page with many scripts", async () => {
    const body = Array.from({ length: 200 }, (_, index) => `<script src="/chunk-${index}.js"></script>`).join("");
    const { requests } = await check({ "/": { body, type: "text/html" } });
    expect(requests.filter((path) => path.endsWith(".js.map"))).toHaveLength(20);
    expect(requests.length).toBeLessThanOrEqual(35);
  });
});

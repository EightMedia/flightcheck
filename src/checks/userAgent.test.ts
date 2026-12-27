import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { getPackageVersion } from "../version.js";
import { runChecks } from "./runner.js";

it("identifies every request as flightcheck, never as a browser", async () => {
  const userAgents = new Map<string, Set<string>>();
  const server = createServer((req, res) => {
    const path = req.url ?? "/";
    const agent = req.headers["user-agent"] ?? "(none)";
    userAgents.set(agent, (userAgents.get(agent) ?? new Set()).add(path));
    if (path === "/old") {
      res.statusCode = 302;
      res.setHeader("location", "/new");
      return res.end();
    }
    res.statusCode = ["/", "/new", "/app.js"].includes(path) ? 200 : 404;
    res.setHeader("content-type", path === "/app.js" ? "text/javascript" : "text/html");
    res.end('<!doctype html><html><body><h1>Home</h1><a href="/old">Old</a><script src="/app.js"></script></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(join(tmpdir(), "flightcheck-agent-"));
  try {
    const startUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const { outputs } = await runChecks({
      startUrl,
      crawl: { startUrl, outputPath: join(dir, "raw.json"), delayMs: 0, quiet: true, respectRobotsTxt: true },
      analyze: { reportPath: join(dir, "report.md"), reportJsonPath: join(dir, "report.json") },
    });
    expect(outputs.crawl?.records.map((record) => new URL(record.url).pathname)).toEqual(["/", "/new"]);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }

  expect([...userAgents.keys()]).toEqual([
    `flightcheck/${getPackageVersion()} (+https://github.com/EightMedia/flightcheck)`,
  ]);
});

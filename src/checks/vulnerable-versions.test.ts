import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runVulnerableVersionsCheck } from "./vulnerable-versions.js";

/** Stand-in for the npm and WordPress.org endpoints, answering in their documented format. */
let responses: Record<string, unknown>;
let requests: Array<{ path: string; body: string }>;
let endpoints: { npm: string; wordpress: string };
let close: () => void;

beforeEach(async () => {
  responses = {};
  requests = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const path = req.url ?? "";
      requests.push({ path, body });
      if (!(path in responses)) res.statusCode = 503;
      res.end(JSON.stringify(responses[path] ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  endpoints = { npm: `http://127.0.0.1:${port}/npm`, wordpress: `http://127.0.0.1:${port}/wp` };
  close = () => {
    server.closeAllConnections();
    server.close();
  };
});
afterEach(() => close());

const advisory = (id: string, severity: string) => ({ url: `https://github.com/advisories/${id}`, title: id, severity });

describe("runVulnerableVersionsCheck", () => {
  it("makes no requests when the site shows no versions", async () => {
    const result = await runVulnerableVersionsCheck([], { endpoints });
    expect(result).toEqual({ libraries: [], unchecked: [], issues: [] });
    expect(requests).toEqual([]);
  });

  it("asks npm once for all libraries and sends only names and versions", async () => {
    responses["/npm"] = {};
    await runVulnerableVersionsCheck(
      [
        { name: "jquery", version: "3.4.1" },
        { name: "jquery", version: "3.7.1" },
        { name: "next", version: "15.1.2" },
      ],
      { endpoints }
    );
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0].body)).toEqual({ jquery: ["3.4.1", "3.7.1"], next: ["15.1.2"] });
  });

  it("reports one issue per library with the highest severity and its advisories", async () => {
    responses["/npm"] = { next: [advisory("GHSA-low", "low"), advisory("GHSA-crit", "critical")] };
    const { issues } = await runVulnerableVersionsCheck([{ name: "next", version: "15.1.2" }], { endpoints });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ id: "vulnerable-next", severity: "critical" });
    expect(issues[0].message).toContain("next 15.1.2");
    expect(issues[0].message).toContain("2 known");
    expect(issues[0].message).toContain("GHSA-crit");
  });

  it.each([
    ["high", "error"],
    ["moderate", "warning"],
    ["low", "review"],
  ])("maps %s advisories to %s", async (npmSeverity, severity) => {
    responses["/npm"] = { jquery: [advisory("GHSA-x", npmSeverity)] };
    const { issues } = await runVulnerableVersionsCheck([{ name: "jquery", version: "3.4.1" }], { endpoints });
    expect(issues[0].severity).toBe(severity);
  });

  it("reports a WordPress version that WordPress.org marks as insecure", async () => {
    responses["/wp"] = { "6.4.1": "insecure", "6.8.3": "latest", "6.7.4": "outdated" };
    const insecure = await runVulnerableVersionsCheck([{ name: "wordpress", version: "6.4.1" }], { endpoints });
    expect(insecure.issues).toEqual([expect.objectContaining({ id: "vulnerable-wordpress", severity: "error" })]);
    const outdated = await runVulnerableVersionsCheck([{ name: "wordpress", version: "6.7.4" }], { endpoints });
    expect(outdated.issues).toEqual([]);
  });

  it("lists libraries it could not check, and still reports the rest", async () => {
    responses["/npm"] = { jquery: [advisory("GHSA-x", "moderate")] };
    const result = await runVulnerableVersionsCheck(
      [
        { name: "wordpress", version: "6.4.1" },
        { name: "jquery", version: "3.4.1" },
      ],
      { endpoints }
    );
    expect(result.unchecked).toEqual(["wordpress 6.4.1"]);
    expect(result.issues).toEqual([
      expect.objectContaining({ id: "vulnerable-jquery" }),
      expect.objectContaining({ id: "vulnerable-versions-not-checked", severity: "review" }),
    ]);
  });
});

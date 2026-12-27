import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import * as dns from "node:dns";
import { analyzeDnsRecords } from "./dns.js";

describe("analyzeDnsRecords", () => {
  beforeEach(() => {
    vi.spyOn(dns.promises, "resolve4").mockResolvedValue(["93.184.216.34"]);
    vi.spyOn(dns.promises, "resolve6").mockResolvedValue([]);
    vi.spyOn(dns.promises, "resolveCname").mockRejectedValue(Object.assign(new Error("ENODATA"), { code: "ENODATA" }));
    vi.spyOn(dns.promises, "resolveMx").mockResolvedValue([{ exchange: "mail.example.com", priority: 10 }]);
    vi.spyOn(dns.promises, "resolveTxt").mockResolvedValue([
      ["v=spf1 include:_spf.example.com ~all"],
      ["v=DMARC1; p=reject; rua=mailto:dmarc@example.com"],
    ]);
    vi.spyOn(dns.promises, "resolveNs").mockResolvedValue(["ns1.example.com", "ns2.example.com"]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves A records for the hostname", async () => {
    const result = await analyzeDnsRecords("example.com");

    expect(result.hostname).toBe("example.com");
    expect(result.records.a).toEqual(["93.184.216.34"]);
    expect(dns.promises.resolve4).toHaveBeenCalledWith("example.com");
  });

  it("collects MX records", async () => {
    const result = await analyzeDnsRecords("example.com");

    expect(result.records.mx).toEqual([{ exchange: "mail.example.com", priority: 10 }]);
  });

  it("detects SPF and DMARC from TXT records", async () => {
    const result = await analyzeDnsRecords("example.com");

    expect(result.mail.spf).toContain("v=spf1");
    expect(result.mail.dmarc).toContain("v=DMARC1");
  });

  it("flags missing SPF as warning", async () => {
    vi.spyOn(dns.promises, "resolveTxt").mockResolvedValue([["google-site-verification=abc"]]);

    const result = await analyzeDnsRecords("example.com");

    expect(result.issues).toContainEqual(
      expect.objectContaining({
        id: "missing-spf",
        severity: "warning",
      })
    );
  });

  it("flags missing DMARC as warning", async () => {
    vi.spyOn(dns.promises, "resolveTxt").mockResolvedValue([["v=spf1 include:_spf.example.com ~all"]]);

    const result = await analyzeDnsRecords("example.com");

    expect(result.issues).toContainEqual(
      expect.objectContaining({
        id: "missing-dmarc",
        severity: "warning",
      })
    );
  });

  it("skips SPF and DMARC warnings on Vercel and Netlify preview domains", async () => {
    vi.spyOn(dns.promises, "resolveTxt").mockResolvedValue([["google-site-verification=abc"]]);

    const vercel = await analyzeDnsRecords("https://staywoud.vercel.app/");
    const netlify = await analyzeDnsRecords("https://my-site.netlify.app/");

    expect(vercel.issues.find((entry) => entry.id === "missing-spf")).toBeUndefined();
    expect(vercel.issues.find((entry) => entry.id === "missing-dmarc")).toBeUndefined();
    expect(netlify.issues.find((entry) => entry.id === "missing-spf")).toBeUndefined();
    expect(netlify.issues.find((entry) => entry.id === "missing-dmarc")).toBeUndefined();
  });

  it("extracts hostname from a full URL", async () => {
    await analyzeDnsRecords("https://www.example.com/path");

    expect(dns.promises.resolve4).toHaveBeenCalledWith("www.example.com");
  });

  it("does not report missing mail records when the DNS lookup itself fails", async () => {
    vi.spyOn(dns.promises, "resolveTxt").mockRejectedValue(Object.assign(new Error("timeout"), { code: "ETIMEOUT" }));

    const result = await analyzeDnsRecords("example.com");

    expect(result.issues).toEqual([]);
  });

  it("reports missing mail records when DNS answers that there are none", async () => {
    vi.spyOn(dns.promises, "resolveTxt").mockRejectedValue(Object.assign(new Error("none"), { code: "ENODATA" }));

    const result = await analyzeDnsRecords("example.com");

    expect(result.issues.map((entry) => entry.id)).toEqual(["missing-spf", "missing-dmarc"]);
  });

  it("looks up mail records on the domain, not on its www host", async () => {
    const lookup = vi.spyOn(dns.promises, "resolveTxt").mockImplementation(async (name: string) => {
      if (name === "example.com") return [["v=spf1 -all"]];
      if (name === "_dmarc.example.com") return [["v=DMARC1; p=none"]];
      throw Object.assign(new Error("none"), { code: "ENOTFOUND" });
    });

    const result = await analyzeDnsRecords("https://www.example.com");

    expect(result.issues).toEqual([]);
    expect(lookup).toHaveBeenCalledWith("_dmarc.example.com");
  });

  it.each([
    ["DMARC", "multiple-dmarc", { "example.com": ["v=spf1 -all"], "_dmarc.example.com": ["v=DMARC1; p=quarantine", "v=DMARC1;p=none;"] }],
    ["SPF", "multiple-spf", { "example.com": ["v=spf1 -all", "v=spf1 ~all"], "_dmarc.example.com": ["v=DMARC1; p=none"] }],
  ])("reports more than one %s record, because receivers then ignore all of them", async (_name, id, zone) => {
    vi.spyOn(dns.promises, "resolveTxt").mockImplementation(async (name: string) =>
      ((zone as Record<string, string[]>)[name] ?? []).map((record) => [record])
    );

    const result = await analyzeDnsRecords("https://www.example.com");

    expect(result.issues).toEqual([expect.objectContaining({ id, severity: "warning" })]);
  });
});

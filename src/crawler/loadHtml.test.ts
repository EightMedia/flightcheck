import { describe, expect, it } from "vitest";
import { extractInternalLinks, extractVerificationRecord } from "./extractors.js";
import { loadHtml, MAX_HTML_DEPTH } from "./loadHtml.js";

function nested(depth: number, content = ""): string {
  return `<!doctype html><html lang="en"><body>${"<div>".repeat(depth)}${content}${"</div>".repeat(depth)}</body></html>`;
}

describe("loadHtml", () => {
  it("leaves normally nested pages untouched", () => {
    const html = nested(100, "<a href='/about'>About</a>");
    const { $, truncated } = loadHtml(html);
    expect(truncated).toBe(false);
    expect($("div")).toHaveLength(100);
    expect($("a").attr("href")).toBe("/about");
  });

  it("drops only what is nested deeper than the limit", () => {
    const html = nested(5_000, "<i></i>").replace("</body>", "<p>After</p></body>");
    const { $, truncated } = loadHtml(html);
    expect(truncated).toBe(true);
    expect($("div")).toHaveLength(MAX_HTML_DEPTH - 2); // html and body are levels 1 and 2
    expect($("i")).toHaveLength(0);
    expect($("p").text()).toBe("After");
  });

  it("notes truncated pages in the record and keeps shallow results", () => {
    const html = nested(5_000).replace("<body>", "<body><h1>Title</h1><a href='/about'>About</a>");
    const record = extractVerificationRecord(html, "https://example.com", 200, "text/html");
    expect(record.h1).toBe("Title");
    expect(record.note).toContain(`${MAX_HTML_DEPTH} levels`);
    expect([...extractInternalLinks(html, "https://example.com", "https://example.com")]).toEqual([
      "https://example.com/about",
    ]);
  });

  it("does not set a note on normal pages", () => {
    const record = extractVerificationRecord(nested(10), "https://example.com", 200, "text/html");
    expect(record.note).toBeUndefined();
  });

  it("extracts an extremely nested page without blocking", () => {
    // Took about 25 seconds before the depth limit.
    const html = `<body>${"<b>".repeat(50_000)}`;
    const start = performance.now();
    extractVerificationRecord(html, "https://example.com", 200, "text/html");
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  it("extracts a picture with very many children without blocking", () => {
    // Took about 10 seconds when the sources were searched again for every image.
    const html = `<body><picture>${"<source>".repeat(1_000)}${"<img>".repeat(1_000)}</picture>`;
    const start = performance.now();
    const record = extractVerificationRecord(html, "https://example.com", 200, "text/html");
    expect(record.images?.issues).toHaveLength(1_000);
    expect(performance.now() - start).toBeLessThan(5_000);
  });
});

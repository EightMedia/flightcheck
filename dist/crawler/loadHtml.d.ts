import * as cheerio from "cheerio";
/** Deepest element nesting that is analyzed. Browsers cap the DOM at a similar depth. */
export declare const MAX_HTML_DEPTH = 512;
/**
 * Parse crawled HTML for querying. Selector queries in cheerio's dependencies
 * (`domutils` < 4.1) take quadratic time in the nesting depth, so an extremely
 * nested page could block the crawl. Always use this instead of `cheerio.load`.
 */
export declare function loadHtml(html: string): {
    $: cheerio.CheerioAPI;
    truncated: boolean;
};
//# sourceMappingURL=loadHtml.d.ts.map
import { type CheckIssue } from "./issues.js";
export type SitemapSourceResult = {
    url: string;
    status: number | null;
    pageUrls: string[];
};
export type SitemapCheckResult = {
    sources: SitemapSourceResult[];
    sitemapPageUrls: string[];
    crawledUrls: string[];
    inSitemapNotCrawled: string[];
    crawledNotInSitemap: string[];
    /** Sitemap URLs that answered 404 or 410. */
    brokenInSitemap: string[];
    mismatchPercent: number;
    issues: CheckIssue[];
};
export type AnalyzeSitemapCompareInput = {
    sources: SitemapSourceResult[];
    crawledUrls: string[];
    /** HTTP status per crawled URL; URLs without a status count as normal pages. */
    crawledStatuses?: Record<string, number | null>;
    /** The crawl stopped at its page limit, so sitemap URLs that were not crawled say nothing. */
    crawlLimitReached?: boolean;
    mismatchThresholdPercent?: number;
    excludePatterns?: string[];
};
export declare function analyzeSitemapCompare(input: AnalyzeSitemapCompareInput): SitemapCheckResult;
export declare function discoverSitemapCandidates(origin: string, robotsSitemapUrls?: string[]): string[];
export declare function loadSitemapSources(candidateUrls: string[], origin: string, timeoutMs: number): Promise<SitemapSourceResult[]>;
export type RunSitemapCheckOptions = {
    startUrl: string;
    crawledUrls: string[];
    crawledStatuses?: Record<string, number | null>;
    crawlLimitReached?: boolean;
    robotsSitemapUrls?: string[];
    timeoutMs?: number;
    mismatchThresholdPercent?: number;
    excludePatterns?: string[];
};
export type SitemapCheckOptions = Pick<RunSitemapCheckOptions, "timeoutMs" | "mismatchThresholdPercent" | "excludePatterns">;
export declare function runSitemapCheck(options: RunSitemapCheckOptions): Promise<SitemapCheckResult>;
export declare function collectSitemapPageUrls(startUrl: string, timeoutMs: number, robotsSitemapUrls?: string[], customSitemapUrl?: string): Promise<string[]>;
//# sourceMappingURL=sitemap.d.ts.map
import { DEFAULT_SITEMAP_URL_SUFFIX, DEFAULT_TIMEOUT_MS, DEFAULT_USER_AGENT } from "../crawler/defaults.js";
import { collectUrlsFromSitemap } from "../crawler/sitemap.js";
import { matchesExcludePattern, normalizeUrl } from "../crawler/urlUtils.js";
import { issue, type CheckIssue } from "./issues.js";

const SITEMAP_URL_NOT_CRAWLED_TIP =
  "Probable cause: sitemap URLs must match crawled URLs exactly, including hostname (apex vs www). " +
  "These URLs were not crawled — check page limits, robots blocks, stale sitemap entries, or a failing sitemap regeneration job (cron).";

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

const MAX_LISTED_URLS = 10;

function listUrls(urls: string[]): string {
  const more = urls.length > MAX_LISTED_URLS ? `, and ${urls.length - MAX_LISTED_URLS} more` : "";
  return urls.slice(0, MAX_LISTED_URLS).join(", ") + more;
}

function filterComparableUrls(urls: string[], excludePatterns: string[]): string[] {
  const normalized = [...new Set(urls.map((url) => normalizeUrl(url)))];
  if (excludePatterns.length === 0) return normalized;
  return normalized.filter((url) => !matchesExcludePattern(url, excludePatterns));
}

export function analyzeSitemapCompare(input: AnalyzeSitemapCompareInput): SitemapCheckResult {
  const threshold = input.mismatchThresholdPercent ?? 10;
  const excludePatterns = input.excludePatterns ?? [];
  const issues: CheckIssue[] = [];

  for (const source of input.sources) {
    if (source.status === null || source.status >= 400) {
      issues.push(
        issue(
          "sitemap-unreachable",
          "error",
          `Sitemap not reachable: ${source.url} (${source.status ?? "unreachable"}).`,
          `Ensure ${source.url} returns HTTP 200 with a valid XML sitemap or sitemap index.`
        )
      );
    }
  }

  const successfulSources = input.sources.filter(
    (source) => source.status !== null && source.status >= 200 && source.status < 300
  );

  if (successfulSources.length === 0) {
    issues.push(
      issue(
        "sitemap-missing",
        "error",
        "No sitemap found.",
        "Publish /sitemap.xml (or reference it from robots.txt) and make sure it returns HTTP 200."
      )
    );
    return {
      sources: input.sources,
      sitemapPageUrls: [],
      crawledUrls: filterComparableUrls(input.crawledUrls, excludePatterns),
      inSitemapNotCrawled: [],
      crawledNotInSitemap: [],
      brokenInSitemap: [],
      mismatchPercent: 0,
      issues,
    };
  }

  const sitemapPageUrls = filterComparableUrls(
    successfulSources.flatMap((source) => source.pageUrls),
    excludePatterns
  );
  const crawledUrls = filterComparableUrls(input.crawledUrls, excludePatterns);

  if (sitemapPageUrls.length === 0) {
    issues.push(
      issue(
        "sitemap-empty",
        "error",
        "Sitemap was reachable but contained no page URLs (check sitemap index nesting and host aliases such as apex vs www).",
        "Populate the sitemap with page `<loc>` entries, or fix nested sitemap indexes and apex/www host mismatches."
      )
    );
    return {
      sources: input.sources,
      sitemapPageUrls,
      crawledUrls,
      inSitemapNotCrawled: [],
      crawledNotInSitemap: crawledUrls,
      brokenInSitemap: [],
      mismatchPercent: crawledUrls.length === 0 ? 0 : 100,
      issues,
    };
  }

  const sitemapSet = new Set(sitemapPageUrls);
  const crawledSet = new Set(crawledUrls);

  const inSitemapNotCrawled = sitemapPageUrls.filter((url) => !crawledSet.has(url));
  const statusOf = (url: string): number | null | undefined => input.crawledStatuses?.[url];
  // Dead links and blocked pages do not belong in a sitemap.
  const crawledNotInSitemap = crawledUrls.filter((url) => !sitemapSet.has(url) && (statusOf(url) ?? 200) < 400);
  const brokenInSitemap = sitemapPageUrls.filter((url) => statusOf(url) === 404 || statusOf(url) === 410);

  if (brokenInSitemap.length > 0) {
    issues.push(
      issue(
        "sitemap-broken-url",
        "error",
        `${brokenInSitemap.length} sitemap URL(s) no longer exist (404 or 410): ${listUrls(brokenInSitemap)}.`,
        "Remove these URLs from the sitemap, or restore or redirect the pages."
      )
    );
  }

  if (inSitemapNotCrawled.length > 0 && !input.crawlLimitReached) {
    issues.push(
      issue(
        "sitemap-url-not-crawled",
        "critical",
        `${inSitemapNotCrawled.length} sitemap URL(s) were not crawled. ${SITEMAP_URL_NOT_CRAWLED_TIP}`,
        "Remove stale sitemap entries, fix robots blocks, or raise --max-pages so listed URLs can be crawled."
      )
    );
  }

  if (crawledNotInSitemap.length > 0) {
    issues.push(
      issue(
        "sitemap-missing-crawled-url",
        "critical",
        `${crawledNotInSitemap.length} crawled URL(s) are missing from the sitemap: ${listUrls(crawledNotInSitemap)}.`,
        "Add the crawled URLs to the sitemap (or regenerate the sitemap from the live route set)."
      )
    );
  }

  const total = input.crawlLimitReached ? crawledUrls.length : new Set([...sitemapPageUrls, ...crawledUrls]).size;
  const mismatchCount = input.crawlLimitReached
    ? crawledNotInSitemap.length
    : new Set([...inSitemapNotCrawled, ...crawledNotInSitemap]).size;
  const mismatchPercent = total === 0 ? 0 : (mismatchCount / total) * 100;

  if (mismatchPercent > threshold) {
    issues.push(
      issue(
        "sitemap-mismatch-threshold",
        "critical",
        `Sitemap mismatch is ${mismatchPercent.toFixed(1)}% (threshold ${threshold}%). ` +
          "Sitemap URLs must match crawled URLs exactly, including hostname.",
        "Align sitemap hostnames and paths with the live site (apex vs www) and regenerate the sitemap."
      )
    );
  }

  return {
    sources: input.sources,
    sitemapPageUrls,
    crawledUrls,
    inSitemapNotCrawled,
    crawledNotInSitemap,
    brokenInSitemap,
    mismatchPercent,
    issues,
  };
}

export function discoverSitemapCandidates(origin: string, robotsSitemapUrls: string[] = []): string[] {
  const defaultSitemap = normalizeUrl(`${origin}${DEFAULT_SITEMAP_URL_SUFFIX}`);
  const candidates = [...robotsSitemapUrls.map((url) => normalizeUrl(url)), defaultSitemap];
  return [...new Set(candidates)];
}

async function probeSitemapStatus(url: string, timeoutMs: number): Promise<number | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": DEFAULT_USER_AGENT },
    });
    clearTimeout(timeout);
    return response.status;
  } catch {
    return null;
  }
}

export async function loadSitemapSources(
  candidateUrls: string[],
  origin: string,
  timeoutMs: number
): Promise<SitemapSourceResult[]> {
  const sources: SitemapSourceResult[] = [];

  for (const url of candidateUrls) {
    const status = await probeSitemapStatus(url, timeoutMs);
    if (status !== null && status >= 200 && status < 300) {
      const pageUrls = Array.from(await collectUrlsFromSitemap(url, origin, timeoutMs));
      sources.push({ url, status, pageUrls });
    } else {
      sources.push({ url, status, pageUrls: [] });
    }
  }

  return sources;
}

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

export type SitemapCheckOptions = Pick<
  RunSitemapCheckOptions,
  "timeoutMs" | "mismatchThresholdPercent" | "excludePatterns"
>;

export async function runSitemapCheck(options: RunSitemapCheckOptions): Promise<SitemapCheckResult> {
  const origin = new URL(normalizeUrl(options.startUrl)).origin;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const candidates = discoverSitemapCandidates(origin, options.robotsSitemapUrls);
  const sources = await loadSitemapSources(candidates, origin, timeoutMs);

  return analyzeSitemapCompare({
    sources,
    crawledUrls: options.crawledUrls,
    crawledStatuses: options.crawledStatuses,
    crawlLimitReached: options.crawlLimitReached,
    mismatchThresholdPercent: options.mismatchThresholdPercent,
    excludePatterns: options.excludePatterns,
  });
}

export async function collectSitemapPageUrls(
  startUrl: string,
  timeoutMs: number,
  robotsSitemapUrls: string[] = [],
  customSitemapUrl?: string
): Promise<string[]> {
  const origin = new URL(normalizeUrl(startUrl)).origin;
  const candidates = discoverSitemapCandidates(origin, robotsSitemapUrls);
  if (customSitemapUrl) {
    const normalized = normalizeUrl(customSitemapUrl);
    if (!candidates.includes(normalized)) {
      candidates.unshift(normalized);
    }
  }

  const pageUrls = new Set<string>();
  for (const candidate of candidates) {
    const urls = await collectUrlsFromSitemap(candidate, origin, timeoutMs);
    for (const url of urls) {
      pageUrls.add(url);
    }
  }

  return [...pageUrls];
}

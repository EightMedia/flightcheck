import { getPackageVersion } from "../version.js";

/** Default crawl budget; smart selection prefers root/list pages within this cap. */
export const DEFAULT_MAX_PAGES = 100;
export const DEFAULT_DELAY_MS = 500;
export const DEFAULT_TIMEOUT_MS = 10000;
export const DEFAULT_CONCURRENCY = 1;
export const DEFAULT_BURST_DELAY_MS = 0;
export const DEFAULT_OUTPUT_DIR = "./flightcheck";
export const DEFAULT_SITEMAP_URL_SUFFIX = "/sitemap.xml";
export const DEFAULT_MAX_SITEMAPS = 20;
export const DEFAULT_MAX_SITEMAP_URLS = 10000;
/** Sent with every request, and the name that robots.txt rules are matched against. */
export const DEFAULT_USER_AGENT = `flightcheck/${getPackageVersion()} (+https://github.com/EightMedia/flightcheck)`;

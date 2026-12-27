import { runAgentReadyCheck } from "./agent-ready.js";
import { runAnalyzeCheck } from "./analyze.js";
import { runCrawlCheck } from "./crawl.js";
import { runDnsCheck } from "./dns.js";
import { runPublicFilesCheck } from "./public-files.js";
import { runRobotsTxtCheck } from "./robots-txt.js";
import { runSecurityHeadersCheck } from "./security-headers.js";
import { runSitemapCheck } from "./sitemap.js";
import { runVulnerableVersionsCheck } from "./vulnerable-versions.js";
import { DEFAULT_MAX_PAGES } from "../crawler/defaults.js";
import { normalizeUrl } from "../crawler/urlUtils.js";
import { CHECK_IDS } from "./types.js";
export { CHECK_IDS };
export const CHECK_DEFINITIONS = {
    crawl: {
        id: "crawl",
        name: "Crawl",
        description: "Crawl pages and collect SEO, metadata, tracking, and security verification data.",
        dependencies: [],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            try {
                const data = await runCrawlCheck({
                    startUrl: context.startUrl,
                    ...context.options.crawl,
                });
                context.outputs.crawl = data;
                return {
                    id: "crawl",
                    status: "success",
                    data,
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "crawl",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    analyze: {
        id: "analyze",
        name: "Analyze",
        description: "Turn crawl JSON into structured report JSON + Markdown.",
        dependencies: ["crawl"],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            try {
                const crawlOutput = context.outputs.crawl;
                const redirectOnly = context.outputs.redirect?.redirectOnly ?? false;
                const withoutCrawl = redirectOnly || context.outputs.siteAccess !== undefined;
                const data = await runAnalyzeCheck({
                    ...context.options.analyze,
                    records: context.options.analyze?.records ??
                        crawlOutput?.records ??
                        (withoutCrawl ? [] : undefined),
                    inputPath: context.options.analyze?.inputPath ??
                        crawlOutput?.outputPath ??
                        (redirectOnly ? "redirect-only.json" : withoutCrawl ? "site-not-checked.json" : undefined),
                    reportPath: context.options.analyze?.reportPath,
                    reportJsonPath: context.options.analyze?.reportJsonPath,
                    tier1: {
                        redirect: context.outputs.redirect,
                        siteAccess: context.outputs.siteAccess,
                        securityHeaders: context.outputs.securityHeaders,
                        dns: context.outputs.dns,
                        robotsTxt: context.outputs.robotsTxt,
                        sitemap: context.outputs.sitemap,
                        agentReady: context.outputs.agentReady,
                        publicFiles: context.outputs.publicFiles,
                        vulnerableVersions: context.outputs.vulnerableVersions,
                        ...context.options.analyze?.tier1,
                    },
                    redirectOnly,
                });
                context.outputs.analyze = data;
                return {
                    id: "analyze",
                    status: "success",
                    data,
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "analyze",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    lighthouse: {
        id: "lighthouse",
        name: "Lighthouse",
        description: "Run Lighthouse performance, accessibility, and best-practices audits.",
        dependencies: [],
        implemented: false,
        run: async () => ({
            id: "lighthouse",
            status: "unsupported",
            error: "Lighthouse check is not implemented yet.",
            durationMs: 0,
        }),
    },
    "security-headers": {
        id: "security-headers",
        name: "Security headers",
        description: "Verify HTTP security headers such as CSP, HSTS, and X-Frame-Options.",
        dependencies: [],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            try {
                const data = await runSecurityHeadersCheck(context.startUrl);
                context.outputs.securityHeaders = data;
                return {
                    id: "security-headers",
                    status: "success",
                    data,
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "security-headers",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    dns: {
        id: "dns",
        name: "DNS ownership",
        description: "Verify DNS records and domain ownership signals.",
        dependencies: [],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            try {
                const data = await runDnsCheck(context.startUrl);
                context.outputs.dns = data;
                return {
                    id: "dns",
                    status: "success",
                    data,
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "dns",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    "robots-txt": {
        id: "robots-txt",
        name: "Robots.txt",
        description: "Report robots.txt presence, sitemap directives, and crawl blocks.",
        dependencies: [],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            try {
                const data = await runRobotsTxtCheck(context.startUrl);
                context.outputs.robotsTxt = data;
                return {
                    id: "robots-txt",
                    status: "success",
                    data,
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "robots-txt",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    sitemap: {
        id: "sitemap",
        name: "Sitemap",
        description: "Verify sitemap exists and matches crawled URLs.",
        dependencies: ["crawl"],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            const crawlOutput = context.outputs.crawl;
            if (!crawlOutput) {
                return {
                    id: "sitemap",
                    status: "skipped",
                    error: "Sitemap check requires crawl output.",
                    durationMs: Date.now() - startedAt,
                };
            }
            try {
                const crawledUrls = crawlOutput.records.map((record) => normalizeUrl(record.url));
                const data = await runSitemapCheck({
                    startUrl: context.startUrl,
                    crawledUrls,
                    crawledStatuses: Object.fromEntries(crawlOutput.records.map((record) => [normalizeUrl(record.url), record.status])),
                    crawlLimitReached: crawlOutput.records.length >= (context.options.crawl?.maxPages ?? DEFAULT_MAX_PAGES),
                    robotsSitemapUrls: context.outputs.robotsTxt?.sitemapUrls,
                    excludePatterns: context.options.sitemap?.excludePatterns ?? context.options.crawl?.excludePatterns,
                    mismatchThresholdPercent: context.options.sitemap?.mismatchThresholdPercent,
                    timeoutMs: context.options.sitemap?.timeoutMs,
                });
                context.outputs.sitemap = data;
                return {
                    id: "sitemap",
                    status: "success",
                    data,
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "sitemap",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    "agent-ready": {
        id: "agent-ready",
        name: "Agent readiness",
        description: "Check AI agent discoverability: Content Signals, AI bot rules, llms.txt, Markdown negotiation, Link headers, and well-known protocol cards.",
        dependencies: [],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            try {
                const data = await runAgentReadyCheck(context.startUrl);
                context.outputs.agentReady = data;
                return {
                    id: "agent-ready",
                    status: "success",
                    data,
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "agent-ready",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    "public-files": {
        id: "public-files",
        name: "Public files",
        description: "Detect publicly readable .env files, Git metadata, backups, and source maps.",
        dependencies: [],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            try {
                const data = await runPublicFilesCheck(context.startUrl, context.options.publicFiles);
                context.outputs.publicFiles = data;
                return {
                    id: "public-files",
                    status: data.unchecked.length > 0 ? "failure" : "success",
                    data,
                    ...(data.unchecked.length > 0 ? { error: `${data.unchecked.length} path(s) could not be checked.` } : {}),
                    durationMs: Date.now() - startedAt,
                };
            }
            catch (error) {
                return {
                    id: "public-files",
                    status: "failure",
                    error: error instanceof Error ? error.message : String(error),
                    durationMs: Date.now() - startedAt,
                };
            }
        },
    },
    "vulnerable-versions": {
        id: "vulnerable-versions",
        name: "Vulnerable versions",
        description: "Look up library and WordPress versions that the site shows in public vulnerability databases.",
        dependencies: ["crawl"],
        implemented: true,
        run: async (context) => {
            const startedAt = Date.now();
            const crawlOutput = context.outputs.crawl;
            if (!crawlOutput) {
                return {
                    id: "vulnerable-versions",
                    status: "skipped",
                    error: "Vulnerable versions check requires crawl output.",
                    durationMs: Date.now() - startedAt,
                };
            }
            const libraries = new Map(crawlOutput.records
                .flatMap((record) => record.security?.libraries ?? [])
                .map((library) => [`${library.name}@${library.version}`, library]));
            const data = await runVulnerableVersionsCheck([...libraries.values()]);
            context.outputs.vulnerableVersions = data;
            return {
                id: "vulnerable-versions",
                status: data.unchecked.length > 0 ? "failure" : "success",
                data,
                ...(data.unchecked.length > 0 ? { error: `Lookup failed for ${data.unchecked.join(", ")}.` } : {}),
                durationMs: Date.now() - startedAt,
            };
        },
    },
};
export function getCheckDefinition(id) {
    return CHECK_DEFINITIONS[id];
}
export function listChecks() {
    return CHECK_IDS.map((id) => CHECK_DEFINITIONS[id]);
}
export function listImplementedChecks() {
    return listChecks().filter((check) => check.implemented);
}
export async function runRegisteredCheck(context, id) {
    return CHECK_DEFINITIONS[id].run(context);
}

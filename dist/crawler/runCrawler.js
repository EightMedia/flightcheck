import { CheerioCrawler, Configuration, FileSystemStorageBackend, RequestQueue, log, LogLevel, serviceLocator, } from "crawlee";
import pino from "pino";
import { DEFAULT_BURST_DELAY_MS, DEFAULT_CONCURRENCY, DEFAULT_DELAY_MS, DEFAULT_MAX_PAGES, DEFAULT_TIMEOUT_MS, DEFAULT_USER_AGENT, } from "./defaults.js";
import { CHECK_GROUPS } from "./checkGroups.js";
import { cleanupRunStorageDir, createRunStoragePath } from "./crawleeStorage.js";
import { IdentifiedHttpClient } from "./httpClient.js";
import { extractInternalLinks, extractVerificationRecord } from "./extractors.js";
import { detectStackFromHtml } from "./stack.js";
import { extractSameOriginScripts } from "./jsAssets.js";
import { loadRobotsPolicy } from "./robots.js";
import { writeReportToFile } from "./reporter.js";
import { scanText } from "./secrets.js";
import { detectLibraries, findMixedContent, findScriptsWithoutIntegrity } from "./pageResources.js";
import { createDiscoveryGate } from "./smartPageSelection.js";
import { matchesExcludePattern, normalizeUrl, sleep } from "./urlUtils.js";
const MAX_JS_ASSET_BYTES = 5_000_000; // 5 MB — skip larger bundles to bound memory
export async function runCrawler(options) {
    const logger = pino({ level: "info" });
    const startUrl = normalizeUrl(options.startUrl);
    const origin = new URL(startUrl).origin;
    const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
    const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
    const burstDelayMs = options.burstDelayMs ?? DEFAULT_BURST_DELAY_MS;
    const excludePatterns = options.excludePatterns ?? [];
    const seedUrls = (options.seedUrls ?? [startUrl]).map((url) => normalizeUrl(url));
    const respectRobotsTxt = options.respectRobotsTxt ?? false;
    const quiet = options.quiet ?? false;
    if (quiet) {
        log.setLevel(LogLevel.WARNING);
    }
    const activeGroups = options.activeGroups ?? new Set(CHECK_GROUPS);
    const revealSecrets = options.revealSecrets ?? false;
    const jsScanCache = new Map();
    const failedAssets = new Set();
    const fetchText = async (assetUrl) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(assetUrl, {
                signal: controller.signal,
                headers: { "user-agent": DEFAULT_USER_AGENT },
            });
            if (!res.ok)
                return null;
            // Fast reject when the server declares an oversize body up front.
            const contentLength = Number(res.headers.get("content-length") ?? "0");
            if (contentLength > MAX_JS_ASSET_BYTES)
                return null;
            // Backstop for chunked/gzip responses that omit content-length: skip
            // scanning bodies that turn out larger than the cap once read.
            const text = await res.text();
            if (text.length > MAX_JS_ASSET_BYTES)
                return null;
            return text;
        }
        catch {
            return null;
        }
        finally {
            clearTimeout(timer);
        }
    };
    const scanSecurity = async (html, pageUrl) => {
        const secrets = [...scanText(html, "html", revealSecrets)];
        const libraries = detectLibraries(html);
        const scripts = extractSameOriginScripts(html, pageUrl, origin);
        let scannedAssets = 0;
        for (const scriptUrl of scripts) {
            if (failedAssets.has(scriptUrl))
                continue;
            let assetFindings = jsScanCache.get(scriptUrl);
            if (!assetFindings) {
                const js = await fetchText(scriptUrl);
                if (js === null) {
                    failedAssets.add(scriptUrl);
                    continue;
                }
                assetFindings = { secrets: scanText(js, scriptUrl, revealSecrets), libraries: detectLibraries(js) };
                jsScanCache.set(scriptUrl, assetFindings);
            }
            scannedAssets += 1;
            secrets.push(...assetFindings.secrets);
            libraries.push(...assetFindings.libraries);
        }
        return {
            secrets,
            scannedAssets,
            mixedContent: findMixedContent(html, pageUrl),
            scriptsWithoutIntegrity: findScriptsWithoutIntegrity(html, pageUrl),
            libraries,
        };
    };
    const robotsPolicy = respectRobotsTxt ? await loadRobotsPolicy(origin, timeoutMs) : null;
    // Per-run Crawlee storage so concurrent crawls do not share/purge each other,
    // then remove this run's subdirectory when finished.
    // Crawlee 4 split MemoryStorage into FileSystemStorageBackend (disk) and
    // MemoryStorageBackend (memory-only). This queue is persisted under runDir
    // and deleted in the finally block.
    const { runDir, runId } = createRunStoragePath({ seed: startUrl });
    const storageBackend = new FileSystemStorageBackend({ localDataDirectory: runDir });
    const configuration = new Configuration({
        purgeOnStart: true,
    });
    // RequestQueue reads the process-wide event manager. Register a configuration
    // first so Crawlee does not invent one as a side effect (and warn about it).
    // Later runs keep the first configuration; each crawl still passes its own
    // storage backend and configuration into the queue and the crawler.
    if (!serviceLocator.getServicesIfSet().configuration) {
        serviceLocator.setConfiguration(configuration);
    }
    try {
        const requestQueue = await RequestQueue.open(runId, { configuration, storageBackend });
        const records = [];
        const seen = new Set();
        const discovery = createDiscoveryGate(seedUrls, maxPages);
        // Seeds are already smart-ordered (home/root/list before details); FIFO preserves that.
        for (const seed of seedUrls) {
            if (!matchesExcludePattern(seed, excludePatterns)) {
                const normalized = normalizeUrl(seed);
                await requestQueue.addRequest({ url: seed, uniqueKey: normalized });
                seen.add(normalized);
                discovery.remember(normalized);
            }
        }
        let processedSinceBurst = 0;
        let interrupted = false;
        const persist = () => {
            writeReportToFile(records, options.outputPath);
            return records;
        };
        process.on("SIGINT", async () => {
            interrupted = true;
            logger.info("[crawl] SIGINT ontvangen, graceful stop gestart");
        });
        logger.info(`[crawl] start url=${startUrl} output=${options.outputPath} maxPages=${maxPages} concurrency=${concurrency} delayMs=${delayMs} burstDelayMs=${burstDelayMs} timeoutMs=${timeoutMs} seeds=${seedUrls.length} respectRobotsTxt=${respectRobotsTxt} storage=${runDir}`);
        const crawler = new CheerioCrawler({
            requestManager: requestQueue,
            storageBackend,
            configuration,
            httpClient: new IdentifiedHttpClient(),
            maxRequestsPerCrawl: maxPages,
            maxConcurrency: concurrency,
            // +60 s headroom when security scanning is active: the handler does sequential JS fetches
            // per page; the failedAssets/jsScanCache ensures dead/cached assets aren't re-fetched.
            requestHandlerTimeoutSecs: Math.ceil(timeoutMs / 1000) + (activeGroups.has("security") ? 60 : 0),
            requestHandler: async ({ request, body, contentType, response }) => {
                if (interrupted)
                    return;
                if (delayMs > 0) {
                    await sleep(delayMs);
                }
                if (burstDelayMs > 0 && processedSinceBurst > 0 && processedSinceBurst % concurrency === 0) {
                    await sleep(burstDelayMs);
                }
                const currentUrl = normalizeUrl(request.loadedUrl ?? request.url);
                if (robotsPolicy && !robotsPolicy.isAllowed(currentUrl)) {
                    const skipped = extractVerificationRecord("", currentUrl, null, "");
                    skipped.note = "Skipped by robots.txt policy";
                    records.push(skipped);
                    const currentRecords = persist();
                    processedSinceBurst += 1;
                    logger.info(`[crawl] processed=${currentRecords.length} url=${currentUrl} status=robots-blocked`);
                    return;
                }
                const html = typeof body === "string" ? body : "";
                const status = response?.status ?? null;
                const effectiveContentType = contentType?.type ?? "";
                const record = extractVerificationRecord(html, currentUrl, status, effectiveContentType, activeGroups);
                if (activeGroups.has("stack") && effectiveContentType.includes("text/html") && html) {
                    record.stack = { detections: detectStackFromHtml(html, currentUrl) };
                }
                if (activeGroups.has("security") && effectiveContentType.includes("text/html") && html) {
                    record.security = await scanSecurity(html, currentUrl);
                }
                records.push(record);
                const currentRecords = persist();
                processedSinceBurst += 1;
                logger.info(`[crawl] processed=${currentRecords.length} url=${currentUrl} status=${status ?? "error"}`);
                if (effectiveContentType.includes("text/html")) {
                    const links = extractInternalLinks(html, currentUrl, origin);
                    for (const link of links) {
                        const normalized = normalizeUrl(link);
                        if (seen.has(normalized))
                            continue;
                        if (matchesExcludePattern(normalized, excludePatterns))
                            continue;
                        if (robotsPolicy && !robotsPolicy.isAllowed(normalized))
                            continue;
                        if (!discovery.allowEnqueue(normalized))
                            continue;
                        seen.add(normalized);
                        discovery.remember(normalized);
                        const forefront = discovery.isStructural(normalized);
                        await requestQueue.addRequest({ url: normalized, uniqueKey: normalized }, { forefront });
                    }
                }
            },
            failedRequestHandler: async ({ request }, error) => {
                const currentUrl = normalizeUrl(request.loadedUrl ?? request.url);
                const record = extractVerificationRecord("", currentUrl, null, "");
                record.error = error instanceof Error ? error.message : "Unknown error";
                records.push(record);
                const currentRecords = persist();
                logger.info(`[crawl] processed=${currentRecords.length} url=${currentUrl} status=error`);
            },
        });
        await crawler.run();
        const finalRecords = persist();
        logger.info(`[crawl] klaar pages=${finalRecords.length} interrupted=${interrupted}`);
        return { records: finalRecords, interrupted };
    }
    finally {
        try {
            await cleanupRunStorageDir(runDir);
        }
        catch (error) {
            logger.warn(`[crawl] kon Crawlee storage niet opruimen path=${runDir} error=${error instanceof Error ? error.message : String(error)}`);
        }
    }
}

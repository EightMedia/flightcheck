import { DEFAULT_TIMEOUT_MS, DEFAULT_USER_AGENT } from "../crawler/defaults.js";
import { issue } from "./issues.js";
/** Checks that request the site itself; the others work on DNS, crawl output or public databases. */
export const SITE_CHECK_IDS = new Set([
    "crawl",
    "security-headers",
    "robots-txt",
    "agent-ready",
    "sitemap",
    "public-files",
]);
/** Statuses that say something about the scanner's access and nothing about the page. */
export function isAccessDenied(status) {
    return status === 401 || status === 403 || status === 429;
}
export function isSiteUnavailable(status) {
    return status === null || isAccessDenied(status) || status >= 500;
}
export async function probeStatus(url, timeoutMs = DEFAULT_TIMEOUT_MS) {
    try {
        const response = await fetch(url, {
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
            headers: { "user-agent": DEFAULT_USER_AGENT },
        });
        await response.body?.cancel();
        return response.status;
    }
    catch {
        return null;
    }
}
/** How the owner of a site can let the scanner through its firewall. */
export function allowScannerHint(url) {
    return `On Vercel, \`vercel firewall system-bypass add <your IP> --domain ${new URL(url).hostname}\` works immediately (Pro or Enterprise, see https://vercel.com/docs/cli/firewall).`;
}
export function siteAccessIssue({ url, status, unchecked }) {
    const reason = status === null ? "did not answer" : `answered with status ${status}`;
    return issue("site-not-checked", "error", `${url} ${reason}, so these checks could not be done: ${unchecked.join(", ")}.`, isAccessDenied(status)
        ? `Wait until the block is lifted or allow the scanner in the firewall, then run the scan again. ${allowScannerHint(url)}`
        : "Make sure the site is reachable, then run the scan again.");
}

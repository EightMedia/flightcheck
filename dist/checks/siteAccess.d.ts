import { type CheckIssue } from "./issues.js";
import type { CheckId } from "./types.js";
/** Set when the site refused or failed to answer the scanner, so some checks have no usable result. */
export type SiteAccessResult = {
    url: string;
    /** Status of the start URL, or null when it did not answer. */
    status: number | null;
    /** Checks without a usable result. */
    unchecked: CheckId[];
};
/** Checks that request the site itself; the others work on DNS, crawl output or public databases. */
export declare const SITE_CHECK_IDS: ReadonlySet<CheckId>;
/** Statuses that say something about the scanner's access and nothing about the page. */
export declare function isAccessDenied(status: number | null): boolean;
export declare function isSiteUnavailable(status: number | null): boolean;
export declare function probeStatus(url: string, timeoutMs?: number): Promise<number | null>;
/** How the owner of a site can let the scanner through its firewall. */
export declare function allowScannerHint(url: string): string;
export declare function siteAccessIssue({ url, status, unchecked }: SiteAccessResult): CheckIssue;
//# sourceMappingURL=siteAccess.d.ts.map
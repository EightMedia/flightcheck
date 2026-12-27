import { type CheckIssue } from "./issues.js";
export type PublicFilesCheckResult = {
    /** Origin that was probed. */
    url: string;
    /** Paths that are publicly readable. File contents are never stored. */
    exposed: string[];
    /** What could not be checked, because the site blocked the request or did not answer. */
    unchecked: string[];
    issues: CheckIssue[];
};
export declare function runPublicFilesCheck(startUrl: string, timeoutMs?: number): Promise<PublicFilesCheckResult>;
//# sourceMappingURL=public-files.d.ts.map
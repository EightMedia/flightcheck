import { type CheckIssue } from "./issues.js";
export type PublicFilesCheckOptions = {
    /** Also request environment files, Git metadata and backups on hosts that only serve build output. */
    checkSensitiveFiles?: boolean;
};
export type SkippedFiles = {
    /** Host that was recognized from the response headers. */
    host: string;
    paths: string[];
};
export type PublicFilesCheckResult = {
    /** Origin that was probed. */
    url: string;
    /** Paths that are publicly readable. File contents are never stored. */
    exposed: string[];
    /** What could not be checked, because the site blocked the request or did not answer. */
    unchecked: string[];
    /** Set when the sensitive paths were left out because of the host. */
    skipped?: SkippedFiles;
    issues: CheckIssue[];
};
export declare function runPublicFilesCheck(startUrl: string, { checkSensitiveFiles }?: PublicFilesCheckOptions, timeoutMs?: number): Promise<PublicFilesCheckResult>;
//# sourceMappingURL=public-files.d.ts.map
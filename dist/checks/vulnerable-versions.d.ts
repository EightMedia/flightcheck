import type { DetectedLibrary } from "../crawler/pageResources.js";
import { type CheckIssue } from "./issues.js";
export type VulnerableVersionsCheckResult = {
    libraries: DetectedLibrary[];
    /** Libraries whose vulnerability lookup failed, as "name version". */
    unchecked: string[];
    issues: CheckIssue[];
};
export type VulnerableVersionsCheckOptions = {
    timeoutMs?: number;
    endpoints?: {
        npm: string;
        wordpress: string;
    };
};
/** Looks up detected versions in public databases. Only library names and versions are sent. */
export declare function runVulnerableVersionsCheck(libraries: DetectedLibrary[], options?: VulnerableVersionsCheckOptions): Promise<VulnerableVersionsCheckResult>;
//# sourceMappingURL=vulnerable-versions.d.ts.map
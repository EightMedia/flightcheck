import { type CheckIssue } from "./issues.js";
export type AnalyzeSecurityHeadersOptions = {
    isHttps?: boolean;
    /** Response headers for a request sent with this foreign `Origin`. */
    corsProbe?: {
        origin: string;
        headers: Headers;
    };
};
export declare function analyzeSecurityHeaders(headers: Headers, options?: AnalyzeSecurityHeadersOptions): CheckIssue[];
/** Checks cookie attributes. Messages name the cookies but never contain their values. */
export declare function analyzeCookies(setCookies: string[], isHttps: boolean): CheckIssue[];
export type SecurityHeadersCheckResult = {
    url: string;
    headers: Record<string, string>;
    issues: CheckIssue[];
};
export declare function runSecurityHeadersCheck(startUrl: string): Promise<SecurityHeadersCheckResult>;
//# sourceMappingURL=security-headers.d.ts.map
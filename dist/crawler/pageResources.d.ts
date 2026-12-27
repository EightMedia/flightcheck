export type DetectedLibrary = {
    /** npm package name, or "wordpress" for WordPress core. */
    name: string;
    version: string;
};
/** http:// resources and forms on a page that is served over https. */
export declare function findMixedContent(html: string, pageUrl: string): string[];
/**
 * Scripts from another origin that have a fixed version but no integrity hash. Scripts without an
 * exact version (tag managers, analytics) change at any time, so a hash would break them.
 */
export declare function findScriptsWithoutIntegrity(html: string, pageUrl: string): string[];
/** Libraries whose exact version is visible in HTML or JavaScript. */
export declare function detectLibraries(text: string): DetectedLibrary[];
//# sourceMappingURL=pageResources.d.ts.map
import { DEFAULT_TIMEOUT_MS } from "../crawler/defaults.js";
import { issue } from "./issues.js";
const ENDPOINTS = {
    /** The endpoint behind `npm audit`. */
    npm: "https://registry.npmjs.org/-/npm/v1/security/advisories/bulk",
    /** Maps every WordPress release to "latest", "outdated" or "insecure". */
    wordpress: "https://api.wordpress.org/core/stable-check/1.0/",
};
const NPM_SEVERITIES = [
    ["critical", "critical"],
    ["high", "error"],
    ["moderate", "warning"],
    ["low", "review"],
];
const MAX_LISTED_ADVISORIES = 3;
function severityRank({ severity }) {
    const index = NPM_SEVERITIES.findIndex(([name]) => name === severity);
    return index === -1 ? NPM_SEVERITIES.length : index;
}
function npmIssue(name, versions, advisories) {
    const sorted = [...advisories].sort((a, b) => severityRank(a) - severityRank(b));
    const severity = NPM_SEVERITIES[severityRank(sorted[0])]?.[1] ?? "review";
    const listed = sorted.slice(0, MAX_LISTED_ADVISORIES).map((advisory) => advisory.url);
    const more = sorted.length > listed.length ? `, and ${sorted.length - listed.length} more` : "";
    return issue(`vulnerable-${name}`, severity, `The site runs ${name} ${versions.join(", ")}, which has ${sorted.length} known vulnerabilities: ${listed.join(", ")}${more}.`, `Update ${name} to a version without known vulnerabilities, or replace it if it is no longer maintained.`);
}
async function fetchJson(url, init, timeoutMs) {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok)
        throw new Error(`${url} returned status ${response.status}`);
    return (await response.json());
}
async function checkNpm(libraries, url, timeoutMs) {
    const versions = {};
    for (const { name, version } of libraries)
        (versions[name] ??= []).push(version);
    const advisories = await fetchJson(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(versions) }, timeoutMs);
    return Object.entries(advisories)
        .filter(([name, entries]) => name in versions && entries.length > 0)
        .map(([name, entries]) => npmIssue(name, versions[name], entries));
}
async function checkWordPress(libraries, url, timeoutMs) {
    const statuses = await fetchJson(url, {}, timeoutMs);
    return libraries
        .filter(({ version }) => statuses[version] === "insecure")
        .map(({ version }) => issue("vulnerable-wordpress", "error", `The site runs WordPress ${version}, which WordPress.org marks as insecure.`, "Update WordPress to the latest release."));
}
/** Looks up detected versions in public databases. Only library names and versions are sent. */
export async function runVulnerableVersionsCheck(libraries, options = {}) {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const endpoints = options.endpoints ?? ENDPOINTS;
    const isWordPress = ({ name }) => name === "wordpress";
    const result = { libraries, unchecked: [], issues: [] };
    const lookup = async (group, check, url) => {
        if (group.length === 0)
            return;
        try {
            result.issues.push(...(await check(group, url, timeoutMs)));
        }
        catch {
            result.unchecked.push(...group.map(({ name, version }) => `${name} ${version}`));
        }
    };
    await lookup(libraries.filter((library) => !isWordPress(library)), checkNpm, endpoints.npm);
    await lookup(libraries.filter(isWordPress), checkWordPress, endpoints.wordpress);
    if (result.unchecked.length > 0) {
        result.issues.push(issue("vulnerable-versions-not-checked", "review", `The vulnerability lookup failed for ${result.unchecked.join(", ")}.`, "Run the check again when registry.npmjs.org and api.wordpress.org are reachable."));
    }
    return result;
}

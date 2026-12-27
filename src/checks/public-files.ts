import { DEFAULT_TIMEOUT_MS, DEFAULT_USER_AGENT } from "../crawler/defaults.js";
import { extractSameOriginScripts } from "../crawler/jsAssets.js";
import { detectStackFromHeaders } from "../crawler/stackDetect.js";
import { issue, type CheckIssue } from "./issues.js";
import { toggleWwwHostname } from "./redirect.js";
import { allowScannerHint } from "./siteAccess.js";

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

type FileKind = "env" | "git" | "backup";

type FileProbe = {
  path: string;
  kind: FileKind;
  /** Recognizes the real file, so catch-all pages that answer 200 are not reported. */
  matches: (body: Buffer) => boolean;
};

/**
 * These hosts serve the build output and not the project folder, so sensitive files are very unlikely there.
 * Vercel also blocks visitors that request them.
 */
const BUILD_OUTPUT_HOSTS = new Set(["Vercel", "Netlify"]);

const MAX_HOMEPAGE_BYTES = 1024 * 1024;
const MAX_PROBE_BYTES = 64 * 1024;
/** A sample is enough: a build usually publishes source maps for all scripts or for none. */
const MAX_SOURCE_MAP_PROBES = 5;
/** Does not exist on any site; shows whether a denial is about the file or about every request. */
const CONTROL_PATH = "/flightcheck-control-request.txt";
const PROBE_CONCURRENCY = 5;

/** "denied" is a 401 or 403: either the file is protected, or the site blocks the scanner. */
type ProbeOutcome = "exposed" | "absent" | "denied" | "unanswered";

const isRefused = (outcome: ProbeOutcome): boolean => outcome === "denied" || outcome === "unanswered";

const isHtml = (text: string): boolean => /^\s*</.test(text) && !/^\s*<\?php/i.test(text);

const textMatch =
  (pattern: RegExp) =>
  (body: Buffer): boolean => {
    const text = body.toString("utf8");
    return !isHtml(text) && pattern.test(text);
  };

const startsWithBytes =
  (...signature: number[]) =>
  (body: Buffer): boolean =>
    body.subarray(0, signature.length).equals(Buffer.from(signature));

const isEnvFile = textMatch(/^(?:export )?[A-Z][A-Z0-9_]*[ \t]*=/m);
const isSqlDump = textMatch(/^(?:-- (?:MySQL|MariaDB|PostgreSQL)|(?:CREATE|DROP) TABLE |INSERT INTO )/im);
const isZip = startsWithBytes(0x50, 0x4b, 0x03, 0x04);
const isGzip = startsWithBytes(0x1f, 0x8b);
const isSourceMap = textMatch(/^\s*\{[^]*"version"\s*:\s*3\b/);

const FILE_PROBES: FileProbe[] = [
  { path: "/.env", kind: "env", matches: isEnvFile },
  { path: "/.env.local", kind: "env", matches: isEnvFile },
  { path: "/.env.production", kind: "env", matches: isEnvFile },
  { path: "/.git/HEAD", kind: "git", matches: textMatch(/^(?:ref: refs\/|[0-9a-f]{40}\s*$)/) },
  { path: "/backup.sql", kind: "backup", matches: isSqlDump },
  { path: "/dump.sql", kind: "backup", matches: isSqlDump },
  { path: "/database.sql", kind: "backup", matches: isSqlDump },
  { path: "/backup.zip", kind: "backup", matches: isZip },
  { path: "/backup.tar.gz", kind: "backup", matches: isGzip },
];

const WORDPRESS_PROBE: FileProbe = {
  path: "/wp-config.php.bak",
  kind: "backup",
  matches: textMatch(/\bDB_(?:NAME|USER|PASSWORD)\b/),
};

function exposedFileIssue(path: string, kind: FileKind): CheckIssue {
  switch (kind) {
    case "env":
      return issue(
        "exposed-env-file",
        "critical",
        `Environment file \`${path}\` is publicly readable.`,
        `Remove \`${path}\` from the deployed files, block dotfiles on the server, and rotate every credential in it.`
      );
    case "git":
      return issue(
        "exposed-git-directory",
        "critical",
        `Git metadata is publicly readable (\`${path}\`), which can expose the full source code and history.`,
        "Deploy without the `.git` directory or block it on the server, and rotate credentials that were ever committed."
      );
    case "backup":
      return issue(
        "exposed-backup-file",
        "critical",
        `Backup file \`${path}\` is publicly readable.`,
        `Remove \`${path}\` from the web root and rotate any credentials it contains.`
      );
  }
}

function sourceMapsIssue(paths: string[]): CheckIssue {
  const examples = paths.slice(0, 3).map((path) => `\`${path}\``).join(", ");
  return issue(
    "exposed-source-maps",
    "warning",
    `${paths.length} source map(s) are publicly readable and can reveal the original source code, e.g. ${examples}.`,
    "Turn off production source maps, or upload them to your error tracker and delete them before deploying. Ignore this if the source code is public."
  );
}

function notCheckedIssue(origin: string, unchecked: string[]): CheckIssue {
  const examples = unchecked.slice(0, 3).map((path) => `\`${path}\``).join(", ");
  const more = unchecked.length > 3 ? `, and ${unchecked.length - 3} more` : "";
  return issue(
    "public-files-not-checked",
    "review",
    `The site blocked the check for public files or did not answer: ${examples}${more}.`,
    `Allow the scanner in the firewall and run the check again, or open these paths in a browser. ${allowScannerHint(origin)}`
  );
}

async function readBody(response: Response, maxBytes: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    // Leaving the loop early cancels the stream, so large files are not downloaded.
    for await (const chunk of response.body) {
      chunks.push(chunk);
      size += chunk.byteLength;
      if (size >= maxBytes) break;
    }
  }
  return Buffer.concat(chunks).subarray(0, maxBytes);
}

async function probeFile(url: string, matches: FileProbe["matches"], timeoutMs: number): Promise<ProbeOutcome> {
  try {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": DEFAULT_USER_AGENT },
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) return "denied";
      return response.status === 429 || response.status >= 500 ? "unanswered" : "absent";
    }
    return matches(await readBody(response, MAX_PROBE_BYTES)) ? "exposed" : "absent";
  } catch {
    return "unanswered";
  }
}

/** Follow http→https and apex↔www redirects, but never probe a different site. */
function originToProbe(startUrl: URL, finalUrl: URL): string {
  const sameSite =
    finalUrl.hostname === startUrl.hostname || finalUrl.hostname === toggleWwwHostname(startUrl.hostname);
  return sameSite ? finalUrl.origin : startUrl.origin;
}

export async function runPublicFilesCheck(
  startUrl: string,
  { checkSensitiveFiles = false }: PublicFilesCheckOptions = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<PublicFilesCheckResult> {
  const start = new URL(startUrl);
  const homepage = await fetch(start.origin, {
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "user-agent": DEFAULT_USER_AGENT },
  });
  const origin = originToProbe(start, new URL(homepage.url));
  const html = (await readBody(homepage, MAX_HOMEPAGE_BYTES)).toString("utf8");

  const sourceMapPaths = [
    ...new Set(extractSameOriginScripts(html, homepage.url, origin).map((url) => `${new URL(url).pathname}.map`)),
  ].slice(0, MAX_SOURCE_MAP_PROBES);

  const sensitiveProbes = [
    ...FILE_PROBES,
    ...(/\/wp-(?:content|includes)\//.test(html) ? [WORDPRESS_PROBE] : []),
  ];
  const host = detectStackFromHeaders(Object.fromEntries(homepage.headers)).find(({ name }) =>
    BUILD_OUTPUT_HOSTS.has(name)
  )?.name;
  const skipped =
    host && !checkSensitiveFiles ? { host, paths: sensitiveProbes.map((probe) => probe.path) } : undefined;

  const probes = [
    ...sourceMapPaths.map((path) => ({ path, kind: "source-map" as const, matches: isSourceMap })),
    // Last, because firewalls start blocking after requests for sensitive paths.
    ...(skipped ? [] : sensitiveProbes),
  ];

  const outcomes: ProbeOutcome[] = [];
  let blocked = false;
  for (let index = 0; index < probes.length && !blocked; index += PROBE_CONCURRENCY) {
    const batch = probes.slice(index, index + PROBE_CONCURRENCY);
    const answers = await Promise.all(
      batch.map((probe) => probeFile(origin + probe.path, probe.matches, timeoutMs))
    );
    // More requests can only prolong a block, so stop as soon as the site refuses an innocent path too.
    blocked = answers.some(isRefused) && isRefused(await probeFile(origin + CONTROL_PATH, () => false, timeoutMs));
    outcomes.push(...answers.map((answer) => (blocked && answer === "denied" ? "unanswered" : answer)));
  }
  const found = probes.filter((_, index) => outcomes[index] === "exposed");
  // Probes after a block have no outcome at all.
  const unchecked = probes
    .filter((_, index) => (outcomes[index] ?? "unanswered") === "unanswered")
    .map((probe) => probe.path);
  // Without the real homepage it is unknown which scripts, and so which source maps, there are.
  if (!homepage.ok) unchecked.push("source maps");

  const issues: CheckIssue[] = [];
  const exposedMaps: string[] = [];
  for (const { path, kind } of found) {
    if (kind === "source-map") exposedMaps.push(path);
    else issues.push(exposedFileIssue(path, kind));
  }
  if (exposedMaps.length > 0) issues.push(sourceMapsIssue(exposedMaps));

  if (unchecked.length > 0) issues.push(notCheckedIssue(origin, unchecked));

  return { url: origin, exposed: found.map((probe) => probe.path), unchecked, ...(skipped ? { skipped } : {}), issues };
}

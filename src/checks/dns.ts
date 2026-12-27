import * as nodeDns from "node:dns";
import { isPlatformPreviewHostname } from "../crawler/urlUtils.js";
import { issue, type CheckIssue } from "./issues.js";

export type DnsRecords = {
  a: string[];
  aaaa: string[];
  cname: string[];
  mx: Array<{ exchange: string; priority: number }>;
  txt: string[];
  ns: string[];
};

export type DnsMailSignals = {
  spf?: string;
  dmarc?: string;
};

export type DnsCheckResult = {
  hostname: string;
  records: DnsRecords;
  mail: DnsMailSignals;
  issues: CheckIssue[];
};

function parseHostname(input: string): string {
  try {
    const url = input.includes("://") ? new URL(input) : new URL(`https://${input}`);
    return url.hostname;
  } catch {
    return input;
  }
}

async function resolveOptional<T>(resolver: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await resolver();
  } catch {
    return fallback;
  }
}

function flattenTxtRecords(records: string[][]): string[] {
  return records.map((parts) => parts.join(""));
}

function findSpf(txtRecords: string[]): string | undefined {
  return txtRecords.find((record) => record.toLowerCase().startsWith("v=spf1"));
}

function findDmarc(txtRecords: string[]): string | undefined {
  return txtRecords.find((record) => record.toUpperCase().includes("V=DMARC1"));
}

/** TXT records, or null when DNS gave no answer (timeout, refused), so nothing can be concluded. */
async function lookupTxt(name: string): Promise<string[] | null> {
  try {
    return flattenTxtRecords(await nodeDns.promises.resolveTxt(name));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "ENODATA" || code === "ENOTFOUND" ? [] : null;
  }
}

export async function analyzeDnsRecords(input: string): Promise<DnsCheckResult> {
  const hostname = parseHostname(input);
  const issues: CheckIssue[] = [];

  // Mail is sent from the domain itself, so SPF and DMARC live there and not on its www host.
  const mailDomain = hostname.replace(/^www\./i, "");

  const [a, aaaa, cname, mx, txt, ns, mailTxt, dmarcTxt] = await Promise.all([
    resolveOptional(() => nodeDns.promises.resolve4(hostname), [] as string[]),
    resolveOptional(() => nodeDns.promises.resolve6(hostname), [] as string[]),
    resolveOptional(() => nodeDns.promises.resolveCname(hostname), [] as string[]),
    resolveOptional(() => nodeDns.promises.resolveMx(hostname), [] as Array<{ exchange: string; priority: number }>),
    lookupTxt(hostname),
    resolveOptional(() => nodeDns.promises.resolveNs(hostname), [] as string[]),
    lookupTxt(mailDomain),
    lookupTxt(`_dmarc.${mailDomain}`),
  ]);

  const spf = findSpf(mailTxt ?? []);
  const dmarc = findDmarc(dmarcTxt ?? []) ?? findDmarc(mailTxt ?? []);
  const skipMailAuthIssues = isPlatformPreviewHostname(hostname);

  if (!skipMailAuthIssues && mailTxt && !spf) {
    issues.push(
      issue(
        "missing-spf",
        "warning",
        "No SPF TXT record found.",
        `Add a TXT record on ${mailDomain} starting with \`v=spf1\` that lists your mail senders.`
      )
    );
  }

  // Receivers must ignore SPF and DMARC when there is more than one record (RFC 7208, RFC 7489).
  const spfCount = (mailTxt ?? []).filter((record) => /^v=spf1(?:\s|$)/i.test(record)).length;
  if (!skipMailAuthIssues && spfCount > 1) {
    issues.push(
      issue(
        "multiple-spf",
        "warning",
        `${mailDomain} has ${spfCount} SPF records, which makes SPF invalid.`,
        "Merge the senders into one `v=spf1` TXT record and remove the others."
      )
    );
  }

  const dmarcCount = (dmarcTxt ?? []).filter((record) => /^v=DMARC1\s*(?:;|$)/i.test(record)).length;
  if (!skipMailAuthIssues && dmarcCount > 1) {
    issues.push(
      issue(
        "multiple-dmarc",
        "warning",
        `_dmarc.${mailDomain} has ${dmarcCount} DMARC records, so receivers ignore the DMARC policy.`,
        "Keep one `v=DMARC1` TXT record and remove the others."
      )
    );
  }

  if (!skipMailAuthIssues && dmarcTxt && !dmarc) {
    issues.push(
      issue(
        "missing-dmarc",
        "warning",
        "No DMARC TXT record found.",
        `Add a TXT record on \`_dmarc.${mailDomain}\` starting with \`v=DMARC1;\` (for example \`p=none; rua=mailto:dmarc@${mailDomain}\`).`
      )
    );
  }

  return {
    hostname,
    records: {
      a,
      aaaa,
      cname,
      mx,
      txt: txt ?? [],
      ns,
    },
    mail: { spf, dmarc },
    issues,
  };
}

export async function runDnsCheck(startUrl: string): Promise<DnsCheckResult> {
  return analyzeDnsRecords(startUrl);
}

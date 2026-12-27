import * as nodeDns from "node:dns";
import { isPlatformPreviewHostname } from "../crawler/urlUtils.js";
import { issue } from "./issues.js";
function parseHostname(input) {
    try {
        const url = input.includes("://") ? new URL(input) : new URL(`https://${input}`);
        return url.hostname;
    }
    catch {
        return input;
    }
}
async function resolveOptional(resolver, fallback) {
    try {
        return await resolver();
    }
    catch {
        return fallback;
    }
}
function flattenTxtRecords(records) {
    return records.map((parts) => parts.join(""));
}
function findSpf(txtRecords) {
    return txtRecords.find((record) => record.toLowerCase().startsWith("v=spf1"));
}
function findDmarc(txtRecords) {
    return txtRecords.find((record) => record.toUpperCase().includes("V=DMARC1"));
}
/** TXT records, or null when DNS gave no answer (timeout, refused), so nothing can be concluded. */
async function lookupTxt(name) {
    try {
        return flattenTxtRecords(await nodeDns.promises.resolveTxt(name));
    }
    catch (error) {
        const code = error.code;
        return code === "ENODATA" || code === "ENOTFOUND" ? [] : null;
    }
}
export async function analyzeDnsRecords(input) {
    const hostname = parseHostname(input);
    const issues = [];
    // Mail is sent from the domain itself, so SPF and DMARC live there and not on its www host.
    const mailDomain = hostname.replace(/^www\./i, "");
    const [a, aaaa, cname, mx, txt, ns, mailTxt, dmarcTxt] = await Promise.all([
        resolveOptional(() => nodeDns.promises.resolve4(hostname), []),
        resolveOptional(() => nodeDns.promises.resolve6(hostname), []),
        resolveOptional(() => nodeDns.promises.resolveCname(hostname), []),
        resolveOptional(() => nodeDns.promises.resolveMx(hostname), []),
        lookupTxt(hostname),
        resolveOptional(() => nodeDns.promises.resolveNs(hostname), []),
        lookupTxt(mailDomain),
        lookupTxt(`_dmarc.${mailDomain}`),
    ]);
    const spf = findSpf(mailTxt ?? []);
    const dmarc = findDmarc(dmarcTxt ?? []) ?? findDmarc(mailTxt ?? []);
    const skipMailAuthIssues = isPlatformPreviewHostname(hostname);
    if (!skipMailAuthIssues && mailTxt && !spf) {
        issues.push(issue("missing-spf", "warning", "No SPF TXT record found.", `Add a TXT record on ${mailDomain} starting with \`v=spf1\` that lists your mail senders.`));
    }
    // Receivers must ignore SPF and DMARC when there is more than one record (RFC 7208, RFC 7489).
    const spfCount = (mailTxt ?? []).filter((record) => /^v=spf1(?:\s|$)/i.test(record)).length;
    if (!skipMailAuthIssues && spfCount > 1) {
        issues.push(issue("multiple-spf", "warning", `${mailDomain} has ${spfCount} SPF records, which makes SPF invalid.`, "Merge the senders into one `v=spf1` TXT record and remove the others."));
    }
    const dmarcCount = (dmarcTxt ?? []).filter((record) => /^v=DMARC1\s*(?:;|$)/i.test(record)).length;
    if (!skipMailAuthIssues && dmarcCount > 1) {
        issues.push(issue("multiple-dmarc", "warning", `_dmarc.${mailDomain} has ${dmarcCount} DMARC records, so receivers ignore the DMARC policy.`, "Keep one `v=DMARC1` TXT record and remove the others."));
    }
    if (!skipMailAuthIssues && dmarcTxt && !dmarc) {
        issues.push(issue("missing-dmarc", "warning", "No DMARC TXT record found.", `Add a TXT record on \`_dmarc.${mailDomain}\` starting with \`v=DMARC1;\` (for example \`p=none; rua=mailto:dmarc@${mailDomain}\`).`));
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
export async function runDnsCheck(startUrl) {
    return analyzeDnsRecords(startUrl);
}

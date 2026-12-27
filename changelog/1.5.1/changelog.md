# 1.5.1

## Changes

- `public-files`: a site that blocks the scanner no longer passes. The check ends as `failure`, lists what is `unchecked`, and adds the finding `public-files-not-checked` (`review`). A 403 on only the sensitive paths still counts as protected; one control request tells the two apart.
- `vulnerable-versions`: Next.js is recognized on Pages Router sites. Its version is not in `window.next` there, but in a constant of the client chunk. Tested with builds of Next.js 13.5, 14.2, 15.1 and 16.0.
- `vulnerable-versions`: a failed lookup adds the finding `vulnerable-versions-not-checked` (`review`), so it is visible in the report and not only in the run summary.
- Blocked sites: when the start URL answers 401, 403, 429 or 5xx, or not at all, the checks that request the site are skipped and the report gets one finding, `site-not-checked` (`error`). DNS is still checked. When a site starts blocking during the scan, results from that moment on are dropped. Costs one extra request per check. The report JSON lists the checks in `analysis.notChecked`.
- Redirects: a target or alternate host that denies the scanner is `redirect-target-not-checked` or `redirect-www-alias-not-checked` (`review`) instead of unreachable.
- `sitemap`: new finding `sitemap-broken-url` (`error`) for URLs that answer 404 or 410. Dead links are no longer reported as missing from the sitemap. When the crawl stops at `--max-pages`, URLs that were not crawled no longer count.
- `dns`: new warnings `multiple-dmarc` and `multiple-spf`. Receivers ignore the policy when there is more than one record.
- `public-files`: runs on its own after all other site checks, because some firewalls block visitors that request these paths. It sends at most 19 requests instead of 32 (5 source maps, and the WordPress backup only on WordPress sites) and stops as soon as the site blocks everything.
- `public-files`: on Vercel and Netlify only source maps are requested. These hosts serve the build output and not the project folder, and Vercel blocks a visitor that requests `.env`, `.git` or backups. The report explains it (`analysis.skippedFiles`), and `--check-sensitive-files` requests them anyway. Other hosts are checked as before.
- User agent: every request identifies itself as `flightcheck/<version> (+https://github.com/EightMedia/flightcheck)`. Page requests used the default client of Crawlee, which imitates a random browser. `@crawlee/http-client`, already installed through `crawlee`, is now a direct dependency for this.
- `site-not-checked` and `public-files-not-checked` explain how to let the scanner through on Vercel.

## Upgrade notes

- `robots.txt` rules and firewall rules for `h1-crawler` must now name `flightcheck`.
- `flightcheck --json-only` on a site that blocks the scanner now ends with an error, because there is no crawl to write.

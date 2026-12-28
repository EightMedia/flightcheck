# Changelog

## [1.5.2] — 2026-12-28

### Security

- `domutils` 4.1.2 through a pnpm override with a small compatibility shim, clearing the open `domutils` audit findings under `cheerio` 1.2.0

### Changed

- Patch and minor updates: `crawlee` 4.0.2, `@crawlee/http-client` 4.0.2, `tsx` 4.23.16, `typescript` 7.1.2, `@types/node` 26.6.12, pnpm 12.31.0

## [1.5.1] — 2026-12-27

### Fixed

- `public-files` reports that files could not be checked when the site blocks the scanner, instead of passing
- `vulnerable-versions` recognizes Next.js on sites that use the Pages Router
- A failed vulnerability lookup is now visible in the report
- A site that blocks the scanner or does not answer gives one `site-not-checked` finding instead of dozens of false alarms
- Redirect targets that deny the scanner are no longer reported as unreachable
- Sitemap URLs beyond the page limit are no longer reported as not crawled, and dead links are no longer reported as missing from the sitemap
- `public-files` runs after all other site checks, sends fewer requests and stops when the site starts blocking
- Every request identifies itself as `flightcheck/<version>`; page requests no longer imitate a browser

### Added

- `--check-sensitive-files`: request `.env`, `.git` and backup files on Vercel and Netlify too. By default they are skipped there, because these hosts only serve build output and Vercel blocks the scanner for it
- `sitemap-broken-url`: sitemap URLs that answer 404 or 410
- `multiple-dmarc` and `multiple-spf`: more than one record, which makes receivers ignore them
- The finding for a blocked site explains how to let the scanner through on Vercel
- The sitemap finding names the missing pages, and the run summary shows why a check did not succeed

## [1.5.0] — 2026-12-27

### Added

- Secret patterns for Sanity, GitLab, npm, Slack, OpenAI, Anthropic, SendGrid, GitHub fine-grained tokens, restricted Stripe keys and database URLs with a password
- `public-files` check: publicly readable `.env` files, Git metadata, backups and source maps
- `vulnerable-versions` check: libraries and WordPress versions the site shows, looked up in public advisory databases
- `security-headers` judges values: weak HSTS, CSP, clickjacking protection and Referrer-Policy, CORS that accepts any origin with credentials, and cookie attributes
- Mixed content and fixed-version external scripts without an integrity hash

### Changed

- www / non-www findings are warnings instead of errors

### Fixed

- SPF and DMARC are looked up on the domain instead of its `www` host, and are no longer reported as missing when the DNS lookup fails
- `set-cookie` values are no longer part of the `security-headers` result

## [1.4.2] — 2026-12-27

### Security

- Pages nested deeper than 512 levels are analyzed up to that depth, so an extremely nested page can no longer block a crawl
- `source` elements are read once per `picture`, so a `picture` with very many children can no longer block a crawl

## [1.4.1] — 2026-12-22

### Security

- `css-what` 8.1.0 and `parse5` 8.1.1 through pnpm overrides, clearing all open audit findings

## [1.4.0] — 2026-12-07

### Changed

- `crawlee` 3 → 4, with per-run `FileSystemStorageBackend` and Node engines `>=22.15.0`
- `robots-parser` 3.1.2, `vitest` 5.1.2, `@types/node` 26, pnpm 12.26.0
- Transitive `minimatch` advisory cleared (Crawlee 4 depends on `minimatch` 11)

## [1.3.0] — 2026-11-23

### Changed

- `commander` 15, `vitest` 5, `typescript` 7, `robots-parser` 3.1.1, pnpm 11.29.0
- Node engines require `>=22.12.0`
- TypeScript `rootDir` set to `src`; vite override for patched 8.1.6+

## [1.2.1] — 2026-11-18

### Changed

- Patch/minor dependency updates and pnpm 11.28.13 pin
- Transitive high-severity audit findings mitigated via `pnpm-workspace.yaml` overrides
- Inline PR checks (audit, test+build, version/changelog); shared `ci-workflows` is private and unusable from this public repo

## [1.1.0] — 2026-10-28

### Added

- Findings include an optional `fix` suggestion in `*-report.json` and Markdown (`- Fix: …`)
- Crawlee storage uses `.flightcheckStorage/<run-hash>/` and is cleaned up after each crawl

### Changed

- Default `--max-pages` is now **100** (was 1000)
- Within the page budget, crawl seeds are selected from **URL-tree shape** (not slug
  names): home/structural pages and list indexes first, then a fair sample of leaf
  URLs under parents that have many leaf children
- Discovered structural links jump the queue; leaf URLs under list parents are capped

## [1.0.1] — 2026-10-28

### Added

- Reports record `flightcheckVersion` and CLI `flags` in `*-report.json` and the Markdown header

## [1.0.0] — 2026-10-27

### Added

- Public npm package `@eightmedia/flightcheck`
- Structured report output: `*-report.json` (`analysis` + flat `findings[]`) with
  Markdown rendered from the same model
- Crawl + Tier 1 checks: security headers, DNS, robots.txt, sitemap, agent readiness
- CLI binaries: `flightcheck`, `flightcheck-analyze`
- README guidance for installing and running inside a Node.js project

### Changed

- Fix-manifest and agent-jobs are no longer generated by default

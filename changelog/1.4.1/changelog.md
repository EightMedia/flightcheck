# 1.4.1

## Changes

- Security: `css-what` 6.2.2 → 8.1.0 through a pnpm override. Clears the three open Dependabot alerts (medium).
- Security: `parse5` 7.3.0 → 8.1.1 through a pnpm override. Clears a new high advisory ([GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84)) that made the audit check fail.
- CI: pull requests are now also scanned for secrets (Betterleaks) and insecure code (Semgrep).
- Lockfile: pruned the unused `jsdom` tree.

## Why

`cheerio` 1.2.0 is the latest release and still depends on the vulnerable versions of both packages.
Overrides apply to this repository only. Projects that install the package from npm resolve these
dependencies themselves, until `cheerio` ships a release with the patched versions.

## Build and tests

- `pnpm audit`: no known vulnerabilities
- `pnpm typecheck`, `pnpm test` (169 passed), `pnpm build`: OK
- Local crawl of two pages with the built CLI: OK

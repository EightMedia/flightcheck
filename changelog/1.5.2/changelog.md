# 1.5.2

## Changes

- Security: this repository installs patched `domutils` 4.1.2 through a pnpm override. `cheerio` 1.2.0 still depends on `domutils` 3, and a plain override to v4 breaks selectors (`adapter.isTag is not a function`). `packages/domutils-compat` re-exports `domutils` 4.1.2 plus the `domhandler` helpers that `css-select` 5 still reads from `domutils`.
- Patch/minor: `crawlee` 4.0.0 → 4.0.2, `@crawlee/http-client` 4.0.0 → 4.0.2, `tsx` 4.23.15 → 4.23.16, `typescript` 7.0.2 → 7.1.2, `@types/node` 26.6.11 → 26.6.12, pnpm 12.26.0 → 12.31.0.

## Why

Wekelijks onderhoud 2026-w52. The Dependencies check on `main` failed on two high `domutils` advisories ([GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf), [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr)). `cheerio` 1.2.0 is still the latest published release.

## Scope of the override

The override applies to installs of this repository. Projects that install `@eightmedia/flightcheck` from npm still resolve `cheerio`'s own dependencies until Cheerio ships `domutils` 4.1 or later. The HTML nesting limit in `loadHtml` stays in place.

## Build and tests

- `pnpm audit`: no known vulnerabilities
- `pnpm audit --prod --audit-level high`: clean
- `pnpm typecheck`, `pnpm test` (321 passed), `pnpm build`: OK
- Local crawl of two pages with the built CLI: status 200

## Who

Cursor cloud maintenance agent.

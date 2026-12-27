# 1.4.2

## Changes

- Security: crawled HTML is analyzed up to 512 nesting levels. Anything deeper is skipped, and the page record gets a `note` saying so.
- Security: the image check reads the `source` elements of a `picture` once, and only its direct children.

## Why

`cheerio` 1.2.0 (the latest release) depends on `domutils` 3, which has no patched version. Several of its
functions become very slow on extremely nested or wide documents, so a single crafted page could block a crawl:

| Page | Before | After |
|------|--------|-------|
| 50,000 nested elements (150 KB) | 26 s | 0.2 s |
| `picture` with 1,000 `source` and 1,000 `img` elements (12 KB) | 11 s | < 0.1 s |

Both limits are in the package itself, so they also protect projects that install it from npm.

[GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr) (`getFeed()`) does not affect
flightcheck: feed parsing is not used by flightcheck or by the code it runs in its dependencies.

## Remaining

`pnpm audit` keeps reporting `domutils` until `cheerio` ships a release with `domutils` 4.1 or later.
Overriding it does not work: `cheerio-select` 2.1.0 is incompatible with `css-select` 7.

# domutils-compat

Temporary pnpm override for this repository.

`cheerio` 1.2.0 still depends on `domutils` 3, which has open advisories. The patched release is `domutils` 4.1.0 or later. A plain override to v4 breaks Cheerio because v4 no longer re-exports `isTag` and the other helpers that `css-select` 5 still reads from `domutils`.

This package re-exports `domutils` 4.1.2 and those helpers from `domhandler`. Remove it when `cheerio` publishes a release that depends on `domutils` 4.1 or later.

The override applies to installs of this repository only. Projects that install `@eightmedia/flightcheck` from npm still resolve `cheerio`'s own dependencies. Flightcheck keeps the HTML nesting limit in `loadHtml` so crawled pages stay bounded either way.

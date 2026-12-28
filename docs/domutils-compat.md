# domutils compatibility shim

This repository overrides `domutils` to `packages/domutils-compat` so `pnpm audit` can use patched `domutils` 4.1.2 while `cheerio` 1.2.0 is still the latest npm release.

## Why the shim exists

`cheerio` 1.2.0 depends on `domutils` ^3.2.2. The published advisories are patched in `domutils` 4.1.0 and later. A plain override to v4 fails at runtime: `css-select` 5 still reads `isTag` from `domutils`, and v4 no longer re-exports those helpers.

The shim re-exports:

- everything from `domutils` 4.1.2
- `isTag`, `isCDATA`, `isText`, `isComment`, `isDocument` and `hasChildren` from `domhandler`

pnpm wires it in `pnpm-workspace.yaml`:

```yaml
packages:
  - packages/*

overrides:
  domutils: "workspace:domutils-compat@*"
```

## What this does not change

The override applies when this repository is installed. Projects that install `@eightmedia/flightcheck` from npm still resolve Cheerio's own dependency tree. Flightcheck keeps the HTML nesting limit in `loadHtml` so crawled pages stay bounded in both cases.

Remove the shim and the override when Cheerio publishes a release that depends on `domutils` 4.1 or later.

# 1.4.0

## Wat er verandert

- Runtime: `crawlee` 3.18.2 → 4.0.0. Per-run queue storage gebruikt `FileSystemStorageBackend` (Crawlee 4 heeft `MemoryStorage` gesplitst). HTTP-status komt van `response.status`.
- Engines: Node `>=22.15.0` (was `>=22.12.0`), gelijk aan de eis van Crawlee 4. `.nvmrc` blijft 24.
- Patch: `robots-parser` 3.1.1 → 3.1.2, `vitest` 5.1.1 → 5.1.2.
- Tooling: `@types/node` 24.19.2 → 26.6.11, pnpm pin 11.29.0 → 12.26.0.
- Security: de moderate `minimatch`-advisories via Crawlee 3 zijn weg. `@crawlee/basic@4` hangt op `minimatch` ^11.0.10. `pnpm audit` is schoon, ook onder `--prod --audit-level high`.

## Waarom

Wekelijks onderhoud 2026-w49: patch- en minor-updates toepassen, en majors meenemen omdat tests en build groen bleven.

## Build en tests

- `pnpm audit` — geen bekende vulnerabilities
- `pnpm audit --prod --audit-level high` — schoon
- `pnpm test` — 169 passed
- `pnpm typecheck` / `pnpm build` — OK
- `jscpd` (src, min-lines 100) — geen duplicaten
- Lokale crawl van twee pagina's op 127.0.0.1 — status 200, storage onder `.flightcheckStorage/`

## Open / upstream

- Majors in deze release horen review (`needs-review`): Crawlee 4 (runtime), `@types/node` 26 terwijl Node 24 de runtime blijft, pnpm 12.
- Deprecated transitive: `whatwg-encoding@3.1.1` via cheerio/jsdom. `lodash.isequal` en `@sapphire/shapeshift` zijn met Crawlee 4 verdwenen.

## Wie

Cursor cloud maintenance agent.

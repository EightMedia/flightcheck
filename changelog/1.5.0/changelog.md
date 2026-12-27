# 1.5.0

## Changes

- Secrets: patterns for Sanity, GitLab, npm, Slack, OpenAI, Anthropic, SendGrid, GitHub fine-grained tokens, restricted Stripe keys and database URLs with a password. Found values are masked and never tested with the provider.
- New check `public-files`: `.env` files, Git metadata, backups and source maps. Files are recognized by content, so catch-all pages are not reported.
- New check `vulnerable-versions`: versions the site shows (jQuery, Bootstrap, AngularJS, Next.js, public CDN files, WordPress) are looked up in the npm advisory database and at WordPress.org. Only names and versions are sent.
- `security-headers` judges values instead of presence: HSTS shorter than 180 days, CSP with `unsafe-inline`, `unsafe-eval` or broad script sources, ineffective clickjacking protection, Referrer-Policy that leaks URLs, and CORS that accepts any origin with credentials. It also checks homepage cookies for `Secure`, `HttpOnly` and `SameSite`.
- Crawl: mixed content, and fixed-version scripts from another host without an integrity hash.

## DNS findings

- www / non-www findings were `error` and are now `warning`. They depend on DNS or hosting that is often managed outside the site, so they should not stop a pipeline that fails on errors.
- SPF and DMARC are looked up on `example.com` when scanning `www.example.com`. They were always reported as missing on `www` hosts.
- A failed DNS lookup no longer counts as a missing SPF or DMARC record.

## Upgrade notes

- Both new checks are part of the default set. Leave them out with `--checks`.
- Sites that passed before can get new findings. `critical` is used for exposed files, secrets and critical advisories.
- `set-cookie` is no longer part of `headers` in the `security-headers` result.

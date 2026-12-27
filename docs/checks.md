# What Flightcheck checks

Simple overview of everything Flightcheck looks at when it audits a site.
Written for anyone who wants to know what is covered — no technical setup required.

For developers implementing or extending checks, see [check-api.md](./check-api.md).

## On every page (SEO & basics)

- Page title
- Heading (h1)
- Meta description
- Robots meta (e.g. noindex / nofollow)
- Template marker
- Meta title
- Character encoding (charset)
- Language
- Viewport (mobile-friendly)
- Doctype
- Canonical URL
- Color scheme
- Theme color
- Main content landmark (`<main>` — exactly one)

## Sharing & social previews

- Open Graph title
- Open Graph description
- Open Graph image
- Open Graph URL
- Open Graph type
- Open Graph site name
- Twitter card type
- Twitter title
- Twitter description
- Twitter image

## Icons

- Favicon
- Other site icons

## Tracking (detected if present)

- Google Tag Manager
- Google Analytics 4
- Universal Analytics
- Matomo
- Facebook Pixel
- Plausible

## Images

- Missing image alt text
- Empty image alt text
- Generic / unhelpful image alt text

## Accessibility (static checks)

- Multiple h1 headings on one page
- Skipped heading levels
- Missing language on the page
- Form fields without a label
- Positive tabindex (keyboard focus order)

## Security (secrets on the page)

- Leaked API keys / secrets in page HTML
- Leaked API keys / secrets in same-site JavaScript

Recognized secrets: Sanity, AWS, Google, GitHub, GitLab, npm, Stripe, Slack, OpenAI, Anthropic
and SendGrid keys, database URLs with a password, private keys, and generic `password` / `api_key`
assignments. Values are masked in reports and are never sent to the provider to test them.

## Security (resources on the page)

- Mixed content: `http://` resources or forms on an HTTPS page
- Fixed-version scripts from another host without an integrity hash. Scripts that update themselves,
  such as tag managers, are skipped because a hash would break them

## Security (publicly readable files)

- Environment files (`.env`, `.env.local`, `.env.production`)
- Git metadata (`.git/HEAD`)
- Common backup files (SQL dumps, `backup.zip`, `backup.tar.gz`, and `wp-config.php.bak` on WordPress sites)
- Source maps of the first 5 scripts on the homepage

A file is only reported when its content matches, so a site that answers every URL with a normal
page is not flagged. File contents never end up in the report. When a site blocks
the scanner, the report says that the files could not be checked.

On Vercel and Netlify, recognized by their response headers, only source maps are checked. These hosts
serve the build output and not the project folder, so the other files are very unlikely to be online.
The report says so. Use `--check-sensitive-files` to check them anyway.

Some firewalls block a visitor that requests these paths, so this check runs last. The scanner
identifies itself on every request as `flightcheck/<version> (+https://github.com/EightMedia/flightcheck)`.
To let it through on Vercel (Pro or Enterprise), run
[`vercel firewall system-bypass add <your IP> --domain <domain>`](https://vercel.com/docs/cli/firewall).

## Security (known vulnerable versions)

- Libraries that show their version, such as jQuery, Bootstrap, AngularJS, Next.js and files from
  public CDNs, looked up in the npm advisory database
- WordPress core, looked up at WordPress.org

Only library names and versions are sent, never the site. This is not a dependency scan: a library
that does not show its version is not checked.

## Security headers (site-wide)

- HSTS (force HTTPS), valid for at least 180 days
- Content Security Policy that really limits scripts (no `unsafe-inline`, `unsafe-eval` or wildcards)
- Clickjacking protection (X-Frame-Options or CSP) with a value that browsers accept
- X-Content-Type-Options (nosniff)
- Referrer-Policy that does not leak full URLs
- Permissions-Policy
- CORS that accepts any origin together with credentials
- Homepage cookies without `Secure`, `HttpOnly` or `SameSite`

## Domain & redirects

- Domain redirect (e.g. apex → www)
- Redirect is permanent (301/308)
- Redirect target is reachable
- www and non-www both point to the same preferred host
- SPF (email authentication)
- DMARC (email authentication)
- No more than one SPF or DMARC record

SPF, DMARC and www / non-www problems are never more than a warning: they are DNS or hosting
settings that are often managed outside the site, and the site itself works without them.

## Search engines (robots & sitemap)

- robots.txt exists
- robots.txt is valid
- robots.txt does not block the whole site
- robots.txt lists a sitemap
- Sitemap exists and is reachable
- Sitemap is not empty
- Sitemap URLs match the pages found on the site
- Pages found on the site are listed in the sitemap
- Pages in the sitemap still exist

## Agent readiness

- Content Signals in robots.txt (`ai-train` / `search` / `ai-input`)
- Explicit AI bot User-agent rules (e.g. GPTBot, ClaudeBot)
- llms.txt overview at `/llms.txt`
- Markdown content negotiation (`Accept: text/markdown`)
- Agent-useful Link response headers on the homepage
- Well-known protocol discovery (MCP, Agent Skills, API Catalog, ARD, A2A) — informational

## Technology (informational)

- Platform / framework / CMS / hosting / CDN fingerprints

## Note on redirect-only runs

If the start URL only redirects (for example a domain move), Flightcheck skips most
page checks and only covers redirects, DNS (SPF/DMARC), and the report.

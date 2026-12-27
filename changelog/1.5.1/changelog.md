# 1.5.1

## Changes

- `public-files`: a site that blocks the scanner no longer passes. The check ends as `failure`, lists what is `unchecked`, and adds the finding `public-files-not-checked` (`review`). A 403 on only the sensitive paths still counts as protected; one control request tells the two apart.
- `vulnerable-versions`: Next.js is recognized on Pages Router sites. Its version is not in `window.next` there, but in a constant of the client chunk. Tested with builds of Next.js 13.5, 14.2, 15.1 and 16.0.
- `vulnerable-versions`: a failed lookup adds the finding `vulnerable-versions-not-checked` (`review`), so it is visible in the report and not only in the run summary.

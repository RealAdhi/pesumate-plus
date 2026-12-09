# Working on PESUmate+

A Chrome MV3 extension that exports a PESU Academy course unit. Read
[docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) first, then [docs/ROADMAP.md](docs/ROADMAP.md).

## Commands
| Command | Does |
|---|---|
| `npm ci && npm run build` | builds `dist/` (load unpacked in Chrome, reload after each build) |
| `npm test` | unit tests on fixtures |
| `npm run e2e` | drives `dist/` in Playwright against an offline course page (needs Playwright installed) |

## Rules
1. Keep `LICENSE` (MIT, Mohit Paddhariya) and the README credit. Never rewrite upstream history.
2. Everything stays in the browser: no telemetry, no third-party servers, no remote code. Network
   requests only to `www.pesuacademy.com` and `files.pesuacademy.com`; "Open in Folio" lets the
   Folio page collect the files inside the browser.
3. Never log or commit credentials, SRNs, names, marks or other student data.
4. Be gentle with PESU servers: at most 4 requests at once, with timeouts and backoff. Never call
   `/Academy/a/i/*` (admin, returns 403 for students).
5. A new permission needs a one-line reason in HOW-IT-WORKS. New dependencies: MIT, Apache-2.0,
   BSD, ISC or MPL-2.0 only.
6. A scraper change updates `test/scrape.test.mjs` and `test/fixtures/site.mjs`.
7. Work on a branch, open a PR, merge. Commit messages carry no tool or assistant attribution.
8. Do not publish to a store or open issues or PRs upstream without the owner's approval.

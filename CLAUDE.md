# pesumate-plus

Private fork of [PESUmate](https://github.com/mohitpaddhariya/PESUmate) by Mohit Paddhariya
(MIT). A Chrome MV3 extension for PESU Academy (PES University) that lists a course unit's files
and bulk-downloads them: PDFs merged into one, Office files zipped. Goal of this fork: V2 with more
output formats, client-side PPTX conversion, and the bug fixes listed in `memory/AUDIT.md`.

## Read first
- `memory/CONTEXT.md` — what the extension does and how PESU Academy pages/endpoints work.
- `memory/AUDIT.md` — bugs (B##), performance (P#), security (S#), store compliance.
- `memory/MVP.md` — phased V2 plan. `memory/V2-RESEARCH.md` — libraries and options.
- `memory/TEST-PLAN.md` — live-site tests (owner runs them while logged in).
- `memory/QUESTIONS.md` — open decisions; don't assume answers.

## Layout
- `src/manifest.json`, `src/rules.json` (DNR CORS rule, scoped to pesuacademy initiators),
  `src/content/` (ISOLATED-world content script, shadow-DOM panel, no jQuery), `src/core/`
  (scrape, names, sniff, net - pure, unit-tested), `src/engine/` (pdf-lib/fflate work),
  `src/background/sw.js` (stateless relay + chrome.downloads), `src/offscreen/` (runs
  `src/engine/job.js`: download, convert, build outputs). `npm run build` → `dist/` (load unpacked).
- Tests: `npm test` (unit, `test/*.test.mjs`), `npm run e2e` (Playwright + offline fixture site in
  `test/e2e/`, fixtures in `test/fixtures/`, regenerate binaries with `scripts/make-fixtures.py`).
- `archives/core.js` — legacy console script that loads from a CDN; reference only, never ship it.
- `memory/DECISIONS.md` — owner decisions (P1-P7).

## Rules
1. **Credit and license:** keep `LICENSE` (MIT, © Mohit Paddhariya) and the "About this fork"
   credit in README. Any distribution must include the MIT notice. Upstream commits keep their
   original authors; never rewrite upstream history.
2. **Git identity:** commits are authored as `Adhithya Sriram <contact.adhithyasriram@gmail.com>`
   (check `git config user.name/user.email` before committing). Commit messages and files must not
   contain Co-Authored-By trailers, "Generated with ..." lines, or any mention of AI tools/vendors.
3. **Push:** `git -C <repo> -c push.negotiate=true push origin main`. No force-push to main.
   Never push to, open PRs on, or file issues on `upstream`. Do not publish (Chrome Web Store,
   releases, public mirrors) without explicit owner approval.
4. **Privacy:** all processing stays in the browser. No telemetry, no third-party servers, no
   conversion APIs (ConvertAPI, Google Drive/Apps Script, etc.). Network access only to
   `www.pesuacademy.com` and `files.pesuacademy.com`. Never log or commit credentials, SRNs,
   names, marks or other student data; redact in test results.
5. **No remote code:** every JS/WASM file ships in the package (MV3 policy). No CDN script tags.
6. **Licenses of new deps:** MIT/Apache-2.0/BSD/ISC/MPL-2.0 OK. AGPL/GPL-only (e.g. mupdf.js)
   needs owner approval first. Record each dependency + license + size in `memory/V2-RESEARCH.md`.
7. **Permissions:** add a Chrome permission only with a one-line justification in `memory/AUDIT.md`
   §5; prefer the narrowest host/initiator scope.
8. **Be gentle with PESU servers:** bounded concurrency (≤4), timeouts, backoff; never hit admin
   endpoints (`/Academy/a/i/*` returns 403 for students).
9. **Scraper changes** must update the fixtures/tests in `test/scrape.test.mjs` and `test/fixtures/site.mjs`.
10. Keep `memory/` up to date: mark bugs fixed with the commit hash, add new findings, log live
    test results as `memory/TEST-RESULTS-<date>.md`.

## Fixes already made in this fork
- `43b1d39`: popup version label (v1.0.0 → v1.1.0); guarded `decodeURIComponent` in the merge
  path's filename parsing (B07).
- `d347ff8` (PR #1, V2 phase 0): build to `dist/`, ISOLATED-world content script, scoped DNR rule,
  most AUDIT bugs (see AUDIT §0). Phase 1 (PR `v2-phase1`): offscreen engine, `chrome.downloads`,
  merged PDF with contents/bookmarks, PPTX/DOCX → structured text, MD/TXT/DOCX outputs.

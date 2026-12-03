# AUDIT — PESUmate v1.1.0 (upstream `f433a29`)

Line numbers refer to `content.js` as merged from upstream (unchanged by our fixes, which kept
line positions). Severity: **H** = wrong/lost output or broken core flow; **M** = real
user-visible problem or risk; **L** = polish, hygiene, docs.
Status column: `fixed` = fixed in this repo; `verify` = needs a live check (see TEST-PLAN.md).

## 0. V2 status (2026-12-03)
- **Phase 0 (`v2-phase0`)**: bugs marked `fixed (d347ff8)` below. Also fixed: P1 (only a ~28 KB
  content script on PESU pages; pdf-lib/fflate injected on demand), P2/P3 (pools of 3 with retry),
  P5 (STORE for compressed formats), P6 (no artificial sleeps), P8 (`npm run build` → `dist/` with
  runtime files only), P9 (one coalesced observer + one tab-list observer), S1 (content script now
  ISOLATED world, no page globals, no jQuery), S2 (DNR rule scoped with
  `initiatorDomains: ["www.pesuacademy.com"]`), S3 (`web_accessible_resources` removed), S4
  (`archives/` never packaged).
- Open after Phase 0: B04 (PPTX in merged PDF), B13 (multi-download prompt), B18 (bookmarks) →
  Phase 1.
- **Phase 1 (`v2-phase1`)**: B04, B13, B18 fixed; B08 mostly. P4 (heavy work moved out of the PESU
  page into an offscreen document; buffers live there, not in the site's renderer). S1 complete:
  the page never sees file bytes or libraries; only the content script's UI lives in the page
  (shadow DOM). `scripting` permission dropped again.
- Known limits (Phase 1): simplified PDF pages use Helvetica (WinAnsi) so non-Latin text
  (e.g. Devanagari, CJK) shows as `?` there (MD/TXT/DOCX keep it); slide layout, colours,
  SmartArt/charts (text only), EMF/WMF images are not rendered; legacy .ppt/.doc not converted;
  PDF text extraction without CMaps may miss text of CJK PDFs.

## 1. Architecture summary

| Aspect | Today |
|---|---|
| Manifest | MV3, v1.1.0, no service worker, no options page |
| Permissions | `declarativeNetRequest`; hosts `www.pesuacademy.com/*`, `files.pesuacademy.com/*` |
| Content script | One, on `/Academy/*`, `world: MAIN`, `document_idle`: pdf-lib + JSZip + content.js + panel.css |
| Discovery | Read class UUIDs + subject id from DOM onclicks → one GET per class to `studentProfilePESUAdmin` (`id=2`) → regex `downloadcoursedoc('…')` and `loadIframe('…downloadslidecoursedoc…')` from returned HTML |
| Download | `fetch(url, {credentials:'same-origin'})` from page world, sequential, 200 ms gap; CORS for CloudFront fixed by a static DNR header rule |
| Merge | pdf-lib `copyPages` into one doc, `save()`, blob + `<a download>` |
| "Conversion" | None. PPTX/DOCX/XLSX go into a ZIP. Legacy `.ppt/.doc` and anything else are skipped |
| UI | jQuery (from page) floating panel, MutationObservers for SPA re-render and tab change |
| State | In-memory `cache` keyed by unit tab text |
| Bundle | Code ~25 KB + libs 623 KB (pdf-lib 525 KB, JSZip 98 KB) + icons 28 KB. Repo also has 2.3 MB `icon.png` and `archives/` that would ship if the folder is zipped as is |
| Tests | Two Node self-tests (`scripts/test-errmsg.mjs`, `scripts/test-scrape.mjs`), both pass |

## 2. Bugs

| ID | File:line | Symptom | Cause | Fix idea | Sev | Status |
|---|---|---|---|---|---|---|
| B01 | content.js:437-451, 347 | After switching unit tab with the panel open, the list can show the **previous unit's files** under the new unit's name, and that wrong list is cached | Tab observer fires on the `class` attribute change of the tab, i.e. *before* the site's AJAX has replaced the class links. `fetchAndRender` then reads `[onclick*=handleclasscoursecontentunit]` from the stale DOM and caches it under the new name | Key on the unit id (`handleclassUnit('<id>')` of active tab) and the class links' 3rd arg (`coursecontentid`); only scan classes whose unit id == active unit id; wait for the content swap (observe the class list container) or fetch the unit's class list ourselves | H | fixed (d347ff8; live check T-04) |
| B02 | content.js:12, 317, 414 | Opening a second course in the same tab shows the first course's "Unit 1" files ("cached") | `cache` lives for the whole page session and is keyed only by unit tab text ("Unit 1") | Key cache by `subjectid + unitId`; clear on subject change | H | fixed (d347ff8; T-05) |
| B03 | content.js:263-266 | Legacy `.ppt` / `.doc` / `.xls`, images, videos, text files are silently dropped from Merge & Download and counted as "failed" | Only `%PDF` and `PK` magic bytes are handled | Add an "Other files" bucket to the ZIP; detect OLE (`D0 CF 11 E0`) explicitly and name with real extension | H | fixed (d347ff8) |
| B04 | content.js:240-262, 290-299 | Merged PDF silently lacks all PPTX content; user gets two files and must open PPTX separately (root of issue #1, likely of #5) | No conversion exists | V2: client-side PPTX → PDF (see V2-RESEARCH) with a per-file fallback | H | fixed (v2-phase1): PPTX/DOCX become simplified, structured pages in the merged PDF (originals in ZIP); full fidelity = MVP Phase 2 |
| B05 | content.js:193-309 | If anything throws outside the per-item try (pdf-lib `create`, `save()` OOM, JSZip `generateAsync`), the button stays "Downloading..." disabled and the progress bar stays visible forever | No outer try/catch/finally in `mergeAndDownload` | Wrap whole function; always reset button / progress; show the error | M | fixed (d347ff8) |
| B06 | content.js:305 | After a successful merge the button reads "Done" and stays disabled; you cannot re-run without refresh/tab switch | Button is never re-enabled | Re-enable after completion ("Download again") | L | fixed (d347ff8) |
| B07 | content.js:245 | A PPTX with a malformed `%` escape in `Content-Disposition` is counted as failed although it downloaded | `decodeURIComponent` not guarded in merge path (it is in the single-file path) | try/catch fallback to raw name | L | **fixed** (43b1d39) |
| B08 | content.js:228 | Encrypted (owner-password) PDFs merge as blank or garbled pages, reported as success | `ignoreEncryption: true` lets pdf-lib copy still-encrypted streams; pdf-lib cannot decrypt | Detect `/Encrypt`; decrypt with a capable lib (mupdf/qpdf-wasm or `@cantoo/pdf-lib`), else ship the original file in the ZIP and warn | M | mostly fixed: encrypted PDFs are not merged as garbled pages; their text is extracted with pdf.js into simplified pages (v2-phase1) and the original is kept in the ZIP. True decryption still open |
| B09 | content.js:249, 296 | DOCX/XLSX inside the "PPTX" ZIP; when no Content-Disposition, a DOCX gets a `.pptx` extension | Any `PK` file treated as PPTX; fallback appends `.pptx` | Sniff `[Content_Types].xml` / `ppt/` `word/` `xl/` prefixes inside the ZIP; name the ZIP "Office files" | M | fixed (d347ff8) |
| B10 | content.js:179 | Single-file download without `Content-Disposition` saves as e.g. `Intro to OS` with **no extension** | Fallback uses title only | Add extension from magic bytes / `Content-Type` | M | fixed (d347ff8; T-08) |
| B11 | content.js:177, 244 | Filenames containing an apostrophe get truncated (`Prof's notes.pdf` → `Prof`) | Regex class `[^;"'\n]` stops at `'` | Proper RFC 6266 parser (prefer `filename*`, then quoted `filename`) | L | fixed (d347ff8) |
| B12 | content.js:278 | Output is `Unit 1_Merged.pdf` for every course → collisions `(1)`, `(2)`; non-ASCII unit names become `slides` | Name built only from unit text, ASCII whitelist | Include course code/name; allow Unicode, strip only illegal path chars | M | fixed (d347ff8) |
| B13 | content.js:303-306 + 285, 296 | Second automatic download (ZIP after PDF) may be blocked by Chrome's "download multiple files" prompt | Two programmatic `<a download>` clicks from the page | Use `chrome.downloads` from a service worker, or one ZIP containing both | M | fixed (v2-phase1): all outputs saved with chrome.downloads into Downloads/PESUmate/<name>/ (verify no prompt live, T-06) |
| B14 | content.js:313 | If the unit tab changes during a scan, the new unit is never scanned; the panel shows the old unit | `_fetching` lock returns early with no queued re-run | Use an AbortController per scan; cancel and restart on tab change | M | fixed (d347ff8) |
| B15 | content.js:440-448, 434 | Switching tab or pressing Refresh during a merge wipes the list while the merge keeps writing status into it; item ids `#pesu-dl-item-i` now point to different files | No job isolation between scan/render and merge | Disable refresh/tab-triggered re-render while a job runs, or render job progress in its own area | M | fixed (d347ff8) |
| B16 | content.js:384-402 | Possible duplicate entries / double pages when the same file is linked both as `downloadcoursedoc('<uuid>')` and `downloadslidecoursedoc/<uuid>` | Dedup keys differ (uuid vs URL) | Dedup by the UUID extracted from both forms | M | fixed (d347ff8; T-03) |
| B17 | content.js:384-402 | Within a class, all `downloadcoursedoc` items come before all slide items, regardless of page order → merged PDF out of order | Two separate `.find()` passes | Single pass in document order over `[onclick]` | M | fixed (d347ff8; T-03) |
| B18 | content.js:389, 399 | Files with empty link text are all titled with the class name; merged PDF has no way to see where one file ends | Title fallback; no bookmarks | Add PDF outline (bookmark per file, grouped by class) | M | fixed (v2-phase1): bookmarks Contents > Class > File > Slide, contents page with links, footer on generated pages |
| B19 | content.js:378-381 | "Notes", "Question bank", "References" never appear (issue #4) | Scan hard-codes `id: '2'` (Slides, per `archives/core.js` RESOURCE_TYPES) | Scan the other ids (3, 4, 5, 6, 8) behind a "content types" selector | H | fixed behind opt-in "Content types" (d347ff8); ids still unverified (T-07) |
| B20 | content.js:206-208 | Progress hits 100 % when the last file *starts*; no progress during `save()` / zip | Percent computed before fetch | Count completed bytes/files; separate phase for save | L | fixed (d347ff8) |
| B21 | content.js:217 | One hung request stalls the whole merge; no cancel | No timeout / AbortController / Cancel button | Per-request timeout + retry with backoff; Cancel | M | fixed (d347ff8) |
| B22 | content.js:55-79, 82-84 | Multiple injections and leaked observers on slow pages / SPA swaps; repeated "Injecting UI" logs | `inject()` called on every body mutation while jQuery is missing → many `waitForJQuery` intervals; each `inject()` adds a new tab-observer, never disconnected | Single pending-inject flag; disconnect old observers; drop jQuery dependency | L | fixed (d347ff8) |
| B23 | content.js:383 | Scan parses server HTML with `$('<div>').html(response)` → all `<img>` in the pane start loading (extra requests) and inline `onerror` handlers can run | innerHTML on a document-owned element | Use `new DOMParser().parseFromString(html,'text/html')` (inert) | L | fixed (d347ff8) |
| B24 | content.js:404 | A class whose scan fails is silently omitted; panel says "Ready" with fewer files | Error only logged | Show "N classes failed — retry" | M | fixed (d347ff8) |
| B25 | content.js:123, 315 | With no active unit, cache key is `''` and title shows ` (n)` | No guard | Guard / fallback name | L | fixed (d347ff8) |
| B26 | content.js:166, 172 | Per-file buttons can be clicked repeatedly → parallel duplicate downloads | No disabled state | Disable while downloading | L | fixed (d347ff8) |
| B27 | popup.html:46 | Popup said v1.0.0 while manifest is 1.1.0 | Hard-coded | Read `chrome.runtime.getManifest().version` (needs script) | L | **fixed** (43b1d39, label only) |
| B28 | README.md "How it works", docs/DEVELOPER.md "Server security notes", docs/SECURITY.md, docs/CHANGELOG.md | Docs describe removed `getCourse` endpoints, `<a download>` for single files, supported "1.0.x"; CHANGELOG lacks 1.1.0 | Doc drift | Refresh docs in V2 | L | fixed (d347ff8, README) |
| B29 | content.js:116, 445 | Close then immediately switch tab can trigger a fetch (panel still `:visible` during slideUp) | Animation timing | Track an explicit `open` flag | L | fixed (d347ff8) |
| B30 | content.js:96, 155 | Panel/merge button not keyboard/screen-reader friendly (`javascript:void(0)` link, no ARIA, no focus management) | — | Proper buttons, `aria-live` status | L | fixed (d347ff8) |
| B31 | src/rules.json (was rules.json) | After the 302 to CloudFront, `Content-Disposition` is not readable by page/content-script `fetch()`, so real file names were never used (v1 fell back to link text + `.pptx`) | Cross-origin responses only expose CORS-safelisted headers; the DNR rule did not add `Access-Control-Expose-Headers` | DNR rule now also sets `Access-Control-Expose-Headers: Content-Disposition, Content-Length, Content-Type`; Phase 1 fetches from the extension origin (no CORS) | M | fixed (d347ff8; found by the offline e2e fixture, verify live T-08) |

### Upstream issues mapping
- **#1** (PPTX → PDF) = B04. **#4** (notes) = B19. **#5** ("failed to download" on Merge) — most likely
  the pre-PR-#6 403 on admin endpoints (fixed 2026-09-01) or pre-DNR CORS failures (fixed 2026-04-27);
  could also be B05/B21 today. Verify with T-06.

## 3. Performance

| ID | Where | Problem | Fix idea |
|---|---|---|---|
| P1 | manifest content_scripts | 623 KB of libs parsed on **every** `/Academy/*` page (dashboard, attendance, results), even if never used | Inject only a tiny loader; load heavy libs on demand in an offscreen document / worker |
| P2 | content.js:372-406 | Class scans strictly sequential + 300 ms sleep each (a 15-class unit ≥ 4.5 s of pure sleeping) | Concurrency pool of 3-4 with jitter; cache per class |
| P3 | content.js:204-276 | Downloads strictly sequential + 200 ms sleep | Pool of 3-4 parallel fetches (PESU-MAX advertises parallel downloads) |
| P4 | content.js:199-299 | All file bytes held in memory twice (source + merged), in the PESU page's renderer; big units can OOM the tab | Merge in an offscreen document/worker; stream to disk with `showSaveFilePicker` / `chrome.downloads`; release buffers early |
| P5 | content.js:295 | ZIP compresses already-compressed PPTX/PDF (DEFLATE) — slow, no gain | `compression: 'STORE'` for already-zipped formats |
| P6 | content.js:292 | Artificial `setTimeout(500)` before zipping | Remove (yield with `await null` only if needed) |
| P7 | content.js:12 | Cache lost on every reload; same files re-downloaded each time | Persist the file *list* (not bytes) in `chrome.storage.session`/`local`; optionally bytes in Cache Storage/OPFS with size cap |
| P8 | repo | 2.3 MB `icon.png` + `archives/` + `docs/` + `scripts/` would ship in a naive zip | Build step producing `dist/` with only runtime files |
| P9 | content.js:56-66 | Body-wide subtree MutationObserver for the whole session | Narrow to the course container, or use the site's own navigation hooks |

## 4. Security / privacy

| ID | Concern | Risk | Recommendation |
|---|---|---|---|
| S1 | Content script runs in `world: MAIN` | Page scripts (and any XSS on pesuacademy.com) can tamper with `PDFLib`/`JSZip`/our functions; our globals clobber page globals; no `chrome.*` APIs available | Move logic to ISOLATED world + service worker/offscreen; keep only what truly needs page context (none — CSRF meta and cookies are reachable from ISOLATED world with host permissions) |
| S2 | DNR rule (rules.json) has no `initiatorDomains` | Adds `ACAO: www.pesuacademy.com` + `ACAC: true` to *every* XHR/fetch response from `files.pesuacademy.com` regardless of who initiated it. Only pesuacademy.com origin benefits, so low risk, but broader than needed | Add `"initiatorDomains": ["www.pesuacademy.com"]`, or fetch from an extension context with host permission and drop DNR entirely |
| S3 | `web_accessible_resources: lib/*` | Lets any pesuacademy.com script (or fingerprinting) detect the extension; not needed since libs are injected via manifest | Remove |
| S4 | `archives/core.js` loads scripts from cdnjs | Remote code; must never ship (MV3 policy) | Exclude from package / delete |
| S5 | Data handling | Good: no telemetry, no third-party hosts, session cookies not read. Must stay this way. Rejected upstream PRs #2 (ConvertAPI) and #3 (Google Apps Script on a contributor's Drive) would send students' course files to third parties | Policy: all conversion client-side, no third-party servers (rule in CLAUDE.md) |
| S6 | Upstream `feat/pesumate-ai` branch | Hands the Gemini API key to MAIN world via `postMessage` and calls Gemini with `?key=` from the page → page scripts can read the key; course content goes to Google | Do not adopt as-is. If AI is ever added: opt-in, key stays in the service worker, clear disclosure |
| S7 | Course material copyright / PESU ToS | Bulk download of material the student can already access; redistribution would be the problem | Never upload/share; disclaimer in README/store listing; ask PESU/maintainer (QUESTIONS.md) |

## 5. Chrome Web Store compliance

| Item | Status |
|---|---|
| MV3 | Yes |
| Remotely hosted code | None in the runtime path; `archives/core.js` must be excluded from the package (S4). Any WASM (mupdf, LibreOffice) must be bundled, never loaded from a CDN |
| Permission justifications (V2) | `declarativeNetRequest`: add CORS + expose headers to `files.pesuacademy.com` responses, only for requests initiated by `www.pesuacademy.com` (content-script relay fallback used only if the site rejects extension-origin requests). `offscreen`: a hidden extension page downloads and converts files (pdf-lib, fflate, pdf.js) only while an export runs; closed 90 s after the last job. `downloads`: save outputs into Downloads/PESUmate/<name>/ without the page's multi-download prompt. (`scripting` was used in Phase 0 only and is removed.) Hosts: `www.pesuacademy.com` (course pages, scan + download endpoints), `files.pesuacademy.com` (CloudFront file host). |
| Minimal permissions | Mostly. Remove `web_accessible_resources` (S3), scope DNR rule (S2). V2 will add `downloads`, `offscreen`, `storage` — each needs a justification in the dashboard |
| Single purpose | OK ("download and package PESU Academy course material") — keep AI chat / attendance out or justify |
| Privacy policy + data disclosure | Required in dashboard: handles "website content" and relies on authentication session. Needs a short public privacy policy page (no collection, no transfer) |
| Branding / trademark | Name "PESUmate" and PESU colours; must not imply it is official. Add "Unofficial, not affiliated with PES University" |
| Store listing assets | 128 px icon exists; screenshots and a 440x280 promo tile missing |
| Description accuracy | Current description says "zip PPTX" — fine; don't claim conversion until it ships |
| License | MIT allows publishing a fork, with LICENSE + copyright notice kept. Courtesy: tell the upstream author before publishing (QUESTIONS.md) |

# CONTEXT — what PESUmate is and how PESU Academy works (as far as the code reveals)

Last updated: 2026-12-03. Upstream snapshot: `mohitpaddhariya/PESUmate` `main` @ `f433a29` (v1.1.0, 2026-09-01).

## 1. The project

- **PESUmate** is a Chrome (MV3) extension by **Mohit Paddhariya** (MIT License, © 2026) for
  PES University students. On a course page of PESU Academy it adds a "PESUmate" tab next to
  the unit tabs. Clicking it opens a floating panel that lists every downloadable file of the
  active unit and offers:
  - **Merge & Download**: all PDFs merged into `<Unit>_Merged.pdf` (pdf-lib), all ZIP-based
    Office files (PPTX/DOCX/XLSX) bundled into `<Unit>_PPTX_files.zip` (JSZip).
  - Per-file download buttons.
- **Important correction to the brief:** upstream does *not* convert anything. There is no
  PPTX to PDF (or PDF to PPT) conversion today; PPTX files are only zipped. Conversion is the
  open feature request upstream issue #1 (owner's own, open since 2026-02-25).
- **pesumate-plus** (this repo) is a private fork of it. Upstream history is merged in
  (merge commit with `--allow-unrelated-histories`); remote `upstream` points to the original.

### Upstream repo facts
| Item | Value |
|---|---|
| License | MIT (LICENSE file present, "Copyright (c) 2026 Mohit Paddhariya"). Keep LICENSE + credit in every distribution. |
| Commits on main | 9 (8 by Mohit Paddhariya, 1 by Merull Shah / `melwarebytes` via PR #6) |
| Other branch | `upstream/feat/pesumate-ai` (Mar 2026, unmerged): "v2.0.0" with Gemini AI chat over slides, pdf.js, a bundled `pptx-to-html.browser.js`, service worker + ISOLATED bridge. Useful reference for pptx parsing / pdf.js wiring. |
| Issues | #1 PPTX to PDF with format preservation (open, enhancement); #4 "Ability to download notes" (open, owner agreed); #5 "Not able to merge and create PPT" — Merge shows "failed to download" (open, no reply) |
| PRs | #2 ConvertAPI-based PPT to PDF (open; owner refused: "no paid or closed-source technologies"); #3 Google Apps Script conversion via a contributor's own Google Drive account (open; privacy problem: student files go through a third party's account); #6 merged (DOM-read IDs, drop 403 admin endpoints) |
| Owner's stated policy | No paid or closed-source tech in the project. |

## 2. Files (upstream)

| File | Role |
|---|---|
| `manifest.json` | MV3, v1.1.0. Permission `declarativeNetRequest`; hosts `www.pesuacademy.com`, `files.pesuacademy.com`. One content script on `https://www.pesuacademy.com/Academy/*` in `world: MAIN` with `lib/pdf-lib.min.js`, `lib/jszip.min.js`, `content.js`, `panel.css`. No service worker. |
| `rules.json` | Static DNR rule: on `xmlhttprequest` responses from `files.pesuacademy.com`, set `Access-Control-Allow-Origin: https://www.pesuacademy.com` and `Access-Control-Allow-Credentials: true`. |
| `content.js` (~480 lines) | Everything: boot, UI injection (jQuery from the page), DOM scraping, API calls, download, merge, zip, cache, tab observer. |
| `panel.css` | Panel styles (PESU blue `#0091CD`, navy `#1d3756`). |
| `popup.html` | Static toolbar popup (instructions only). |
| `lib/pdf-lib.min.js` | pdf-lib 1.17.1 (525 KB, MIT; upstream unmaintained since 2021). |
| `lib/jszip.min.js` | JSZip 3.10.1 (98 KB, MIT/GPLv3 dual). |
| `archives/core.js` | Old console-paste version: loads pdf-lib/JSZip from cdnjs. Not used by the extension. Contains `RESOURCE_TYPES` map (see 3.4). Must not ship in a store package (remote code). |
| `scripts/test-*.mjs` | Node self-tests that extract `errMsg` and the scraping regexes from `content.js`. Run: `node scripts/test-errmsg.mjs && node scripts/test-scrape.mjs`. |
| `icon.png` | 2048x2048, 2.3 MB source icon. Not referenced by the manifest, but ships if the folder is zipped. |
| `docs/` | CHANGELOG (stale, only 1.0.0), CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, DEVELOPER (best technical reference). |

## 3. How PESU Academy works (inferred from code, docs, and tests pinned against live markup)

### 3.1 Site stack
- Server-rendered Java-style app under `https://www.pesuacademy.com/Academy/`, jQuery on the
  page, partial page swaps via AJAX (an "SPA-ish" feel: `#courselistunit` gets re-rendered).
- CSRF: `<meta name="csrf-token">`; the site's `doAjaxCall()` sends it as `X-CSRF-Token`.
- Session cookie auth; the extension rides the user's existing session.
- Server checks `Sec-Fetch-Dest`: `<a>` navigation (`document`) and `fetch()` (`empty`) work;
  loading the download URL in an `<iframe>` returns HTTP 500.
- Namespaces: `/Academy/s/...` = student endpoints; `/Academy/a/...` = mixed;
  `/Academy/a/i/*` = admin, returns `403 Access denied for student role` for students
  (that is why `getCourse` / `getCourseClasses` were dropped in PR #6).

### 3.2 Course page DOM
- **Unit tabs:** `#courselistunit li a` with `onclick="handleclassUnit('<coursecontentid>')"`.
  Active unit = `li.active`.
- **Class (lecture) links:** `onclick="handleclasscoursecontentunit('<classUuid>','<subjectid>','<coursecontentid>','<classNo>',<type>,event)"`.
  A class appears once per content type (type 1,2,3,5,...,10), so the UUID repeats.
  Group 1 = class UUID, group 2 = subject id (e.g. `22902`), group 3 = unit id (e.g. `69624`).
- Example class UUID: `3f0ce449-ec4d-449a-a113-f9233218bbb5`.

### 3.3 Per-class content pane (the scan call)
```
GET /Academy/s/studentProfilePESUAdmin
    ?url=studentProfilePESUAdmin&controllerMode=6403&actionType=60
    &selectedData=<subjectid>&id=2&unitid=<classUuid>
Header: X-CSRF-Token
-> HTML fragment (slide viewer markup)
```
- `unitid` must be the **class UUID**; the numeric unit id returns the MCQ pane (no links).
- Two kinds of download links inside the returned HTML:
  1. Slides: `<a onclick="loadIframe('/Academy/a/referenceMeterials/downloadslidecoursedoc/<uuid>#view=FitH&toolbar=0&navpanes=0&scrollbar=0','<uuid>')">`
     plus `downloadslidecoursedoc` in the onclick. Fetch the URL without the `#` fragment.
  2. Docs: `onclick="downloadcoursedoc('<uuid>')"` → `/Academy/s/referenceMeterials/downloadcoursedoc/<uuid>`.
- Note the site's own typo `referenceMeterials`.

### 3.4 Resource types (hypothesis, from `archives/core.js`)
`{ 2: Slides, 3: Notes, 4: QA, 5: Assignments, 6: QB, 7: MCQs, 8: References }`.
The scan hard-codes `id=2`. **Hypothesis:** `id` selects the resource type, so Notes (3),
Question Bank (6), References (8) etc. are never scanned — which would explain upstream issue #4
("Ability to download notes"). DEVELOPER.md says the `type` argument in the onclick is ignored by
the server, but that is a different parameter. Verify in TEST-PLAN T-07.

### 3.5 File delivery
- Download URLs on `www.pesuacademy.com` 302-redirect to CloudFront at `files.pesuacademy.com`,
  which sends no CORS headers. The DNR rule adds them so the page-world `fetch()` can read the bytes.
- File type is detected by magic bytes: `%PDF` → PDF; `PK` → OOXML/ZIP. Anything else
  (legacy `.ppt`/`.doc` = OLE `D0 CF 11 E0`, images, video) is "skipped".
- File name: from `Content-Disposition` if present, else link text.

## 4. Glossary
- **Unit** = a top-level tab of a course (Unit 1..5). **Class** = one lecture inside a unit;
  each class has one or more files. **Subject id** = numeric course id.
- **Merge** = append pages end-to-end into one PDF.

## 5. Competitors (see V2-RESEARCH.md §6)
PESU-MAX (Chrome, ~3,000 users, 5.0★, v5.0.2 Nov 2026: parallel slide download + attendance /
SGPA / CGPA), PESU Academy Slide Downloader (Firefox, Yaashvin S V, v1.0, All Rights Reserved,
PDF merge + PPTX, `PESU_Slides` folder, dedupe).

## 6. V2 architecture (pesumate-plus, 2026-12-03)
```
PESU page ── content.js (ISOLATED, ~27 KB): tab + shadow-DOM panel, DOM scrape, scan calls (CSRF)
   │ runtime.sendMessage(pm:export {items, outputs})          ▲ tabs.sendMessage(pm:event progress/item/done)
   ▼                                                          │
sw.js (stateless relay, validates URLs) ── chrome.downloads ── Downloads/PESUmate/<Course - Unit>/
   │ creates on demand
   ▼
offscreen.html/js: fetch files (credentials: include, pool 3, timeout/retry/cancel)
   → sniff → PPTX/DOCX parser, pdf.js text (lazy) → merged PDF (pdf-lib), ZIP (fflate), MD, TXT, DOCX
   ↳ fallback: if the site answers extension requests with the login page, the content script
     fetches in the page origin and streams bytes back (pm:relay-fetch / pm:relay-chunk)
```
Unknowns that only a live test can settle: whether PESU sends the session cookie to extension-origin
requests (offline fixture with a SameSite-default cookie: yes), course-title selector, the content
type ids (T-07), real file sizes/timings.

# TEST PLAN — manual workflows on the live site

Who runs it: the owner, logged into PESU Academy in Chrome, with the AI browser-assistant extension
driving / observing the page. Each test lists exact steps and what to record. Record results in a
new file `memory/TEST-RESULTS-<date>.md` (never commit personal data: no SRN, name, photo, marks;
redact UUIDs if unsure).

## Setup (once per session)
1. In the clone: `npm ci && npm run build`. Then `chrome://extensions` → Developer mode ON →
   **Load unpacked** → select the `dist/` folder (not the repo root). Note the version on the card.
   Remove/disable the old v1 PESUmate first so two panels don't fight.
2. Log in at https://www.pesuacademy.com/Academy/ normally (the owner types the password; the assistant
   never handles credentials).
3. Open DevTools (F12) → Console → filter `[PESUmate]`. Keep the Network tab open, filter
   `studentProfilePESUAdmin|downloadslidecoursedoc|downloadcoursedoc|files.pesuacademy`.
4. Pick two courses: **Course A** with many PPTX files, **Course B** with mostly PDFs.

## T-01 Injection and panel
1. My Courses → Course A → Course Units.
2. Expect a "PESUmate" tab at the end of the unit tabs. Click it.
3. Expect panel bottom-right with title `<Unit> (N)` and status `Ready`.
Record: time from click to Ready; N; console errors.

## T-02 Scan correctness vs. the site
1. On Unit 1 of Course A, manually open every class and count files under Slides.
2. Compare with the PESUmate list (titles and count).
Record: missing items, extra items, duplicates (B16), order differences (B17).

## T-03 Duplicates and order
1. In T-02 data, look for the same file appearing twice (same name or same size).
2. In DevTools Network, open one `studentProfilePESUAdmin` response → search for
   `downloadcoursedoc(` and `downloadslidecoursedoc/` — note whether the same UUID appears in both forms.
Record: yes/no + an example (redacted). Confirms or kills B16/B17.

## T-04 Unit tab switch while panel open (B01, B14)
1. Panel open on Unit 1 (wait for Ready). Click Unit 2 tab.
2. Expect the list to change to Unit 2 files. Compare first and last titles with the site's Unit 2.
3. Repeat but click Unit 3 **while** the Unit 2 scan is still running.
Record: did the list ever show Unit 1 files labelled as Unit 2? Did Unit 3 ever get scanned?

## T-05 Course switch without reload (B02)
1. Panel open on Course A Unit 1 (Ready).
2. Navigate (site menus, no F5) to Course B → Course Units → Unit 1 → PESUmate tab.
Expect: Course B files, status `Ready` (not `Ready · cached`).
Record: status text and whether files belong to Course A.

## T-06 Merge & Download (issue #5, B13, B05)
1. Course A Unit 1 → Merge & Download.
2. Watch per-item states (merged / zipped / skipped / failed) and the final status.
3. Watch for Chrome's "This site is trying to download multiple files" prompt.
Record: counts per state, total time, output file names and sizes, whether both PDF and ZIP were
saved, any prompt, any item that failed (copy the console line), whether the button reset.
Then open `<Unit>_Merged.pdf`: page count matches the sum? Any blank/garbled pages (B08)?

## T-07 Other content types (issue #4, B19)
1. On any class, click the site's own Notes / Question Bank / References sections and note in
   Network the request URL — especially the `id=` parameter of `studentProfilePESUAdmin`.
2. In Console, run (read-only GET, same as the extension does), replacing placeholders from the
   Network tab:
   ```js
   $.get('/Academy/s/studentProfilePESUAdmin', {url:'studentProfilePESUAdmin', controllerMode:'6403',
     actionType:'60', selectedData:'<subjectid>', id:'3', unitid:'<classUuid>'}).then(h =>
     console.log(h.length, (h.match(/downloadcoursedoc|downloadslidecoursedoc/g)||[]).length))
   ```
   Repeat for `id` = 2, 3, 4, 5, 6, 7, 8.
Record: a table `id → link count`, and which site section each id corresponds to.

## T-08 Single-file download (B10, B11, B26)
1. Click 3 individual items: one PDF, one PPTX, one with an apostrophe or non-ASCII in its name if available.
Record: saved file names and extensions; whether any lacked an extension; double-click behaviour.

## T-09 Edge files
Find and record (from any course): an encrypted/protected PDF, a legacy `.ppt` or `.doc`, an image
or video, a very large file (> 50 MB). Run Merge & Download on that unit.
Record: how each was handled (merged / zipped / skipped) and if output is correct.

## T-10 Session expiry
1. Open the panel, then log out in another tab (or wait for timeout).
2. Click Refresh in the panel, then Merge & Download.
Record: messages shown (expect a clear "log in again", today likely "skipped"/"failed").

## T-11 Performance baseline
On the biggest unit you have: record number of classes, files, total MB, scan time, merge time,
peak memory of the tab (Chrome Task Manager, Shift+Esc). Repeat after each phase for comparison.

## T-12 Non-course pages
Open Dashboard, Attendance, Results pages. Expect no PESUmate tab, no errors, and note any
slowdown. Record the Task Manager memory of the tab with and without the extension enabled (P1).

## T-13 Privacy check
With the Network tab unfiltered during T-06, confirm all requests go only to `www.pesuacademy.com`
and `files.pesuacademy.com` (plus the site's own third parties, which exist without the extension).

## Reporting template (per test)
```
T-xx | date | extension commit | course (code only) | PASS/FAIL | notes | console excerpt (redacted)
```


---
# V2 additions (Phase 0 + 1) — run after the setup above with the `dist/` build

What is already covered offline (`npm test`, `npm run e2e` against a synthetic copy of the course
page): scan, order/dedup, unit switch, cache, cancel, retry, all five outputs, relay fallback,
logged-out message. What only you can check is the real site and real files:

## T-14 Direct download path (most important)
1. Export Unit 1 of Course A with only **Merged PDF** ticked.
2. In the panel summary, check whether it says "files were fetched through the page".
Record: present/absent. Absent = the extension's own requests carry your session (fast path).
Present = fallback relay was needed (works, slower); note it so we can make it the default.
Also record in DevTools (service worker / offscreen: `chrome://extensions` → PESUmate+ →
"Inspect views") any red errors.

## T-15 All outputs on a mixed unit
1. Course A (many PPTX) → tick Merged PDF, ZIP, Markdown, Text, Word → Export.
2. Expect no "download multiple files" prompt; five files in `Downloads/PESUmate/<Course - Unit>/`.
Record per output: opens? size? time. Then:
- PDF: first page = Contents with page numbers that jump correctly when clicked; bookmarks panel
  shows Class > File > Slide titles; PPTX slides appear as "simplified" pages with title, bullet
  levels, tables, images, speaker notes; real PDF pages unchanged.
- ZIP: `NN - Class/` folders, real file names/extensions, `INDEX.txt` lists everything.
- MD/TXT: slide titles as headings, nested bullets, notes. Paste one unit's `.md` into an LLM and
  ask for a summary of one slide — note whether structure was understood.
- DOCX: opens in Word/Google Docs/LibreOffice without repair prompt; headings navigable.
Record files that came out as placeholders or "in ZIP only" and why (legacy .ppt, encrypted...).

## T-16 Course title detection
Check the **Name** field in the panel. Record what it shows (course code/name or "Course <id>").
If wrong, copy (redacted) the outer HTML of the element that shows the course title so the
selector in `src/core/scrape.js#detectCourseName` can be fixed.

## T-17 Big unit + cancel
Largest unit: Export with all outputs; at ~30 % press Cancel; then Export again to completion.
Record: cancel response time, total time, Chrome Task Manager memory of "Extension: PESUmate+"
(offscreen) at peak, and that the page itself stays responsive.

## T-18 Session expiry during export
Start an export, log out in another tab mid-way. Expect "Export failed: ... web page instead of
the file (logged out?)" or per-file errors, never a corrupt output.

# Live test results - 2026-12-10

One course, Unit 1, Slides only. All files were PDFs.

| Test | Result |
|---|---|
| T-01 injection and panel | PASS |
| T-02 scan matches the page | PASS (12 files, 11 classes) |
| T-15 all outputs | PASS (PDF 350 pages incl. contents, ZIP, MD, TXT, DOCX saved) |
| T-07 type ids | Read from the column links: 2 Slides, 3 Notes, 5 Assignments, 6 Question bank, 7 Q&A, 8 MCQs, 9 References, 19 FAQs |
| T-16 course title | FAIL before this change (showed the subject id); breadcrumb `.cmc_breadcrum` |

Found and fixed: class names included the row's counts (handler sits on the `<tr>`); course
name not detected; Q&A and References used the wrong ids; name field empty after a cached
unit switch; folder name cut shorter than file names.

UI: the tab inside the unit tabs was replaced by a floating button; pixel-style panel with
light/dark themes (choices kept in the page's localStorage, no new permission).

Still open: PPTX/DOCX not tested on real files; `npm run e2e` not run (Playwright not installed).

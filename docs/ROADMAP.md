# Roadmap

## Checked on the live site (2026-12-10)
One course, Unit 1, Slides only: 12 files in 11 classes matched the page; all five outputs saved.

## Not yet checked on the live site
- PPTX and DOCX conversion on real course files
- Notes, Assignments, Question bank, Q&A, References
- Switching units and courses mid-scan, session expiry, very large units
- `npm run e2e` since the panel redesign (the same flow was driven by hand in Edge)
- Dark slides and Open in Folio on a PowerPoint-based course

## Known limits
- Simplified PDF pages draw Latin text only; MD, TXT and DOCX keep every script
- Slide design, animations and SmartArt layout are not reproduced
- Legacy `.ppt` / `.doc` stay unconverted in the ZIP
- Encrypted PDFs are shown as text; the original is in the ZIP
- Export covers one unit at a time
- Dark mode covers PDF output; PPTX and DOCX originals are unchanged

## Ideas
- One-click install from the Chrome Web Store
- Hand a unit to the Folio desktop and mobile apps
- Whole-course export
- Remember what was already downloaded

## Decisions
- Load unpacked only for now; free; no accounts
- Single purpose: course material, no attendance or GPA tools

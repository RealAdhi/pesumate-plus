# Roadmap

## Checked on the live site (2026-12-10)
- Software Engineering Unit 1: 12 slide files, all outputs, dark mode, Open in Folio
- Machine Learning Unit 2: slides, notes, question bank, Q&A and references (13 PDF, 14 Word files)

## Not yet checked on the live site
- A whole PowerPoint unit exported on the real site with the installed extension (tested on real
  decks outside it)
- Assignments, session expiry, switching courses mid-scan, very large units
- `npm run e2e` since the panel redesign (the same flow is driven by hand in Edge)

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

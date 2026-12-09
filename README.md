> ## About this fork
>
> **pesumate-plus** is a private fork of [PESUmate](https://github.com/mohitpaddhariya/PESUmate)
> by **Mohit Paddhariya**, released under the MIT License (see [LICENSE](LICENSE)).
> All original code, design and credit belong to the upstream author and contributors;
> upstream history is preserved in this repository. This fork is V2
> (more output formats, PPTX conversion, fixes) and is developed separately from upstream. Planning notes live in [`memory/`](memory/).

# PESUmate+

Unofficial Chrome extension for [PESU Academy](https://www.pesuacademy.com/Academy/). Not affiliated
with PES University. On a course page it adds a **PESUmate** button at the bottom right; its panel
lists every file of the active unit and exports the whole unit in one go. The panel has a
pixel style with light and dark themes.

## Features
- One click exports the whole unit as any of:
  - **Merged PDF** with a clickable contents page and bookmarks (Class > File > Slide). PDFs keep
    their pages; PowerPoint/Word files become *simplified* pages that keep the structure (slide
    title, bullet levels, tables, images, speaker notes).
  - **ZIP of originals** in `NN - Class/` folders with an `INDEX.txt`.
  - **Markdown**, **plain text** and **Word (DOCX)**: structured text (headings per class, file and
    slide/page; nested bullets; tables; notes) that reads well in notes apps and LLMs.
  - Saved into `Downloads/PESUmate/<Course - Unit>/`; every file accounted for.
- Parallel, polite downloads (3 at a time) with timeouts, retries and a Cancel button.
- Correct file names and extensions (read from the server and from the file bytes).
- Per-file download buttons, select/deselect files, editable output name (course + unit).
- Optional extra content types (Notes, Question bank, ...) - experimental until verified.
- Works after the site swaps units/courses without a reload.

## Install (load unpacked)
1. `npm ci && npm run build` (Node 20+). This creates `dist/` with only the runtime files.
2. Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → select `dist/`.
3. Open a course on PESU Academy → Course Units → press the **PESUmate** button.

## Development
- `npm test` - unit tests (Node test runner) on fixtures in `test/fixtures/`.
- `npm run e2e` - builds, loads `dist/` into Playwright Chromium and drives an offline copy of the
  course page (`test/e2e/server.mjs`, HTTPS with a self-signed cert). `SHOTS=<dir>` saves screenshots.
- `python3 scripts/make-fixtures.py` regenerates the synthetic PDF/PPTX/DOCX fixtures.
- Source: `src/content/` (ISOLATED-world content script + shadow-DOM panel), `src/core/`
  (scraping, naming, sniffing, networking), `src/engine/` (PPTX/DOCX/PDF reading, PDF/ZIP/MD/TXT/
  DOCX writing; runs in the offscreen document), `src/offscreen/`, `src/background/` (service
  worker + `chrome.downloads`).
- Limits: simplified PDF pages draw Latin text only (others show `?`; MD/TXT/DOCX keep them);
  slide design/animations/SmartArt layout are not reproduced; legacy `.ppt/.doc` stay in the ZIP.

## Privacy
Everything runs in your browser. The extension only talks to `www.pesuacademy.com` and
`files.pesuacademy.com` using your existing session. No analytics, no third-party servers.

## License and credit
MIT - see [LICENSE](LICENSE). Based on **PESUmate** by **Mohit Paddhariya**. Bundled libraries are
listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) (pdf-lib, fflate, pdf.js).

# DECISIONS — owner answers (2026-12-03)

Answers to `QUESTIONS.md`. Newest first; each entry says what it changes in the plan.

| # | Decision | Consequence |
|---|---|---|
| P1 | **Load-unpacked only** for now. No Chrome Web Store release. | No store listing, privacy-policy page or promo assets needed yet. Packaging = `npm run build` → load `dist/`. AUDIT §5 store items stay open but are not blockers. |
| P2 | Extra formats: **TXT, DOCX, Markdown**, plus the existing merged PDF and ZIP. | Phase 1 outputs: merged PDF (bookmarks + contents page), organised ZIP, `.md`, `.txt`, `.docx`. Images/Anki/EPUB are not planned. |
| P3 | **Fully separate from upstream.** Keep the MIT license and credit; no need to contact the upstream author. | Name "PESUmate+"; LICENSE + README credit + `THIRD_PARTY_NOTICES.txt` ship in `dist/`. No PRs/issues upstream. |
| P4 | **Free.** | No payments, accounts or licensing code. |
| P5 | Simplified PPTX pages are fine **if they keep the structure of the original and stay readable by LLMs**. | PPTX → structured model (slide titles → headings, bullet hierarchy, tables, speaker notes, images). Used for MD/TXT/DOCX and for "simplified" pages in the merged PDF; originals always kept in the ZIP. LibreOffice-WASM fidelity converter stays a possible later add-on (MVP Phase 2). |
| P6 | Scope: **whole unit** per export. | One export = the active unit (all classes, selectable per file). No multi-unit/whole-course mode for now. |
| P7 | **No attendance/GPA now** (avoid scope creep). | Possible later feature: the extension already runs on the logged-in PESU Academy session, so attendance/SGPA views would need no new access (only new pages/endpoints to read). Revisit after V2 is stable; keep single purpose until then. |

## Engineering decisions taken while implementing (2026-12-03)
- **No AGPL dependencies** (no mupdf.js). Libraries: pdf-lib (MIT), fflate (MIT), pdf.js (Apache-2.0, Phase 1, loaded only in the offscreen document). DOCX is written by our own small OOXML writer (no `docx` package) to stay light.
- **Build:** esbuild → `dist/` (runtime files only). `dist/` is not committed; run `npm ci && npm run build`.
- **Two PRs:** `v2-phase0` (fixes, build, permissions, lazy engine) then `v2-phase1` (service worker + offscreen + `chrome.downloads`, new outputs).
- PDF text drawn by pdf-lib uses the standard Helvetica font (WinAnsi). Characters it cannot encode are transliterated (arrows, Greek letters, bullets) or replaced with `?` in the *simplified PDF pages only*; MD/TXT/DOCX keep full Unicode.

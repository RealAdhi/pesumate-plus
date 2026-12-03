# MVP — V2 scope (phased)

Status 2026-12-03: Phase 0 merged (PR #1), Phase 1 in PR `v2-phase1`. Scope adjusted by
`DECISIONS.md`: whole unit only (no multi-unit/course), formats PDF/ZIP/MD/TXT/DOCX, no folder
export mode (outputs go to `Downloads/PESUmate/<name>/`), no persisted list cache yet (in-memory
per tab), content types beyond Slides opt-in until T-07.

Goal: the fastest, most reliable way for a PES student to turn a unit (or a whole course) into
**one clean study file**, fully client-side. Ship small, verify on the live site after each phase
(TEST-PLAN.md), never break the v1 flow.

Non-goals for V2.0: AI chat, attendance/GPA tools, Firefox build, server anything.

## Phase 0 — Foundation & fixes (1 week)
- Build: esbuild (or Vite) → `dist/` with runtime files only; version from `manifest.json`;
  `npm test` runs the existing Node self-tests + new ones.
- Fix the H/M bugs that don't need the new architecture: B01 (stale DOM after tab switch),
  B02 (cache key = subjectId:unitId), B03 (keep unknown/legacy files in the ZIP), B05/B06 (job
  error handling and button reset), B09/B10/B11/B12 (sniffing, extensions, names), B14/B15 (job
  isolation, abort), B16/B17 (dedupe by UUID, document order), B24 (report failed scans).
- Hygiene: remove `web_accessible_resources`, scope DNR with `initiatorDomains`, exclude
  `archives/` and `icon.png` from the package, refresh docs (B28).
- Exit: T-01..T-06, T-08 pass on the live site.

## Phase 1 — New architecture + core outputs (2-3 weeks) = **V2.0 MVP**
- ISOLATED content script with shadow-DOM panel (no jQuery), service worker, offscreen document
  + worker for heavy work, `chrome.downloads` for saving (no multi-download prompt), concurrency
  pool (3-4) with timeout/retry/cancel.
- Scope: current unit / selected units / whole course. Content types: Slides + Notes +
  References + QB once T-07 confirms the `id` parameter (fixes issue #4).
- Outputs:
  1. **Merged PDF with bookmarks** (Course → Unit → Class → File) and a generated TOC page.
  2. **ZIP of originals** in `Course/Unit N/NN - Class/` layout (fflate, STORE for PDFs/Office).
  3. **Folder export** via `chrome.downloads` subfolders.
  4. **Markdown + plain text** export (PDF via pdf.js text, PPTX/DOCX via XML parsing, speaker notes included).
- PPTX in the merged PDF: **fallback rendering** — text-only pages (title + bullets + images)
  laid out with pdf-lib, clearly labelled "converted (simplified)". Originals always also
  offered in the ZIP. This fully closes the "PPTX missing from merged file" gap at small size.
- Persisted file-list cache (`chrome.storage.local`, TTL, refresh button).
- Exit: T-01..T-12 pass; package < 2.5 MB; no network calls except pesuacademy.com hosts.

## Phase 2 — High-fidelity conversion (2-3 weeks, spike first) = V2.1
- Spike (2-3 days): does LibreOffice WASM (ZetaOffice/zetajs) boot inside an MV3 offscreen
  document from packaged files? Measure: package size, cold-start time, PPTX → PDF fidelity on 10
  real PESU decks, memory. Decide: bundle in main package vs. separate "PESUmate Converter"
  companion extension vs. drop.
- If go: PPTX/PPT/DOCX → PDF at full fidelity in the merged PDF; "Merged PPTX" output via
  PptxGenJS (one slide per page image) for students who want PPT.
- If no-go: canvas renderer (pptxviewjs or similar) → raster pages + invisible text layer.
- Encrypted PDFs (B08): decrypt via pdf.js render or qpdf-wasm; else include original + warning.

## Phase 3 — Study extras (later)
- Images per page/slide export; Anki CSV, then `.apkg`.
- "What's new since last export" diff; byte cache in OPFS with size cap.
- Optional preview thumbnails, drag-to-reorder, naming templates.
- Chrome Web Store release (needs answers to QUESTIONS.md Q1-Q3) and maybe Firefox.

## Success metrics
- Unit with 15 classes / ~40 files: list in < 3 s, merged PDF in < 30 s on a normal laptop.
- 0 files silently dropped (every file is either merged, converted, or in the ZIP with a reason).
- Works after PESU SPA navigation between courses without reload.

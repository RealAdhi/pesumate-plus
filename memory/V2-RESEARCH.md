# V2 RESEARCH — "PESUmate on steroids"

Research date: 2026-12-03. Items marked **(verify)** are from memory or a weak source and must be
checked (license, size, API) before we depend on them.

Hard constraints for every option below:
1. **Everything client-side.** No third-party servers ever see a student's files (this is also the
   upstream owner's policy that rejected PRs #2 and #3).
2. **No remotely hosted code** (MV3 / Chrome Web Store). Every JS/WASM byte ships in the package.
3. **License-compatible** with an MIT project we may publish: MIT / Apache-2.0 / BSD / MPL-2.0
   (file-level copyleft, fine if unmodified) OK; **AGPL/GPL-only is a blocker** unless we accept
   relicensing the whole extension.

## 1. Output formats

| Format | How (client-side) | Effort | Notes |
|---|---|---|---|
| **Merged PDF + bookmarks (outline) per unit / class / file** | pdf-lib: build `/Outlines` dictionary manually (pdf-lib has no high-level outline API; ~60 lines, known recipe) | S | Biggest win for least effort. Also add a generated cover/TOC page (pdf-lib `drawText`) with page numbers |
| **Merged PDF incl. PPTX** | See §2 (PPTX → PDF) | L | The core of upstream issue #1 |
| **Per-unit ZIP of originals** (organised `Course/Unit N/NN - Class/file.ext`) | JSZip or **fflate** (MIT, smaller/faster, streaming) with `STORE` level for PDF/PPTX | S | Also a "whole course" ZIP |
| **Folder download without ZIP** | `chrome.downloads.download({filename:'PESU/<Course>/<Unit>/<file>'})` (subfolders allowed inside Downloads) | S | What the Firefox competitor does (`PESU_Slides/`) |
| **Plain text** | PDF: pdf.js `getTextContent()`; PPTX: JSZip + parse `ppt/slides/slideN.xml` `<a:t>` runs, order by slide number from `ppt/presentation.xml` rels; DOCX: `word/document.xml` `<w:t>` | S-M | Also notes: `ppt/notesSlides/notesSlideN.xml` |
| **Markdown** ("markitdown-like") | Same extraction + structure: slide title (`<p:ph type="title"/>`) → `##`, bullets by `lvl` → nested lists, tables (`<a:tbl>`) → GFM tables, speaker notes → blockquote; PDF → pdf.js text items grouped into lines/paragraphs by y-position + font size heuristics (headings). Images optionally extracted to `assets/` | M | Great for LLM study / Obsidian / Notion. One `.md` per unit with `#` per class |
| **DOCX** | `docx` npm (dolanmiu, MIT) from the same intermediate document model as Markdown | M | Low priority; Markdown → DOCX covers it |
| **Images (PNG/JPEG per page/slide)** | PDF: pdf.js render to `OffscreenCanvas` → `convertToBlob`; PPTX: needs a renderer (§2) | M | Zip as `Unit/slide-001.png` |
| **Anki / flashcards** | Phase 1: CSV/TSV (Front/Back) importable by Anki & Quizlet — zero deps. Phase 2: `.apkg` = SQLite + media in ZIP → `sql.js` (MIT, ~1 MB wasm) or **genanki-js** (verify license) | M-L | Card generation without AI: slide title → front, bullets → back; "Question bank" files Q/A heuristics. AI generation is out of scope unless opt-in (S6 in AUDIT) |
| **Single searchable "unit pack"** | Merged PDF + outline + text layer already present for PDF inputs | — | For PPTX rendered as images, there is no text layer unless we add invisible text (pdf-lib `drawText` with opacity 0) — doable from extracted text |
| **EPUB / HTML** | Markdown → HTML; EPUB = ZIP of XHTML | M | Nice-to-have only |

Recommended intermediate model: `Course → Unit → Class → File → Pages/Slides{title, bullets[], notes, images[], pageImage?}`.
Every text format is a renderer over this model; extract once, emit many.

## 2. Client-side conversion libraries

### PDF
| Lib | License | Size | Use | Notes |
|---|---|---|---|---|
| **pdf-lib** 1.17.1 (current) | MIT | 525 KB min | merge, outlines, draw text/images | Unmaintained since 2021; no decryption; works |
| **@cantoo/pdf-lib** fork | MIT **(verify)** | ~same | drop-in, maintained, adds encryption support **(verify decryption)** | Candidate replacement |
| **pdf.js** (`pdfjs-dist`) | Apache-2.0 | ~1 MB + ~1 MB worker (legacy builds larger) | text extraction, render to canvas, decrypt with password | Already vendored on upstream `feat/pesumate-ai` branch. Needs `GlobalWorkerOptions.workerSrc` pointing to a packaged file |
| **mupdf.js** (`mupdf` npm, Artifex) | **AGPL-3.0** (commercial license otherwise) | ~10 MB wasm **(verify)** | everything (render, text, merge, decrypt, outlines, office? no) | **License blocker** for an MIT project we distribute → avoid unless whole fork goes AGPL |
| **qpdf-wasm** | Apache-2.0 **(verify build)** | ~1-2 MB | decrypt/repair/linearize | Optional, for B08 encrypted PDFs |

### PPTX → PDF / images (the hard part)
| Option | Fidelity | Size | License | Verdict |
|---|---|---|---|---|
| **LibreOffice WASM** (Allotropia "ZetaOffice" / `zetajs` wrapper) | Highest (real LibreOffice Impress → PDF, text selectable) | ~32 MB wasm + 15 MB data (2024 talk) | LibreOffice MPL-2.0; zetajs MIT; ZetaOffice build/CDN terms **(verify)**. Must be bundled (no CDN) | Best quality. Heavy: optional "conversion pack" in V2.1, run in offscreen doc + worker, lazy-init. Needs a spike to confirm it boots inside an extension (SharedArrayBuffer/COOP-COEP may be required — **verify**) |
| **pptx renderer → canvas → raster PDF** (e.g. `pptxviewjs` (canvas), `pptx-preview`, upstream's `pptx-to-html.browser.js` + html-to-image) | Medium (fonts, SmartArt, charts, equations often wrong); text not selectable unless overlaid | 200 KB-1 MB | varies **(verify each)** | Good enough fallback; fast; ships in core |
| **Text-only PDF pages** (title + bullets + images laid out with pdf-lib) | Low-medium, but searchable and tiny | ~0 | MIT | Cheap fallback; also useful "condensed notes" mode |
| `docProps/thumbnail.jpeg` | First slide only | 0 | — | Use only for cover previews |
| Server/API conversion (ConvertAPI, Google Drive/Apps Script, CloudConvert) | High | — | — | **Rejected**: privacy, quotas, owner policy |
| Nutrient (PSPDFKit) Web SDK | High | large | Commercial | Rejected (paid/closed) |

Legacy `.ppt` (OLE binary): only LibreOffice WASM handles it. Otherwise: include original in the ZIP.

### PDF → PPTX ("convert everything to PPT" direction)
- **PptxGenJS** (MIT): one slide per PDF page with the page rendered as a full-bleed image (pdf.js
  render). Not editable text, but satisfies "one PPT for the unit". Optionally overlay extracted text
  boxes (hidden or visible) for searchability.
- Merging multiple PPTX into one PPTX natively = rewriting slide parts, rels, layouts, masters,
  media with renumbering — doable with JSZip but fiddly (masters/themes conflict). Image-based
  merge via PptxGenJS is the pragmatic route.

## 3. Lighter / faster architecture (MV3)

| Idea | Detail |
|---|---|
| **Tiny ISOLATED content script** | Only UI + DOM scraping (no jQuery dependency; use our own small DOM code or a shadow-root UI so site CSS can't break it). ~10-20 KB. Removes MAIN-world risks (AUDIT S1). |
| **Service worker** | Orchestrates jobs, `chrome.downloads`, `chrome.storage`, keeps state across page reloads. Note: SW can be killed after ~30 s idle / 5 min per event; keep long work in the offscreen doc. |
| **Offscreen document** (`chrome.offscreen`, reasons `BLOBS`, `WORKERS`, `DOM_PARSER`) | Hosts pdf-lib/pdf.js/JSZip/LibreOffice-wasm, does fetch (extension origin + host permissions → no CORS problem → can drop the DNR rule, **verify** cookies are sent: requires `credentials:'include'`, and SameSite on PESU cookies **(verify)**; fallback: fetch in content script and transfer bytes) |
| **Web Workers** inside offscreen | Merge/convert off the main thread; transfer `ArrayBuffer`s (zero-copy) |
| **Concurrency pool** | 3-4 parallel fetches with jitter, per-request timeout (e.g. 60 s), 2 retries with backoff on 5xx/0; be polite to PESU servers |
| **Streaming output** | fflate streaming ZIP; for very large outputs use File System Access (`showSaveFilePicker`/`showDirectoryPicker`) from the page (needs user gesture) to write incrementally instead of holding everything in RAM |
| **Caching** | (a) Unit → file list in `chrome.storage.local` keyed by `subjectId:unitId` with TTL and a "refresh" button; (b) optional byte cache in OPFS/Cache Storage keyed by file UUID + size/ETag with a user-set cap (e.g. 500 MB) so re-exports in another format don't re-download |
| **Lazy loading** | Heavy libs only loaded when the user starts a job; nothing heavy on dashboard pages |
| **Build** | Vite or esbuild + `@crxjs/vite-plugin` (verify) or a plain esbuild script → `dist/` with only runtime files; tree-shake pdf.js; version from one place |

## 4. UX ideas
- **Scope selector**: this unit / pick units / whole course; content types (Slides, Notes, QB,
  References, Assignments) with counts.
- **Output selector**: Merged PDF (with bookmarks) / Merged PPTX / ZIP of originals / Folder /
  Markdown / Text / Images / Anki CSV. Remember last choice.
- **File checklist** with select-all, reorder (drag), file size + type badges, already-downloaded marker.
- **Job tray**: progress per file and overall (bytes), cancel, retry failed, "open in Downloads".
- **Naming template**: `{course} - {unit} - {nn} {title}`; Unicode-safe.
- **Preview** of a file/slide before including it (pdf.js thumbnail).
- **Dedupe** across units (same UUID uploaded twice).
- **Dark mode**, keyboard accessible, `aria-live` status; shadow-DOM UI so site CSS never leaks.
- **Toolbar popup** that works off-page too: recent exports, settings, cache size/clear.
- **"What's new since last visit"**: highlight files added since last export (needs cached list).
- **Exam mode**: one click "whole course, all slides, merged PDF with TOC".

## 5. Robustness ideas
- Detect session expiry (login HTML returned instead of a file → magic bytes are `<` / `<!DOCTYPE`)
  and say "please log in again" rather than "skipped".
- Selector/regex health check: if zero classes are found on a page that clearly is a course page,
  show a "PESU changed their site" message with a copyable debug report (no personal data).
- Golden HTML fixtures for the scraper (extend `scripts/test-scrape.mjs`), and unit tests for
  filename parsing, magic-byte sniffing, outline building.

## 6. Competitors

| Product | Platform | What it does | Better than PESUmate at | Weaker at / unknowns |
|---|---|---|---|---|
| **PESU-MAX** (CWS id `cmdaofpmedkoahlmcihcdaehgenfdnen`) | Chrome | "Download slides parallelly very fast", attendance, SGPA/CGPA calculators. v5.0.2 (2026-11-17), ~3,000 users, 5.0★ (24 ratings), 3.88 MiB, privacy policy on pesu-max.onrender.com | Speed (parallel), breadth (attendance/GPA), it is *published* with a user base and frequent releases | Closed source (as far as found); developer not identified as trader; an external server hosts its privacy policy — unclear if any data goes there; no evidence of PPTX conversion or merged TOC **(verify by installing in a throwaway profile)** |
| **PESU Academy Slide Downloader** (Yaashvin S V) | Firefox (AMO, seen via mirror) | Mass download + merge PDF/PPTX, saves into `PESU_Slides/` with proper naming, prevents duplicate downloads, batch button. v1.0 (2025-12-01), "experimental", All Rights Reserved, ~1 user | Organised folder output, duplicate prevention, Firefox support | Tiny user base, no license, unknown conversion |
| **PESU Attendance** and `Jimzical/PES-Attendence-Extension` | Chrome | Attendance from DOM | — | Different scope; shows DOM-only, no-login approach is the norm |

Take-aways: (1) parallel downloads are table stakes; (2) organised folders + dedupe are expected;
(3) **nobody (found) does client-side PPTX→PDF, merged PDF with bookmarks/TOC, or Markdown/flashcard
export** — that is our differentiation; (4) consider Firefox support (MV3 on Firefox supports
`world: MAIN`/DNR differently — keep code portable, use `browser.*` polyfill).

## 7. Sources
- Upstream repo, issues #1, #4, #5 and PRs #2, #3, #6: https://github.com/mohitpaddhariya/PESUmate
- PESU-MAX listing: https://chromewebstore.google.com/detail/cmdaofpmedkoahlmcihcdaehgenfdnen ;
  aggregator: https://extensionauditor.com/scan/pesu-max-cmdaofpmedkoahlmcihcdaehgenfdnen
- Firefox add-on (mirror): https://firefox.marketplace.browsertotal.com/en-US/firefox/addon/pesu-academy-slide-downloader
- PES attendance extension: https://github.com/Jimzical/PES-Attendence-Extension
- LibreOffice WASM / ZetaOffice: https://www.npmjs.com/package/zetajs ;
  https://sfscon.it/wp-content/uploads/2024/11/17307577791742024-11-08-Moritz-Duge-Allotropia-LibreOffice-JavaScript-WebWidget-SFSCON-2024.pdf ;
  https://www.theregister.com/2025/02/13/libreoffice_wasm_zetaoffice/
- PPTX canvas viewer: https://github.com/gptsci/pptxviewjs

## 8. Dependencies in use (V2)
| Package | Version | License | Where | Size in dist |
|---|---|---|---|---|
| pdf-lib | 1.17.1 | MIT | offscreen (merge, outline, contents, simplified pages) | ~430 KB min (with pako), part of offscreen.js 483 KB |
| fflate | 0.8.3 | MIT | engine (ZIP write, PPTX/DOCX read) | ~10-30 KB (tree-shaken) |
| pdfjs-dist | 6.5.438 | Apache-2.0 | offscreen only, lazy (text of PDFs for MD/TXT/DOCX and encrypted PDFs) | 463 KB + 1242 KB worker |
| esbuild | 0.28.2 | MIT | dev only (build) | - |
| linkedom | 0.18.15 | ISC | dev only (scraper tests) | - |
| JSZip | 3.10.1 | MIT/GPLv3 | **removed** in V2 (replaced by fflate) | - |

Own code instead of deps: OOXML reader (`src/engine/xml.js`, ~100 lines), PPTX/DOCX parsers, DOCX
writer (`src/engine/docx-write.js`), Markdown/TXT renderers. Not used: `docx` npm (size), mupdf.js
(AGPL), JSZip (replaced).

Bundle size: v1 loaded 623 KB of libraries + 20 KB script on every `/Academy/*` page and a naive
folder zip would ship 3.1 MB (icon.png, archives/). V2 `dist/` = 2.26 MB on disk (pdf.js 1.7 MB of
it), of which only `content.js` (~27 KB) + `tab.css` load on PESU pages; the rest loads in the
offscreen document when an export starts (pdf.js only if text of a PDF is needed).

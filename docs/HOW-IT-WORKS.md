# How it works

```
PESU course page ── content.js: launcher button + shadow-DOM panel, DOM scrape, class scans
   │ export job                                            ▲ progress
   ▼                                                       │
sw.js: validates file URLs, relays, chrome.downloads ──────┘
   ▼
offscreen.js: download (3 at a time) → identify → parse → PDF / ZIP / Folio / MD / TXT / DOCX
```

| Folder | Holds |
|---|---|
| `src/content/` | panel, pixel lettering and logo, scan, runner |
| `src/core/` | scraping, naming, type sniffing, networking (pure, unit-tested) |
| `src/engine/` | PPTX/DOCX/PDF reading, output writers, dark mode, `.folio` |
| `src/offscreen/`, `src/background/` | job runner, service worker |

If the site answers the extension's own requests with a login page, the content script fetches
in the page's origin and streams the bytes back.

## Dark slides

`darkpdf.js` rewrites the colour operators in each page (and in form objects, patterns and
gradients): lightness is flipped onto dark paper in OKLab, hue is kept. Pictures are recoloured only
if they are mostly white paper or flat dark artwork; photos are untouched. Encrypted PDFs stay as
they are. Separation and indexed colours are not remapped.

## Open in Folio

```
offscreen: build .folio -> park it in the extension's IndexedDB under a one-time token
sw.js opens https://youngcaptainkeos.github.io/Folio/#pesumate=<extension id>&transfer=<token>
Folio asks the extension: info -> read (512 KB at a time) -> done or failed
```

The receiver is part of Folio (`web/shell.js`), which imports the bundle without taking over the
reader's settings. The extension runs nothing on the Folio page; `externally_connectable` lets that
page, and only that page, ask for the token's bundle. If nothing is collected within a minute, the
`.folio` file is saved to Downloads.

`.folio` (version 1): 4-byte big-endian length, JSON manifest, then the PDFs back to back, each
identified by its SHA-256. `test/fixtures/sample.folio` is a reference file. Folio gets the light
originals, because its own dark mode would turn dark pages light again.

## What PESU Academy looks like

| Thing | Where |
|---|---|
| Unit tabs | `#courselistunit li a`, `onclick="handleclassUnit('<unitId>')"`, active tab has `li.active` |
| Classes | `onclick="handleclasscoursecontentunit('<classUuid>','<subjectId>','<unitId>','<classNo>',<type>,event)"` on the table row and its cells; the first cell is the class name |
| Course name | last text of `.cmc_breadcrum` (`CODE : Title`) |
| Class scan | `GET /Academy/s/studentProfilePESUAdmin?url=studentProfilePESUAdmin&controllerMode=6403&actionType=60&selectedData=<subjectId>&id=<type>&unitid=<classUuid>` with `X-CSRF-Token` from the page's meta tag. `unitid` is the class UUID, not the unit id |
| Slide link | `loadIframe('/Academy/a/referenceMeterials/downloadslidecoursedoc/<uuid>#...')` |
| Document link | `downloadcoursedoc('<uuid>')` → `/Academy/s/referenceMeterials/downloadcoursedoc/<uuid>` |
| File host | downloads redirect to `files.pesuacademy.com`; the real name is in `Content-Disposition` |

`referenceMeterials` is the site's own spelling.

Content types (`id`): 2 Slides, 3 Notes, 5 Assignments, 6 Question bank, 7 Q&A, 8 MCQs,
9 References, 19 FAQs. The panel offers all but MCQs and FAQs.

## Permissions

| Permission | Why |
|---|---|
| `offscreen` | hidden page that downloads and converts while an export runs |
| `downloads` | save into `Downloads/PESUmate/<name>/` without repeated prompts |
| `declarativeNetRequest` | adds CORS headers on `files.pesuacademy.com`, only for requests from `www.pesuacademy.com` |
| hosts | `www.pesuacademy.com` and `files.pesuacademy.com` |
| `externally_connectable` for `youngcaptainkeos.github.io/Folio/*` | lets Folio Web collect a unit you sent to it |

## Dependencies

pdf-lib (MIT), fflate (MIT), pdf.js (Apache-2.0, loaded only when PDF text is needed). Dev only:
esbuild, linkedom. The OOXML reader and DOCX writer are our own.

## PowerPoint

- The panel reads the first few KB of each file (`src/content/probe.js`) to know its type, then
  stops the request. Formats the selection cannot produce are greyed out.
- `src/offscreen/slides.js` (built as `slides.js`, loaded for the first deck only) draws each slide
  as HTML with `@aiden0z/pptx-renderer`, photographs it with `modern-screenshot`, and
  `buildSlidesPdf` puts one picture on each page. Outside links in a deck are not loaded.
- The offscreen page never paints, so animation frames and picture decoding are stubbed there;
  without that every slide waits for a timeout.
- Merged PPTX (`src/engine/pptx-merge.js`) copies each deck's slides, layouts and masters into the
  first deck.

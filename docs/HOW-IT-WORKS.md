# How it works

```
PESU course page ── content.js: launcher button + shadow-DOM panel, DOM scrape, class scans
   │ export job                                            ▲ progress
   ▼                                                       │
sw.js: validates file URLs, relays, chrome.downloads ──────┘
   ▼
offscreen.js: download (3 at a time) → identify → parse → PDF / ZIP / MD / TXT / DOCX
```

| Folder | Holds |
|---|---|
| `src/content/` | panel, pixel lettering and logo, scan, runner |
| `src/core/` | scraping, naming, type sniffing, networking (pure, unit-tested) |
| `src/engine/` | PPTX/DOCX/PDF reading, output writers |
| `src/offscreen/`, `src/background/` | job runner, service worker |

If the site answers the extension's own requests with a login page, the content script fetches
in the page's origin and streams the bytes back.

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
| hosts | `www.pesuacademy.com` and `files.pesuacademy.com` only |

## Dependencies

pdf-lib (MIT), fflate (MIT), pdf.js (Apache-2.0, loaded only when PDF text is needed). Dev only:
esbuild, linkedom. The OOXML reader and DOCX writer are our own.

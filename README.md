<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
    <img src="docs/assets/banner-light.svg" alt="PESUmate+: one unit, one click" width="880">
  </picture>
</p>

<p align="center">
  Take a whole <a href="https://www.pesuacademy.com/Academy/">PESU Academy</a> course unit in one go,<br>
  in dark mode, as files or straight into a study reader.<br>
  Unofficial, not affiliated with PES University.
</p>

## Install

**Windows** (PowerShell)

```powershell
irm https://raw.githubusercontent.com/RealAdhi/pesumate-plus/main/scripts/install.ps1 | iex
```

**macOS**

```sh
curl -fsSL https://raw.githubusercontent.com/RealAdhi/pesumate-plus/main/scripts/install.sh | bash
```

**Linux**

```sh
curl -fsSL https://raw.githubusercontent.com/RealAdhi/pesumate-plus/main/scripts/install.sh | bash
```

Then, once: open `chrome://extensions`, switch on **Developer mode**, press **Load unpacked** and
paste the folder path the command copied. Chrome does not let any script do this step for you.

No terminal? Download
[pesumate-plus.zip](https://github.com/RealAdhi/pesumate-plus/releases/latest/download/pesumate-plus.zip),
unzip it and load that folder the same way.

**To update**, run the same command again, then press the reload arrow on the extension's card in
`chrome://extensions` and refresh the course page. `git pull` or the command alone does not reload it.

## How you use it

| | |
|---|---|
| **1. Open a course** | on PESU Academy, pick a unit and press the **PESUmate** button, bottom right |
| **2. Pick your files** | Slides, Notes or both; everything is ticked, untick what you do not want |
| **3a. Export** | files land in `Downloads/PESUmate/<course - unit>/` |
| **3b. or Open in Folio** | the unit opens in a study reader, one deck per file, ready to annotate |

<p align="center">
  <img src="docs/assets/panel.png" alt="The PESUmate+ panel in light and dark themes" width="760">
</p>

## Dark slides

On by default. PDFs are rewritten in dark mode: your slides' own colours are changed, so text stays
sharp and selectable, and photos are left alone. It is not a screen filter, so it stays dark in any
PDF viewer. Switch it off to keep the originals.

<p align="center">
  <img src="docs/assets/dark-slides.png" alt="The same slide before and after" width="880">
</p>

## Open in Folio

[Folio](https://github.com/youngcaptainkeos/folio) is a study reader for slides, made by
Shashank Keshava Murthy: bookmarks, notes, ink and reading progress across a whole unit.

**Open in Folio** sends your selection to [Folio Web](https://youngcaptainkeos.github.io/Folio/) in a
new tab. Folio collects it straight from the extension inside your browser; nothing is uploaded.
Exporting the same unit again keeps your notes. If Folio does not pick it up, the `.folio` file is
saved instead and you press **Import backup** in Folio. Same for the Folio desktop app: tick
**Folio (.folio)**.

<p align="center">
  <img src="docs/assets/folio.png" alt="A unit opened in Folio" width="880">
</p>

## What you can export

Slides and Notes each get their own row of formats, so there is never a question which is which.
When you pick both, they are saved as separate files.

| Slides | |
|---|---|
| **Merged PDF** | one file with contents page and bookmarks |
| **Merged PPTX** | the original PowerPoint files joined into one, in order (when all are PowerPoint) |
| **ZIP** | one folder per class, PowerPoint slides as PDF or as the original files |
| **Folio** | a `.folio` study bundle |
| **Markdown, text, DOCX** | only when no PowerPoint file is selected |

| Notes | |
|---|---|
| **Merged PDF, DOCX, Markdown** | greyed out where the files are PowerPoint |

PDFs come through exactly as they are. PowerPoint slides are drawn in your browser, one picture per
slide, so graphs, tables and equations look like the slide. Text in those pages cannot be selected.
Old `.ppt` files cannot be converted; they are in the ZIP as they are. A file attached twice appears
once in the merged files.

PowerPoint takes about 0.2 seconds a slide. Dark mode applies to PDF output; Folio always gets the
plain slides.
## Private by design

Everything runs in your browser. No accounts, no analytics, no servers.

## Build it yourself

```sh
npm ci
npm run build
npm test
```

Load `dist/` unpacked. [How it works](docs/HOW-IT-WORKS.md) · [Roadmap](docs/ROADMAP.md) ·
[Changelog](docs/CHANGELOG.md)

## Credit

Made by [Adhithya](https://adhi.fyi). Built on [PESUmate](https://github.com/mohitpaddhariya/PESUmate)
by **Mohit Paddhariya**, under the [MIT License](LICENSE).
[Third-party notices](THIRD_PARTY_NOTICES.txt).

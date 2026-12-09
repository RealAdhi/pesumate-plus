<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
    <img src="docs/assets/banner-light.svg" alt="PESUmate+: one unit, one click" width="880">
  </picture>
</p>

<p align="center">
  Export a whole <a href="https://www.pesuacademy.com/Academy/">PESU Academy</a> course unit in one go.<br>
  Unofficial, not affiliated with PES University.
</p>

<p align="center">
  <img src="docs/assets/panel.png" alt="The PESUmate+ panel in light and dark themes" width="760">
</p>

## What you get

| | |
|---|---|
| **Merged PDF** | contents page and bookmarks; PowerPoint and Word become simplified pages |
| **ZIP** | original files, one folder per class |
| **Folio backup (.folio)** | one study collection with separate decks for Folio Web and desktop |
| **Open in Folio Web** | opens the selected decks in a new Folio Web tab |
| **Markdown, text, DOCX** | structured text for notes apps and LLMs |

Pick files, pick formats, press Export. Light and dark themes.

## Install

```sh
npm ci
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and choose
`dist/`. Open a course and press the **PESUmate** button at the bottom right.

## Private by design
PESUmate+ downloads course files from PESU Academy and builds exports in your browser.
**Open in Folio Web** sends the collection directly to the new Folio tab through Chrome
extension messaging. The extension does not upload the decks or pass along your PESU login.
If Folio Web cannot receive the collection, PESUmate+ downloads a `.folio` backup.
Existing PDFs are preserved. Supported Office files become simplified PDFs; use ZIP
to keep the original files, including formats Folio cannot open.

## More
[How it works](docs/HOW-IT-WORKS.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](docs/CHANGELOG.md)

## Credit
Made by [Adhithya](https://adhi.fyi). Built on [PESUmate](https://github.com/mohitpaddhariya/PESUmate)
by **Mohit Paddhariya**, under the [MIT License](LICENSE).
[Third-party notices](THIRD_PARTY_NOTICES.txt).

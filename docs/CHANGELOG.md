# Changelog

## 2.2.0
- PowerPoint slides become real slide pictures in the PDF, in Folio and in the ZIP: graphs, tables
  and equations look like the slide (the old simplified pages left them blank or broken)
- New: Merged PPTX, and PDF or PowerPoint inside the ZIP
- Slides and Notes have separate format rows and are saved as separate files
- Formats that cannot be made from the selected files are greyed out
- Removed Assignments, Question bank, Q&A, References and the Speaker notes option

## 2.1.2
- Open in Folio uses Folio's own PESUmate+ receiver (added by Shashank Keshava Murthy). Fixes the
  failed-transfer message and the blocked "leave page" warning; the extension no longer runs on the
  Folio site
- If Folio does not collect the files, the `.folio` file is saved instead

## 2.1.1
- Dark mode is many times faster: pictures encode instantly and each slide is converted once
- Only the merged PDF is ticked by default
- Equations in Word and PowerPoint files are kept (they were silently dropped)
- A file attached twice appears once in the merged PDF and in Folio
- Re-exporting converted files keeps Folio notes

## 2.1.0
- Dark slides, on by default: PDFs are rewritten in dark mode, photos untouched
- Open in Folio: one button opens the unit in the Folio study reader
- `.folio` export
- One-line install for Windows, macOS and Linux

## 2.0.0
- Pixel-style panel with light and dark themes, opened from a floating button; new compass logo
- Outputs: merged PDF with contents and bookmarks, ZIP by class, Markdown, text, DOCX
- Heavy work moved to an offscreen document; saving through `chrome.downloads`
- Fixed: stale file lists after switching units, class and course names, content type ids,
  duplicate and out-of-order files, file names and extensions, silently dropped files

## 1.x
Upstream [PESUmate](https://github.com/mohitpaddhariya/PESUmate) by Mohit Paddhariya: PDF merge
and Office-file ZIP.

# QUESTIONS for the owner

> Answered 2026-12-03 — see `DECISIONS.md` (P1-P7). Still open: Q3 default output (current
> default: merged PDF + ZIP), Q5 default content types (Slides only until T-07), Q10 test courses.

1. **Distribution:** Is pesumate-plus only for you (unpacked), for friends (shared zip), or a
   public Chrome Web Store release? This decides packaging, privacy policy, branding, and how
   much the bundle size matters.
2. **Upstream relationship:** Do you want to tell Mohit Paddhariya about the fork and/or
   contribute fixes back upstream (MIT allows a fork either way, but coordinating avoids two
   competing "PESUmate"s)? Should the published name stay "PESUmate" or change?
3. **Default output format:** When a unit mixes PDF and PPTX, what should one click produce by
   default: a merged PDF (with PPTX converted), a merged PPTX, or a ZIP of originals?
4. **PPTX fidelity vs. size:** Is a simplified PPTX → PDF (text + images, ~0 MB extra) acceptable
   for V2.0, with a high-fidelity LibreOffice-WASM converter (~40-50 MB) as an optional later add-on?
5. **Content types:** Besides Slides, which of Notes, Question Bank, References, Assignments, MCQs
   do you want in exports by default?
6. **Scope:** Is "whole course in one go" (all units) important for you, or is per-unit enough?
7. **Extra formats priority:** Rank: bookmarks/TOC in merged PDF, Markdown, plain text, images,
   Anki/flashcards, DOCX, organised folder export.
8. **AI features:** Upstream has an unmerged Gemini chat branch. Do you want any AI feature at
   all? (Default: no; if yes, strictly opt-in with your own key, kept out of the page context.)
9. **Non-download features:** Should we stay single-purpose (course material) or also add
   attendance/GPA tools like PESU-MAX?
10. **Testing access:** Which 2-3 courses (codes only) can we use as reference for live tests, and
    are you OK with the browser assistant running the read-only console probe in TEST-PLAN T-07?

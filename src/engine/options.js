// Output choices shown in the panel (kept separate so the content script stays small).
export const OUTPUTS = [
  { id: 'pdf', label: 'Merged PDF', default: true, hint: 'One PDF with contents page and bookmarks; PPTX/DOCX as simplified pages' },
  { id: 'zip', label: 'ZIP of files', default: false, hint: 'Every file, in class folders' },
  { id: 'folio', label: 'Folio (.folio)', default: false, hint: 'Study bundle for the Folio reader, on desktop or web' },
  { id: 'md', label: 'Markdown', default: false, hint: 'Structured text for notes apps and LLMs' },
  { id: 'txt', label: 'Text', default: false },
  { id: 'docx', label: 'Word (DOCX)', default: false },
];
export const FLAGS = [
  { id: 'notes', label: 'Speaker notes', default: true },
  { id: 'mdImages', label: 'Images with Markdown (ZIP)', default: false, hint: 'Off: one .md file with image placeholders' },
];
// Shown as its own switch in the panel, on by default.
export const DARK_FLAG = 'dark';

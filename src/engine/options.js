// Output choices shown in the panel (kept separate so the content script stays small).
export const OUTPUTS = [
  { id: 'pdf', label: 'Merged PDF', default: true, hint: 'One PDF with contents page and bookmarks; PPTX/DOCX as simplified pages' },
  { id: 'zip', label: 'ZIP of originals', default: true, hint: 'Every original file, in class folders' },
  { id: 'folio', label: 'Folio backup (.folio)', default: false, hint: 'One study collection with separate decks' },
  { id: 'folio-web', label: 'Open in Folio Web', default: false, hint: 'Open the unit as separate decks in a new tab' },
  { id: 'md', label: 'Markdown', default: false, hint: 'Structured text for notes apps and LLMs' },
  { id: 'txt', label: 'Text', default: false },
  { id: 'docx', label: 'Word (DOCX)', default: false },
];
export const FLAGS = [
  { id: 'notes', label: 'Speaker notes', default: true },
  { id: 'mdImages', label: 'Images with Markdown (ZIP)', default: false, hint: 'Off: one .md file with image placeholders' },
];

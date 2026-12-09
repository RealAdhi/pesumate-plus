// Output choices shown in the panel (kept separate so the content script stays small).
export const KINDS = [
  { typeId: '2', id: 'slides', label: 'Slides', outputs: ['pdf', 'pptx', 'zip', 'folio', 'md', 'txt', 'docx'] },
  { typeId: '3', id: 'notes', label: 'Notes', outputs: ['pdf', 'docx', 'md'] },
];
export const OUTPUTS = [
  { id: 'pdf', label: 'Merged PDF', hint: 'One PDF with contents page and bookmarks; PowerPoint slides as pictures' },
  { id: 'pptx', label: 'Merged PPTX', hint: 'The PowerPoint files joined into one, in order' },
  { id: 'zip', label: 'ZIP of files', hint: 'Every file, in class folders' },
  { id: 'folio', label: 'Folio (.folio)', hint: 'Study bundle for the Folio reader, on desktop or web' },
  { id: 'md', label: 'Markdown', hint: 'Structured text for notes apps and LLMs' },
  { id: 'txt', label: 'Text' },
  { id: 'docx', label: 'Word (DOCX)' },
];
export const FLAGS = [
  { id: 'mdImages', label: 'Images with Markdown (ZIP)', default: false, hint: 'Off: one .md file with image placeholders' },
];
// Shown as its own switch in the panel, on by default.
export const DARK_FLAG = 'dark';

const POWERPOINT = new Set(['pptx', 'ppt']);

/** Why an output cannot be made from these file formats, or '' if it can. */
export function blocked(output, formats) {
  if (['md', 'txt', 'docx'].includes(output) && formats.some((f) => POWERPOINT.has(f))) return 'PowerPoint';
  if (output === 'pptx' && !(formats.length && formats.every((f) => f === 'pptx'))) return 'needs PowerPoint';
  return '';
}

// Classify downloaded files and give each a proper name and ZIP path.
import { sniff, isEncryptedPdf } from '../core/sniff.js';
import { parseContentDisposition, sanitizeFilename, withExt, uniqueName, pad2 } from '../core/names.js';

// item: {title, className, classIndex, uuid}; res: {bytes, contentDisposition}
export function describeFile(item, res, usedNames) {
  const cdName = parseContentDisposition(res.contentDisposition);
  const type = sniff(res.bytes, cdName);
  let name = sanitizeFilename(cdName || item.title, 'file');
  name = withExt(name, type.ext);
  const folder = sanitizeFilename(pad2(item.classIndex + 1) + ' - ' + (item.className || 'Class'), 'Class', 80);
  const fileName = uniqueName(name, usedNames.get(folder) || usedNames.set(folder, new Set()).get(folder));
  return {
    ...item,
    title: (item.title && String(item.title).trim()) || name.replace(/\.[^.]+$/, ''),
    type,
    fileName,
    zipPath: folder + '/' + fileName,
    encrypted: type.kind === 'pdf' ? isEncryptedPdf(res.bytes) : false,
    bytes: res.bytes,
    size: res.bytes.byteLength,
  };
}

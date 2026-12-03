// Identify downloaded files by their bytes, not by name (B03, B09, B10).

function startsWith(u8, sig, off = 0) {
  if (u8.length < off + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (u8[off + i] !== sig[i]) return false;
  return true;
}

const enc = new TextEncoder();

export function indexOfBytes(u8, needle, from = 0, to = u8.length) {
  const n = typeof needle === 'string' ? enc.encode(needle) : needle;
  const end = Math.min(to, u8.length) - n.length;
  const first = n[0];
  outer: for (let i = from; i <= end; i++) {
    if (u8[i] !== first) continue;
    for (let j = 1; j < n.length; j++) if (u8[i + j] !== n[j]) continue outer;
    return i;
  }
  return -1;
}

// ZIP-based formats: look at the entry names stored in the archive.
function sniffZip(u8) {
  if (indexOfBytes(u8, 'ppt/presentation.xml') >= 0) return { kind: 'pptx', ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  if (indexOfBytes(u8, 'word/document.xml') >= 0) return { kind: 'docx', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  if (indexOfBytes(u8, 'xl/workbook.xml') >= 0) return { kind: 'xlsx', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  return { kind: 'zip', ext: 'zip', mime: 'application/zip' };
}

// Legacy OLE2 compound files (.ppt/.doc/.xls): look for the stream names (UTF-16LE).
function sniffOle(u8) {
  const u16 = (s) => {
    const out = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) out[i * 2] = s.charCodeAt(i);
    return out;
  };
  if (indexOfBytes(u8, u16('PowerPoint Document')) >= 0) return { kind: 'ole', ext: 'ppt', mime: 'application/vnd.ms-powerpoint' };
  if (indexOfBytes(u8, u16('WordDocument')) >= 0) return { kind: 'ole', ext: 'doc', mime: 'application/msword' };
  if (indexOfBytes(u8, u16('Workbook')) >= 0 || indexOfBytes(u8, u16('Book')) >= 0) return { kind: 'ole', ext: 'xls', mime: 'application/vnd.ms-excel' };
  return { kind: 'ole', ext: 'bin', mime: 'application/octet-stream' };
}

export function sniff(bytes, nameHint = '') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (startsWith(u8, [0x25, 0x50, 0x44, 0x46])) return { kind: 'pdf', ext: 'pdf', mime: 'application/pdf' };
  // %PDF may follow a few junk bytes; the spec allows it within the first 1 KB.
  const p = indexOfBytes(u8, '%PDF-', 0, 1024);
  if (p > 0) return { kind: 'pdf', ext: 'pdf', mime: 'application/pdf' };
  if (startsWith(u8, [0x50, 0x4b, 0x03, 0x04]) || startsWith(u8, [0x50, 0x4b, 0x05, 0x06])) return sniffZip(u8);
  if (startsWith(u8, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return sniffOle(u8);
  if (startsWith(u8, [0x89, 0x50, 0x4e, 0x47])) return { kind: 'image', ext: 'png', mime: 'image/png' };
  if (startsWith(u8, [0xff, 0xd8, 0xff])) return { kind: 'image', ext: 'jpg', mime: 'image/jpeg' };
  if (startsWith(u8, [0x47, 0x49, 0x46, 0x38])) return { kind: 'image', ext: 'gif', mime: 'image/gif' };
  if (startsWith(u8, [0x52, 0x49, 0x46, 0x46]) && indexOfBytes(u8, 'WEBP', 8, 12) === 8) return { kind: 'image', ext: 'webp', mime: 'image/webp' };
  if (indexOfBytes(u8, 'ftyp', 4, 8) === 4) return { kind: 'video', ext: 'mp4', mime: 'video/mp4' };
  // Text-ish: an HTML page here almost always means the session expired (login page).
  const head = new TextDecoder('utf-8', { fatal: false }).decode(u8.subarray(0, 512)).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || /<(head|body|title|form)[\s>]/.test(head)) {
    return { kind: 'html', ext: 'html', mime: 'text/html' };
  }
  const hint = (String(nameHint).match(/\.([A-Za-z0-9]{1,5})$/) || [])[1];
  if (hint) return { kind: 'other', ext: hint.toLowerCase(), mime: 'application/octet-stream' };
  return { kind: 'other', ext: 'bin', mime: 'application/octet-stream' };
}

// pdf-lib cannot decrypt; detect /Encrypt in the trailer or an xref stream (B08).
export function isEncryptedPdf(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const i = indexOfBytes(u8, '/Encrypt');
  if (i < 0) return false;
  const next = u8[i + 8];
  // "/EncryptMetadata" is a different key
  return !(next >= 0x41 && next <= 0x7a);
}

// The login page / an error page instead of a file.
export function looksLikeLoginPage(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const txt = new TextDecoder().decode(u8.subarray(0, 20000)).toLowerCase();
  return /type=["']?password|j_username|name=["']?username|login|sign in/.test(txt);
}

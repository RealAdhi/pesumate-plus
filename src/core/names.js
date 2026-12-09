// File-name handling: Content-Disposition parsing (RFC 6266 / 5987),
// Unicode-safe sanitising, extensions and de-duplication.

function decodeExt(v) {
  // RFC 5987: charset'lang'pct-encoded
  const m = v.match(/^([\w!#$%&+^`{}~-]*)'[^']*'(.*)$/);
  const enc = m ? m[2] : v;
  try {
    return decodeURIComponent(enc);
  } catch {
    return enc;
  }
}

export function parseContentDisposition(cd) {
  if (!cd) return '';
  const s = String(cd);
  // filename*= wins (B11: apostrophes and non-ASCII survive)
  let m = s.match(/filename\*\s*=\s*("?)([^";]+)\1/i);
  if (m) {
    const v = decodeExt(m[2].trim());
    if (v) return v;
  }
  m = s.match(/filename\s*=\s*"((?:\\.|[^"\\])*)"/i);
  if (m) {
    const v = m[1].replace(/\\(.)/g, '$1');
    try {
      // Some servers percent-encode inside the quoted value.
      return /%[0-9a-f]{2}/i.test(v) ? decodeURIComponent(v) : v;
    } catch {
      return v;
    }
  }
  m = s.match(/filename\s*=\s*([^;]+)/i);
  if (m) {
    const v = m[1].trim();
    try {
      return /%[0-9a-f]{2}/i.test(v) ? decodeURIComponent(v) : v;
    } catch {
      return v;
    }
  }
  return '';
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

// Keep letters of any script; strip only characters illegal on Windows/macOS/Linux (B12).
export function sanitizeFilename(name, fallback = 'file', max = 120) {
  let s = String(name || '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!s || RESERVED.test(s)) s = s ? '_' + s : fallback;
  if (s.length > max) {
    const dot = s.lastIndexOf('.');
    const ext = dot > 0 && s.length - dot <= 8 ? s.slice(dot) : '';
    s = s.slice(0, max - ext.length).trim() + ext;
  }
  return s;
}

export function extOf(name) {
  const m = String(name || '').match(/\.([A-Za-z0-9]{1,6})$/);
  return m ? m[1].toLowerCase() : '';
}

// Make sure `name` ends with `.ext` (B09/B10). A wrong office extension is replaced.
export function withExt(name, ext) {
  if (!ext) return name;
  const cur = extOf(name);
  if (cur === ext) return name;
  const officeish = ['ppt', 'pptx', 'doc', 'docx', 'xls', 'xlsx', 'pdf', 'zip', 'bin'];
  if (cur && officeish.includes(cur)) return name.slice(0, -cur.length) + ext;
  return name + '.' + ext;
}

// Returns a name not in `used` (case-insensitive) by adding " (n)" before the extension.
export function uniqueName(name, used) {
  let out = name;
  let i = 1;
  const dot = name.lastIndexOf('.');
  while (used.has(out.toLowerCase())) {
    out = dot > 0 ? name.slice(0, dot) + ' (' + i + ')' + name.slice(dot) : name + ' (' + i + ')';
    i++;
  }
  used.add(out.toLowerCase());
  return out;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

// "<Course> - <Unit>" used for output names (B12: course included, Unicode kept).
export function outputBase(courseName, unitName) {
  // "UE24CS341A : Software Engineering" + "Unit 1: Long title" -> "Software Engineering - Unit 1"
  const course = String(courseName || '').replace(/^\s*[A-Z0-9]{6,}\s*:\s*/, '');
  const unit = String(unitName || '').replace(/^\s*(unit\s*\d+)\s*:.*$/i, '$1');
  const parts = [course, unit].map((x) => x.trim()).filter(Boolean);
  return sanitizeFilename(parts.join(' - ') || 'PESUmate export', 'PESUmate export', 100);
}

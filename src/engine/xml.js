// Minimal, dependency-free XML reader for OOXML parts (well-formed, UTF-8).
// Produces {name, attrs, children, text}; runs the same in Node and Chrome.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return ENT[e] !== undefined ? ENT[e] : m;
  });
}

const TOKEN = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|([^<]+)/g;
const ATTR = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

export function parseXml(str) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  TOKEN.lastIndex = 0;
  let m;
  while ((m = TOKEN.exec(str))) {
    const top = stack[stack.length - 1];
    if (m[2]) {
      if (m[1]) {
        // closing tag: pop to the matching element
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].name === m[2]) { stack.length = i; break; }
        }
        continue;
      }
      const attrs = {};
      if (m[3]) {
        ATTR.lastIndex = 0;
        let a;
        while ((a = ATTR.exec(m[3]))) attrs[a[1]] = decodeEntities(a[3] !== undefined ? a[3] : a[4]);
      }
      const el = { name: m[2], attrs, children: [], text: '' };
      top.children.push(el);
      if (!m[4]) stack.push(el);
    } else if (m[5] !== undefined) {
      top.children.push({ name: '#text', text: m[5], attrs: {}, children: [] });
    } else if (m[6] !== undefined) {
      if (stack.length > 1) top.children.push({ name: '#text', text: decodeEntities(m[6]), attrs: {}, children: [] });
    }
  }
  return root;
}

// Local name without prefix.
export const local = (n) => (n.includes(':') ? n.slice(n.indexOf(':') + 1) : n);

export function kids(el, name) {
  return el ? el.children.filter((c) => c.name === name) : [];
}
export function kid(el, name) {
  return el ? el.children.find((c) => c.name === name) || null : null;
}
// Depth-first search for descendants named `name`.
export function find(el, name, out = []) {
  if (!el) return out;
  for (const c of el.children) {
    if (c.name === name) out.push(c);
    find(c, name, out);
  }
  return out;
}
export function first(el, name) {
  if (!el) return null;
  for (const c of el.children) {
    if (c.name === name) return c;
    const r = first(c, name);
    if (r) return r;
  }
  return null;
}
export function textOf(el) {
  if (!el) return '';
  if (el.name === '#text') return el.text;
  return el.children.map(textOf).join('');
}

// Resolve a relationship target relative to the part that owns the .rels file.
export function resolvePath(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

// rels for part "ppt/slides/slide1.xml" live in "ppt/slides/_rels/slide1.xml.rels"
export function relsPathFor(part) {
  const i = part.lastIndexOf('/');
  return part.slice(0, i + 1) + '_rels/' + part.slice(i + 1) + '.rels';
}

export function readRels(files, part, decode) {
  const raw = files[relsPathFor(part)];
  const map = {};
  if (!raw) return map;
  const doc = parseXml(decode(raw));
  for (const r of find(doc, 'Relationship')) {
    map[r.attrs.Id] = {
      type: (r.attrs.Type || '').split('/').pop(),
      target: r.attrs.TargetMode === 'External' ? null : resolvePath(part, r.attrs.Target || ''),
      external: r.attrs.TargetMode === 'External' ? r.attrs.Target : null,
    };
  }
  return map;
}

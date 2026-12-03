// PDF -> structured text with pdf.js: lines grouped by position, a page title
// guessed from font size, bullets and paragraphs. `pdfjs` is injected (the
// extension loads it lazily from the package; tests use the Node build).

const BULLET_RE = /^([•▪▫●○■□➢►‣⁃∙·*-]|o(?=\s))\s*/;

function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

export function linesFromItems(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.transform) continue;
    const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
    const x = it.transform[4];
    const y = it.transform[5];
    let row = rows.find((r) => Math.abs(r.y - y) < Math.max(2, size * 0.45));
    if (!row) { row = { y, size, parts: [] }; rows.push(row); }
    row.parts.push({ x, w: it.width || 0, str: it.str, size });
    row.size = Math.max(row.size, size);
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => {
    r.parts.sort((a, b) => a.x - b.x);
    let text = '';
    let end = null;
    for (const p of r.parts) {
      if (end !== null && p.x - end > p.size * 0.15 && !text.endsWith(' ') && !p.str.startsWith(' ')) text += ' ';
      text += p.str;
      end = p.x + p.w;
    }
    return { y: r.y, size: r.size, text: text.replace(/\s+/g, ' ').trim() };
  }).filter((l) => l.text);
}

export function blocksFromLines(lines) {
  const sizes = lines.map((l) => l.size);
  const med = median(sizes) || 10;
  let i = 0;
  const titleParts = [];
  while (i < lines.length && i < 3 && lines[i].size >= med * 1.25 && lines[i].text.length <= 140) {
    titleParts.push(lines[i].text);
    i++;
  }
  const blocks = [];
  let cur = null;
  let prev = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    const m = l.text.match(BULLET_RE);
    const isBullet = !!m && l.text.length > m[0].length;
    const text = isBullet ? l.text.slice(m[0].length) : l.text;
    const heading = l.size >= med * 1.3 && text.length <= 120;
    const gap = prev ? prev.y - l.y : 0;
    const continues = cur && !isBullet && !heading && cur.t === 'p' && Math.abs(prev.size - l.size) < 1 && gap < l.size * 1.7 && !/[.:!?]$/.test(cur.text);
    if (heading) {
      blocks.push(cur = { t: 'h', text, level: 1 });
    } else if (continues) {
      cur.text += ' ' + text;
    } else {
      blocks.push(cur = { t: 'p', text, level: 0, bullet: isBullet });
    }
    prev = l;
  }
  return { title: titleParts.join(' '), blocks };
}

export async function extractPdf(bytes, pdfjs) {
  const task = pdfjs.getDocument({
    data: bytes.slice(), // pdf.js detaches the buffer it is given
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  const doc = await task.promise;
  const units = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      const { title, blocks } = blocksFromLines(linesFromItems(tc.items));
      units.push({ kind: 'page', n, title, blocks, notes: '' });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return { kind: 'pages', units };
}

// Hand-drawn 5x7 pixel lettering and icons as inline SVG: no font files, no
// downloads, and it takes the surrounding text colour.

// Each glyph is 7 rows of 5 bits, written as base-32 digits (0-9a-v).
const GLYPHS = {
  A: 'ehhvhhh', B: 'uhhuhhu', C: 'ehggghe', D: 'uhhhhhu', E: 'vgguggv', F: 'vgguggg', G: 'ehgnhhf',
  H: 'hhhvhhh', I: 'e44444e', J: '7222 2ic'.replace(' ', ''), K: 'hikokih', L: 'ggggggv', M: 'hrllhhh',
  N: 'hhpljhh', O: 'ehhhhhe', P: 'uhhuggg', Q: 'ehhhlid', R: 'uhhukih', S: 'fgge11u', T: 'v444444',
  U: 'hhhhhhe', V: 'hhhhha4', W: 'hhhllla', X: 'hha4ahh', Y: 'hha4444', Z: 'v1248gv',
  0: 'ehjlphe', 1: '4c4444e', 2: 'eh1248v', 3: 'v2421he', 4: '26aiv22', 5: 'vgu11he', 6: '68guhhe',
  7: 'v124888', 8: 'ehhehhe', 9: 'ehhf12c',
  '+': '044v440', '-': '000v000', '.': '00000cc', '!': '4444404', '?': 'eh12404', ':': '0cc0cc0', '/': '0124 8g0'.replace(' ', ''),
};

const ICONS = {
  sun: ['0001000', '0100010', '0011100', '1011101', '0011100', '0100010', '0001000'],
  moon: ['0011100', '0111000', '1110000', '1110000', '1110001', '0111110', '0011100'],
  refresh: ['0011110', '0100011', '1000111', '1000000', '1000001', '0100010', '0011100'],
  close: ['1100011', '1110111', '0111110', '0011100', '0111110', '1110111', '1100011'],
  down: ['0011100', '0011100', '0011100', '1111111', '0111110', '0011100', '0001000'],
};

const NS = 'http://www.w3.org/2000/svg';

function svg(width, height, d, scale, cls) {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', `0 0 ${width} ${height}`);
  el.setAttribute('width', String(width * scale));
  el.setAttribute('height', String(height * scale));
  el.setAttribute('shape-rendering', 'crispEdges');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('focusable', 'false');
  el.setAttribute('class', cls);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  p.setAttribute('fill', 'currentColor');
  el.append(p);
  return el;
}

const dot = (x, y) => `M${x} ${y}h1v1h-1z`;

// Pixel lettering. Screen readers get the plain text from a hidden span.
export function pixel(text, scale = 2) {
  let d = '';
  let x = 0;
  for (const ch of String(text).toUpperCase()) {
    const g = GLYPHS[ch];
    if (g) {
      for (let row = 0; row < 7; row++) {
        const bits = parseInt(g[row], 32);
        for (let col = 0; col < 5; col++) if (bits & (16 >> col)) d += dot(x + col, row);
      }
    }
    x += g ? 6 : 4;
  }
  const wrap = document.createElement('span');
  wrap.className = 'px';
  const sr = document.createElement('span');
  sr.className = 'sr';
  sr.textContent = text;
  wrap.append(svg(Math.max(1, x - 1), 7, d, scale, 'px-svg'), sr);
  return wrap;
}

export function icon(name, scale = 2) {
  const rows = ICONS[name];
  let d = '';
  rows.forEach((r, y) => [...r].forEach((b, x) => { if (b === '1') d += dot(x, y); }));
  return svg(7, 7, d, scale, 'icon icon-' + name);
}

// Pixel compass in PES orange and navy (our own drawing, not the university's emblem).
const COMPASS = [
  '.....nnnnn.....',
  '...nnnnwnnnn...',
  '..nnnoowoonnn..',
  '.nnoooowoooonn.',
  '.nnooowwwooonn.',
  'nnooowwwwwooonn',
  'nnoowwwnwwwoonn',
  'nwwwwwnnnwwwwwn',
  'nnoowwwnwwwoonn',
  'nnooowwwwwooonn',
  '.nnooowwwooonn.',
  '.nnoooowoooonn.',
  '..nnnoowoonnn..',
  '...nnnnwnnnn...',
  '.....nnnnn.....',
];
const COMPASS_COLOURS = { n: '#253067', o: '#f08228', w: '#fff' };

export function logo(scale = 2) {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 15 15');
  el.setAttribute('width', String(15 * scale));
  el.setAttribute('height', String(15 * scale));
  el.setAttribute('shape-rendering', 'crispEdges');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('class', 'logo');
  for (const [key, fill] of Object.entries(COMPASS_COLOURS)) {
    let d = '';
    COMPASS.forEach((r, y) => [...r].forEach((c, x) => { if (c === key) d += dot(x, y); }));
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', fill);
    el.append(p);
  }
  return el;
}

// Real dark mode for PDFs (not a screen filter). The colours in the page's own
// drawing commands are rewritten: lightness is flipped onto a dark paper, hue is
// kept. Text stays selectable and vector. Photos are left alone; pictures that
// are mostly white paper (diagrams, screenshots, scans) are recoloured too.
import {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFRef, PDFRawStream, PDFContentStream,
  decodePDFRawStream,
} from 'pdf-lib';

// ── Colour mapping (OKLab) ──
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function oklab(r, g, b) {
  const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function srgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    clamp(toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    clamp(toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    clamp(toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}

const PAPER = [0x17, 0x17, 0x19].map((v) => v / 255);
const INK = [0xe6, 0xe4, 0xde].map((v) => v / 255);
const PAPER_LAB = oklab(...PAPER);
const INK_LAB = oklab(...INK);

/** sRGB 0..1 as on white paper -> sRGB 0..1 on dark paper. */
export function darkColour(r, g, b) {
  const [L, a, bb] = oklab(clamp(r), clamp(g), clamp(b));
  const t = clamp(1 - L); // 0 = white, 1 = black
  let outL = PAPER_LAB[0] + t * (INK_LAB[0] - PAPER_LAB[0]);
  // Strong mid-tone colours (headings, highlights) would turn muddy: lift them.
  const vivid = Math.min(1, Math.hypot(a, bb) / 0.2);
  if (L < 0.75 && L > outL) outL += (L - outL) * 0.6 * vivid;
  const tintA = PAPER_LAB[1] + t * (INK_LAB[1] - PAPER_LAB[1]);
  const tintB = PAPER_LAB[2] + t * (INK_LAB[2] - PAPER_LAB[2]);
  return srgb(outL, a + tintA, bb + tintB);
}

const toRgb = {
  gray: ([g]) => [g, g, g],
  rgb: (c) => c,
  cmyk: ([c, m, y, k]) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)],
};
const fromRgb = {
  gray: ([r, g, b]) => [0.299 * r + 0.587 * g + 0.114 * b],
  rgb: (c) => c,
  cmyk: ([r, g, b]) => {
    const k = 1 - Math.max(r, g, b);
    const d = 1 - k || 1;
    return [(1 - r - k) / d, (1 - g - k) / d, (1 - b - k) / d, k];
  },
};
const COMPONENTS = { gray: 1, rgb: 3, cmyk: 4 };
const num = (v) => String(Math.round(v * 10000) / 10000);
const mapIn = (space, values) => fromRgb[space](darkColour(...toRgb[space](values)));
const rgbText = (values) => darkColour(...values).map(num).join(' ');

// ── Content stream rewriting ──
const WHITE = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));
const latin1 = (bytes, a, b) => {
  let s = '';
  for (let i = a; i < b; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(b, i + 0x8000)));
  return s;
};

// Returns the end index of the token starting at i.
function tokenEnd(s, i) {
  const c = s[i];
  if (c === '(') {
    let depth = 1;
    let j = i + 1;
    for (; j < s.length && depth; j++) {
      if (s[j] === '\\') j++;
      else if (s[j] === '(') depth++;
      else if (s[j] === ')') depth--;
    }
    return j;
  }
  if ((c === '<' && s[i + 1] === '<') || (c === '>' && s[i + 1] === '>')) return i + 2;
  if (c === '<') { const j = s.indexOf('>', i); return j < 0 ? s.length : j + 1; }
  if (c === '[' || c === ']' || c === '{' || c === '}' || c === ')' || c === '>') return i + 1;
  let j = c === '/' ? i + 1 : i;
  while (j < s.length) {
    const code = s.charCodeAt(j);
    if (WHITE.has(code) || DELIM.has(code)) break;
    j++;
  }
  return Math.max(j, i + 1);
}

/**
 * Rewrite colour operators. spaces: name -> 'gray'|'rgb'|'cmyk'|'pattern'|'other'
 * for this stream's /ColorSpace resources. Everything else is copied verbatim.
 */
export function rewriteContent(bytes, spaces = {}) {
  const s = latin1(bytes, 0, bytes.length);
  const builtIn = { '/DeviceGray': 'gray', '/DeviceRGB': 'rgb', '/DeviceCMYK': 'cmyk', '/Pattern': 'pattern' };
  const spaceOf = (name) => builtIn[name] || spaces[name.slice(1)] || 'other';
  let out = '';
  let copied = 0;
  let operands = [];
  let start = -1;
  let depth = 0;
  let fill = 'gray';
  let stroke = 'gray';
  const stack = [];
  let i = 0;
  const replace = (end, text) => {
    out += s.slice(copied, start) + text;
    copied = end;
  };
  while (i < s.length) {
    const code = s.charCodeAt(i);
    if (WHITE.has(code)) { i++; continue; }
    if (code === 37) { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; continue; } // % comment
    const end = tokenEnd(s, i);
    const tok = s.slice(i, end);
    if (tok === '[' || tok === '<<' || tok === '{') { if (start < 0) start = i; depth++; i = end; continue; }
    if (tok === ']' || tok === '>>' || tok === '}') { depth--; operands.push(tok); i = end; continue; }
    const isOperand = depth > 0 || /^[+\-.\d(<\/]/.test(tok) || tok === 'true' || tok === 'false' || tok === 'null';
    if (isOperand) {
      if (start < 0) start = i;
      operands.push(tok);
      i = end;
      continue;
    }
    // An operator.
    if (start < 0) start = i;
    const values = operands.map((v) => parseFloat(v) || 0);
    if (tok === 'q') stack.push([fill, stroke]);
    else if (tok === 'Q') { if (stack.length) [fill, stroke] = stack.pop(); }
    else if (tok === 'g' || tok === 'G') {
      if (values.length >= 1) replace(end, rgbText(toRgb.gray(values.slice(-1))) + (tok === 'g' ? ' rg' : ' RG'));
      if (tok === 'g') fill = 'rgb'; else stroke = 'rgb';
    } else if (tok === 'rg' || tok === 'RG') {
      if (values.length >= 3) replace(end, rgbText(values.slice(-3)) + ' ' + tok);
      if (tok === 'rg') fill = 'rgb'; else stroke = 'rgb';
    } else if (tok === 'k' || tok === 'K') {
      if (values.length >= 4) replace(end, mapIn('cmyk', values.slice(-4)).map(num).join(' ') + ' ' + tok);
      if (tok === 'k') fill = 'cmyk'; else stroke = 'cmyk';
    } else if (tok === 'cs' || tok === 'CS') {
      const space = spaceOf(operands[operands.length - 1] || '');
      if (tok === 'cs') fill = space; else stroke = space;
      // Selecting a space resets the colour to black: set our ink straight away.
      if (COMPONENTS[space]) {
        const ink = mapIn(space, fromRgb[space]([0, 0, 0])).map(num).join(' ');
        replace(end, operands[operands.length - 1] + ' ' + tok + ' ' + ink + (tok === 'cs' ? ' scn' : ' SCN'));
      }
    } else if (tok === 'sc' || tok === 'scn' || tok === 'SC' || tok === 'SCN') {
      const space = tok[0] === 's' ? fill : stroke;
      const n = COMPONENTS[space];
      if (n && values.length >= n) replace(end, mapIn(space, values.slice(-n)).map(num).join(' ') + ' ' + tok);
      else if (space === 'pattern' && operands.length > 1) {
        // Uncoloured pattern: the numbers before the name are its colour.
        const base = { 1: 'gray', 3: 'rgb', 4: 'cmyk' }[operands.length - 1];
        if (base) replace(end, mapIn(base, values.slice(0, -1)).map(num).join(' ') + ' ' + operands[operands.length - 1] + ' ' + tok);
      }
    } else if (tok === 'ID') {
      // Inline image data: skip to the closing EI untouched.
      const m = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
      m.lastIndex = end;
      const hit = m.exec(s);
      i = hit ? hit.index + 3 : s.length;
      operands = [];
      start = -1;
      continue;
    }
    operands = [];
    start = -1;
    i = end;
  }
  out += s.slice(copied);
  const result = new Uint8Array(out.length);
  for (let k = 0; k < out.length; k++) result[k] = out.charCodeAt(k) & 255;
  return result;
}

// ── Pictures ──
// One entry per 5-bit-per-channel colour, filled as colours turn up: r | g<<8 | b<<16.
const lut = new Int32Array(32768).fill(-1);
function darkByte(r, g, b) {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  let v = lut[key];
  if (v < 0) {
    // Bucket ends map exactly to 0 and 255, so white paper stays clean.
    const level = (x) => (x >> 3) / 31;
    const c = darkColour(level(r), level(g), level(b)).map((n) => Math.round(n * 255));
    v = lut[key] = c[0] | (c[1] << 8) | (c[2] << 16);
  }
  return v;
}

/**
 * rgba: pixels; mask: optional alpha bytes of the same size. True for pictures
 * that read as "ink on white" or, with a mask, as flat dark artwork on nothing
 * (logos, line art).
 */
export function looksLikePaper(rgba, mask) {
  const total = rgba.length / 4;
  const step = Math.max(1, Math.floor(total / 20000)) | 1;
  let seen = 0, white = 0, dark = 0;
  const shades = new Map();
  for (let p = 0; p < total; p += step) {
    if (mask && mask[p] < 128) continue;
    const r = rgba[p * 4], g = rgba[p * 4 + 1], b = rgba[p * 4 + 2];
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    seen++;
    if (lo >= 232 && hi - lo <= 20) white++;
    if (0.299 * r + 0.587 * g + 0.114 * b < 100) dark++;
    const shade = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    shades.set(shade, (shades.get(shade) || 0) + 1);
  }
  if (!seen) return false;
  if (white / seen >= 0.5) return true;
  if (!mask || dark / seen < 0.4) return false;
  // Few flat colours: drawn, not photographed.
  const main = [...shades.values()].sort((a, b) => b - a).slice(0, 8).reduce((n, v) => n + v, 0);
  return main / seen >= 0.8;
}

export function darkenPixels(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    const v = darkByte(rgba[i], rgba[i + 1], rgba[i + 2]);
    rgba[i] = v[0];
    rgba[i + 1] = v[1];
    rgba[i + 2] = v[2];
  }
  return rgba;
}

// ── PDF objects ──
const N = (s) => PDFName.of(s);

function streamBytes(stream) {
  if (stream instanceof PDFContentStream) return stream.getUnencodedContents();
  return decodePDFRawStream(stream).decode();
}

function spaceKind(ctx, obj) {
  const v = ctx.lookup(obj);
  if (v instanceof PDFName) {
    return { '/DeviceGray': 'gray', '/DeviceRGB': 'rgb', '/DeviceCMYK': 'cmyk', '/Pattern': 'pattern' }[v.toString()] || 'other';
  }
  if (!(v instanceof PDFArray)) return 'other';
  const head = String(v.get(0));
  if (head === '/ICCBased') {
    const icc = ctx.lookup(v.get(1));
    const n = icc && icc.dict.lookup(N('N'));
    return { 1: 'gray', 3: 'rgb', 4: 'cmyk' }[n && n.asNumber()] || 'other';
  }
  if (head === '/CalGray') return 'gray';
  if (head === '/CalRGB') return 'rgb';
  if (head === '/Pattern') return 'pattern';
  return 'other';
}

const entries = (dict) => (dict instanceof PDFDict ? dict.entries() : []);

function spacesOf(ctx, resources) {
  const out = {};
  const dict = resources && resources.lookup(N('ColorSpace'));
  for (const [name, value] of entries(dict)) out[name.toString().slice(1)] = spaceKind(ctx, value);
  return out;
}

function recolourFunction(ctx, ref, space, done) {
  const fn = ctx.lookup(ref);
  const dict = fn instanceof PDFDict ? fn : fn && fn.dict;
  if (!dict || done.has(dict)) return;
  done.add(dict);
  const type = dict.lookup(N('FunctionType'));
  if (!type) return;
  if (type.asNumber() === 3) {
    const subs = dict.lookup(N('Functions'));
    for (let i = 0; subs && i < subs.size(); i++) recolourFunction(ctx, subs.get(i), space, done);
  } else if (type.asNumber() === 2) {
    for (const [key, fallback] of [['C0', 0], ['C1', 1]]) {
      const arr = dict.lookup(N(key));
      const values = arr ? arr.asArray().map((x) => ctx.lookup(x).asNumber()) : new Array(COMPONENTS[space]).fill(fallback);
      if (values.length !== COMPONENTS[space]) continue;
      dict.set(N(key), ctx.obj(mapIn(space, values)));
    }
  }
}

function recolourShading(ctx, ref, done) {
  const sh = ctx.lookup(ref);
  const dict = sh instanceof PDFDict ? sh : sh && sh.dict;
  if (!dict || done.has(dict)) return;
  done.add(dict);
  const space = spaceKind(ctx, dict.get(N('ColorSpace')));
  if (!COMPONENTS[space]) return;
  const fn = dict.get(N('Function'));
  const resolved = fn && ctx.lookup(fn);
  if (resolved instanceof PDFArray) return; // one function per channel: left as is
  if (fn) recolourFunction(ctx, fn, space, done);
}

function newStream(ctx, old, bytes) {
  const next = ctx.flateStream(bytes);
  for (const [k, v] of old.dict.entries()) {
    if (!['/Length', '/Filter', '/DecodeParms'].includes(k.toString())) next.dict.set(k, v);
  }
  return next;
}

// Undo PNG row predictors (common in LaTeX-made PDFs).
function unpredict(data, colours, width) {
  const row = width * colours;
  const out = new Uint8Array((data.length / (row + 1)) * row);
  for (let y = 0, src = 0, dst = 0; src < data.length; y++, dst += row) {
    const filter = data[src++];
    for (let x = 0; x < row; x++, src++) {
      const a = x >= colours ? out[dst + x - colours] : 0;
      const b = y ? out[dst + x - row] : 0;
      const c = y && x >= colours ? out[dst + x - row - colours] : 0;
      let p = 0;
      if (filter === 1) p = a;
      else if (filter === 2) p = b;
      else if (filter === 3) p = (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[dst + x] = (data[src] + p) & 255;
    }
  }
  return out;
}

function flatePixels(ctx, stream, width, height, colours) {
  let data = decodePDFRawStream(stream).decode();
  const parms = stream.dict.lookup(N('DecodeParms'));
  const predictor = parms instanceof PDFDict && parms.lookup(N('Predictor'));
  if (predictor && predictor.asNumber() >= 10) data = unpredict(data, colours, width);
  else if (predictor && predictor.asNumber() > 1) return null;
  return data.length >= width * height * colours ? data : null;
}

async function recolourImage(ctx, ref, codec) {
  const stream = ctx.lookup(ref);
  if (!(stream instanceof PDFRawStream)) return;
  const d = stream.dict;
  if (d.get(N('ImageMask')) || d.get(N('Decode'))) return;
  const width = d.lookup(N('Width')).asNumber();
  const height = d.lookup(N('Height')).asNumber();
  if (width * height < 1600) return;
  const bits = d.lookup(N('BitsPerComponent'));
  const space = spaceKind(ctx, d.get(N('ColorSpace')));
  if (!bits || bits.asNumber() !== 8 || (space !== 'rgb' && space !== 'gray')) return;
  const filter = ctx.lookup(d.get(N('Filter')));
  const name = filter instanceof PDFArray ? (filter.size() === 1 ? String(filter.get(0)) : '') : String(filter);

  let rgba = null;
  const jpeg = name === '/DCTDecode';
  if (jpeg) {
    if (!codec) return;
    const img = await codec.decodeJpeg(stream.contents);
    if (!img || img.width !== width || img.height !== height) return;
    rgba = img.data;
  } else if (name === '/FlateDecode') {
    const colours = space === 'rgb' ? 3 : 1;
    const data = flatePixels(ctx, stream, width, height, colours);
    if (!data) return;
    rgba = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
      for (let c = 0; c < 3; c++) rgba[p * 4 + c] = data[p * colours + (colours === 3 ? c : 0)];
      rgba[p * 4 + 3] = 255;
    }
  } else return;

  let mask = null;
  const smaskRef = d.get(N('SMask'));
  const smask = smaskRef && ctx.lookup(smaskRef);
  if (smask instanceof PDFRawStream && smask.dict.lookup(N('Width')).asNumber() === width
    && smask.dict.lookup(N('Height')).asNumber() === height && String(smask.dict.get(N('Filter'))) === '/FlateDecode') {
    mask = flatePixels(ctx, smask, width, height, 1);
  }
  if (!looksLikePaper(rgba, mask)) return;
  darkenPixels(rgba);

  let next;
  if (jpeg) {
    next = ctx.stream(await codec.encodeJpeg({ data: rgba, width, height }), { Filter: 'DCTDecode' });
  } else {
    const rgb = new Uint8Array(width * height * 3);
    for (let p = 0; p < width * height; p++) for (let c = 0; c < 3; c++) rgb[p * 3 + c] = rgba[p * 4 + c];
    next = ctx.flateStream(rgb);
  }
  for (const [k, v] of d.entries()) {
    if (!['/Length', '/Filter', '/DecodeParms', '/ColorSpace', '/Matte'].includes(k.toString())) next.dict.set(k, v);
  }
  next.dict.set(N('ColorSpace'), N('DeviceRGB'));
  ctx.assign(ref, next);
}

async function walkResources(ctx, resources, state) {
  if (!(resources instanceof PDFDict)) return;
  for (const [, ref] of entries(resources.lookup(N('Shading')))) recolourShading(ctx, ref, state.done);
  for (const [, ref] of entries(resources.lookup(N('Pattern')))) {
    const pattern = ctx.lookup(ref);
    if (!pattern || state.done.has(ref)) continue;
    state.done.add(ref);
    const dict = pattern instanceof PDFDict ? pattern : pattern.dict;
    if (dict.lookup(N('PatternType')).asNumber() === 2) recolourShading(ctx, dict.get(N('Shading')), state.done);
    else if (ref instanceof PDFRef) await rewriteStreamObject(ctx, ref, resources, state);
  }
  for (const [, ref] of entries(resources.lookup(N('XObject')))) {
    if (!(ref instanceof PDFRef) || state.done.has(ref)) continue;
    state.done.add(ref);
    const x = ctx.lookup(ref);
    const subtype = x && x.dict && String(x.dict.get(N('Subtype')));
    if (subtype === '/Form') await rewriteStreamObject(ctx, ref, resources, state);
    else if (subtype === '/Image') {
      try { await recolourImage(ctx, ref, state.codec); } catch { /* an odd image stays as it was */ }
    }
  }
}

// A form XObject or tiling pattern: same rewriting, in place.
async function rewriteStreamObject(ctx, ref, inherited, state) {
  const stream = ctx.lookup(ref);
  const resources = stream.dict.lookup(N('Resources')) || inherited;
  ctx.assign(ref, newStream(ctx, stream, rewriteContent(streamBytes(stream), spacesOf(ctx, resources))));
  await walkResources(ctx, resources, state);
}

function pageContent(ctx, page) {
  const contents = page.node.Contents();
  if (!contents) return new Uint8Array(0);
  const parts = contents instanceof PDFArray ? contents.asArray().map((r) => ctx.lookup(r)) : [contents];
  const chunks = parts.filter(Boolean).map(streamBytes);
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length + 1, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
    out[at++] = 10;
  }
  return out;
}

/**
 * PDF bytes -> the same PDF in dark mode. codec (optional) decodes and encodes
 * JPEGs: {decodeJpeg(bytes) -> {data,width,height}, encodeJpeg(image) -> bytes}.
 */
export async function darkenPdf(bytes, { codec = null, signal = null, only = null } = {}) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const state = { codec, done: new Set() };
  const pages = doc.getPages();
  const ink = darkColour(0, 0, 0).map(num).join(' ');
  const paper = darkColour(1, 1, 1).map(num).join(' ');
  for (let i = 0; i < pages.length; i++) {
    if (only && !only.has(i)) continue;
    if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
    const page = pages[i];
    const resources = page.node.Resources();
    const body = rewriteContent(pageContent(ctx, page), spacesOf(ctx, resources));
    const box = page.getCropBox();
    const head = 'q ' + paper + ' rg ' + [box.x, box.y, box.width, box.height].map(num).join(' ') + ' re f Q\n'
      + ink + ' rg ' + ink + ' RG\n';
    const all = new Uint8Array(head.length + body.length);
    for (let k = 0; k < head.length; k++) all[k] = head.charCodeAt(k);
    all.set(body, head.length);
    page.node.set(N('Contents'), ctx.register(ctx.flateStream(all)));
    await walkResources(ctx, resources, state);
  }
  return doc.save();
}

// PowerPoint -> one picture per slide, drawn by the browser. Bundled on its own
// (slides.js) and loaded on the first .pptx only.
import { PptxViewer } from '@aiden0z/pptx-renderer';
import { domToCanvas } from 'modern-screenshot';
import { looksLikePaper } from '../engine/darkpdf.js';

const WIDTH_PX = 1600; // picture width: sharp when zoomed in to annotate
const SLIDE_MS = 60000;
const PICTURE_MS = 5000; // a picture that will not load is left out

// The offscreen page never paints: animation frames may not run, and decoding a
// picture never finishes (drawing it decodes it anyway).
globalThis.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16);
HTMLImageElement.prototype.decode = () => Promise.resolve();

const within = (promise, what) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(what)), SLIDE_MS);
  promise.then(resolve, reject).finally(() => clearTimeout(timer));
});

const jpeg = (canvas) => {
  const bin = atob(canvas.toDataURL('image/jpeg', 0.82).split(',')[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

// Invert the slide, but leave photographs as they are.
function placeholder(width, height, number, why) {
  const k = WIDTH_PX / width;
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH_PX, height: Math.round(height * k) });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#444';
  g.textAlign = 'center';
  g.font = '40px sans-serif';
  g.fillText('Slide ' + number + ' could not be converted', canvas.width / 2, canvas.height / 2 - 20);
  g.font = '24px sans-serif';
  g.fillText(String(why || '').slice(0, 90), canvas.width / 2, canvas.height / 2 + 30);
  return canvas;
}

// Returns a new canvas: the slide inverted by the browser (nearly free), with
// photographs drawn back as they were.
const probe = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
function darken(source, element) {
  const canvas = Object.assign(document.createElement('canvas'), { width: source.width, height: source.height });
  const g = canvas.getContext('2d');
  g.filter = 'invert(0.9) hue-rotate(180deg)';
  g.drawImage(source, 0, 0);
  g.filter = 'none';
  const box = element.getBoundingClientRect();
  const k = canvas.width / box.width;
  const p = probe.getContext('2d', { willReadFrequently: true });
  for (const img of element.querySelectorAll('img, image')) {
    const r = img.getBoundingClientRect();
    const x = Math.max(0, Math.round((r.left - box.left) * k));
    const y = Math.max(0, Math.round((r.top - box.top) * k));
    const w = Math.min(canvas.width - x, Math.round(r.width * k));
    const h = Math.min(canvas.height - y, Math.round(r.height * k));
    if (w < 1 || h < 1) continue;
    p.drawImage(source, x, y, w, h, 0, 0, 64, 64);
    if (!looksLikePaper(p.getImageData(0, 0, 64, 64).data)) g.drawImage(source, x, y, w, h, x, y, w, h);
  }
  return canvas;
}
/**
 * bytes of a .pptx -> [{ width, height (points), light, dark }]. Ask for the
 * versions needed; slides are drawn once.
 */
export async function renderDeck(bytes, { light = true, dark = false, signal, onSlide, pdfjs } = {}) {
  const stage = document.body.appendChild(document.createElement('div'));
  stage.style.cssText = 'position:absolute;left:0;top:0;width:960px;background:#fff';
  const options = { externalMedia: 'block', fitMode: 'none', lazyMedia: false, pdfjs };
  let viewer = null;
  try {
    const main = stage.appendChild(document.createElement('div'));
    const copy = bytes.slice().buffer;
    viewer = await within(PptxViewer.open(copy, main, { ...options, renderMode: 'slide' }), 'the presentation could not be opened');
    const width = viewer.slideWidth;
    const height = viewer.slideHeight;
    const pages = [];
    for (let i = 0; i < viewer.slideCount; i++) {
      if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
      if (onSlide) onSlide(i, viewer.slideCount);
      const host = stage.appendChild(document.createElement('div'));
      let handle = null;
      let canvas = null;
      try {
        handle = viewer.renderSlideToContainer(i, host, 1);
        if (!handle) throw new Error('could not be drawn');
        await within(handle.ready, 'took too long');
        // Lazy pictures never load in a page that is not shown.
        for (const img of handle.element.querySelectorAll('img')) img.loading = 'eager';
        await document.fonts.ready;
        canvas = await within(domToCanvas(handle.element, { width, height, scale: WIDTH_PX / width, drawImageInterval: 0, timeout: PICTURE_MS, backgroundColor: '#ffffff' }), 'took too long');
      } catch (e) {
        // One bad slide must not lose the deck: say which one it was.
        canvas = placeholder(width, height, i + 1, e && e.message);
      }
      try {
        const page = { width: width * 0.75, height: height * 0.75 };
        if (light) page.light = jpeg(canvas);
        if (dark) page.dark = jpeg(darken(canvas, handle ? handle.element : host));
        pages.push(page);
      } finally {
        if (handle) handle.dispose();
        host.remove();
      }
    }
    return pages;
  } finally {
    if (viewer) viewer.destroy();
    stage.remove();
  }
}
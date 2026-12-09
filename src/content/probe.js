// What each file really is, from its first few KB, so the panel can grey out
// formats before anything is downloaded.
import { runPool } from '../core/net.js';

const LIMIT = 256 * 1024;

/** First bytes of a file -> 'pdf' | 'pptx' | 'docx' | 'ppt' | 'other' | null (need more). */
export function guessFormat(head) {
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.startsWith('\xd0\xcf\x11\xe0')) return 'ppt'; // old .ppt/.doc
  if (!head.startsWith('PK')) return head.length >= 8 ? 'other' : null;
  if (head.includes('ppt/')) return 'pptx';
  if (head.includes('word/')) return 'docx';
  return null;
}

async function probeOne(url, signal) {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  const timer = setTimeout(stop, 15000);
  if (signal) signal.addEventListener('abort', stop, { once: true });
  try {
    const res = await fetch(location.origin + url, { credentials: 'same-origin', signal: ctrl.signal });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    let head = '';
    while (head.length < LIMIT) {
      const { value, done } = await reader.read();
      if (done) break;
      for (let i = 0; i < value.length; i += 0x8000) head += String.fromCharCode.apply(null, value.subarray(i, i + 0x8000));
      const format = guessFormat(head);
      if (format) return format;
    }
    return head.startsWith('PK') ? 'other' : null;
  } finally {
    clearTimeout(timer);
    stop(); // the rest of the file is not wanted yet
    if (signal) signal.removeEventListener('abort', stop);
  }
}

/** Sets item.format on each item ('unknown' if it could not be told). */
export async function probeItems(items, { signal, onItem } = {}) {
  await runPool(items.filter((i) => !i.format), 3, async (item) => {
    let format = null;
    // Twice: the file server now and then fails one request.
    for (let attempt = 0; attempt < 2 && !format && !(signal && signal.aborted); attempt++) {
      try { format = await probeOne(item.url, signal); } catch { /* unknown */ }
    }
    if (signal && signal.aborted) return;
    item.format = format || 'unknown';
    if (onItem) onItem(item);
  }, signal);
}

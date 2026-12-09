// Remembered UI choices (theme, export formats). Kept in the page's
// localStorage so no extra extension permission is needed.
const KEY = 'pesumate:prefs';

export function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export function savePrefs(patch) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
  } catch { /* storage blocked: choices last for this page only */ }
}

export function systemTheme() {
  return globalThis.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

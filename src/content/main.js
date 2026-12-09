// Content script entry (ISOLATED world). Small: UI + page scraping only.
// Heavy work is done by the runner (see runner-*.js).
import { createPanel } from './panel.js';
import { activeUnit } from '../core/scrape.js';
import { runner } from './runner.js';

(function () {
  if (globalThis.__pesumateLoaded) return;
  globalThis.__pesumateLoaded = true;

  let panel = null;
  let tabObserver = null;
  let observedList = null;

  function ensurePanel() {
    if (!panel) panel = createPanel(runner);
    if (!panel.host.isConnected) document.body.append(panel.host);
    return panel;
  }

  // Show the floating launcher on course pages (those with #courselistunit) and
  // follow unit switches. It stays out of the site's own tab bar.
  function sync() {
    const list = document.getElementById('courselistunit');
    if (!list) {
      if (panel) panel.setOnCourse(false);
      return;
    }
    ensurePanel().setOnCourse(true);
    // One observer per tab list; disconnect the old one when the list is replaced (B22).
    if (observedList !== list) {
      if (tabObserver) tabObserver.disconnect();
      observedList = list;
      let last = keyOf();
      tabObserver = new MutationObserver(() => {
        const k = keyOf();
        if (k !== last) {
          last = k;
          panel.onUnitChanged();
        }
      });
      tabObserver.observe(list, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
      panel.onUnitChanged();
    }
  }

  function keyOf() {
    const u = activeUnit(document);
    return u ? u.id + '|' + u.name : '';
  }

  // Watch for the course page (SPA-ish swaps). Coalesce bursts of mutations.
  let pending = false;
  const bodyObserver = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      sync();
    });
  });

  function boot() {
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    sync();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();

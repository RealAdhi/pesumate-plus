// Content script entry (ISOLATED world). Small: UI + page scraping only.
// Heavy work is done by the runner (see runner-*.js).
import { createPanel } from './panel.js';
import { OWN_TAB_ID, activeUnit } from '../core/scrape.js';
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

  // Add our tab to #courselistunit (re-added when the site re-renders it).
  function injectTab() {
    const list = document.getElementById('courselistunit');
    if (!list) return;
    if (!document.getElementById(OWN_TAB_ID)) {
      const a = document.createElement('a');
      a.href = '#';
      a.setAttribute('role', 'button');
      a.setAttribute('aria-expanded', 'false');
      a.textContent = 'PESUmate';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        ensurePanel().toggle();
      });
      const li = document.createElement('li');
      li.id = OWN_TAB_ID;
      li.append(a);
      list.append(li);
      if (panel && panel.isOpen()) li.classList.add('pm-open');
    }
    // One observer per tab list; disconnect the old one when the list is replaced (B22).
    if (observedList !== list) {
      if (tabObserver) tabObserver.disconnect();
      observedList = list;
      let last = keyOf();
      tabObserver = new MutationObserver(() => {
        const k = keyOf();
        if (k !== last) {
          last = k;
          if (panel) panel.onUnitChanged();
        }
      });
      tabObserver.observe(list, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
      if (panel) panel.onUnitChanged();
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
      const list = document.getElementById('courselistunit');
      if (list && (!document.getElementById(OWN_TAB_ID) || list !== observedList)) injectTab();
    });
  });

  function boot() {
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    injectTab();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();

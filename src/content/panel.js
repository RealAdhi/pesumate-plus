// The PESUmate panel: shadow-DOM UI so site CSS cannot break it (and ours
// cannot leak into the site). One scan and one export job at a time, each with
// its own AbortController (B14, B15).
import { h } from './dom.js';
import { pixel, icon, logo } from './pixel.js';
import { loadPrefs, savePrefs, systemTheme } from './prefs.js';
import css from './panel.css';
import { scanUnit } from './scan.js';
import { DARK_FLAG, blocked } from '../engine/options.js';
import { probeItems } from './probe.js';
import { activeUnit, RESOURCE_TYPES } from '../core/scrape.js';
import { errMsg } from '../core/errors.js';
import { outputBase, formatSize } from '../core/names.js';

const cache = new Map(); // key: subjectId:unitId:types (B02)
const CHIP_COLOURS = { folio: 'acid', pdf: 'coral', pptx: 'yellow', zip: 'tan', md: 'lavender', txt: 'mint', docx: 'blue' };

export function createPanel(runner) {
  const host = h('div', { id: 'pesumate-root' });
  const root = host.attachShadow({ mode: 'open' });
  root.append(h('style', { text: css }));
  const prefs = loadPrefs();

  const state = {
    open: false,
    unitKey: null,
    scan: null, // last scan result
    scanCtrl: null,
    job: null, // {ctrl}
    pendingRescan: false,
    selected: new Set(),
    types: new Set(['2']),
    picked: Object.fromEntries(runner.kinds.map((k) => [k.id, new Set((prefs.picked && prefs.picked[k.id]) || ['pdf'])])),
    zipAs: prefs.zipAs === 'pptx' ? 'pptx' : 'pdf',
    probing: false,
    flags: new Set(prefs.flags || (runner.flags || []).filter((o) => o.default).map((o) => o.id)),
    theme: prefs.theme || systemTheme(),
    nameEdited: false,
    dark: prefs.dark !== false,
  };

  // ── Elements ──
  const link = (text, href) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
  const title = h('div', { class: 'title', text: 'PESUmate' });
  const course = h('div', { class: 'course' });
  const themeBtn = h('button', { class: 'icon-btn theme-btn' });
  const refreshBtn = h('button', { class: 'icon-btn', title: 'Rescan this unit', 'aria-label': 'Rescan this unit' }, icon('refresh'));
  const closeBtn = h('button', { class: 'icon-btn', title: 'Close', 'aria-label': 'Close panel' }, icon('close'));
  const status = h('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const barFill = h('div');
  const bar = h('div', { class: 'bar', hidden: true, role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, barFill);
  const nameInput = h('input', { type: 'text', 'aria-label': 'Output name', spellcheck: 'false' });
  nameInput.addEventListener('input', () => { state.nameEdited = true; });

  const checkbox = (checked, onChange) => {
    const cb = h('input', { type: 'checkbox', checked });
    cb.addEventListener('change', () => onChange(cb.checked));
    return cb;
  };
  const toggle = (set, id, on) => { if (on) set.add(id); else set.delete(id); };

  // Slides and Notes only; each has its own row of formats below.
  const kindTypes = runner.kinds.map((k) => RESOURCE_TYPES.find((t) => t.id === k.typeId));
  const typeBoxes = kindTypes.map((t) => {
    const cb = checkbox(state.types.has(t.id), (on) => {
      toggle(state.types, t.id, on);
      if (!state.types.size) { state.types.add('2'); typeBoxes[0].cb.checked = true; }
      if (state.open && !state.job) rescan(false);
    });
    return { t, cb, el: h('label', { class: 'chip' }, cb, t.label) };
  });
  const typesSet = h('fieldset', { class: 'types' }, h('legend', { text: 'Include' }), h('div', { class: 'chips' }, typeBoxes.map((x) => x.el)));

  const formatSets = runner.kinds.map((kind) => {
    const picked = state.picked[kind.id];
    const remember = () => savePrefs({ picked: Object.fromEntries(Object.entries(state.picked).map(([k, v]) => [k, [...v]])) });
    const boxes = kind.outputs.map((id) => {
      const o = runner.outputs.find((x) => x.id === id);
      const cb = checkbox(picked.has(id), (on) => { toggle(picked, id, on); remember(); refreshFormats(); });
      return { id, o, cb, el: h('label', { class: 'chip', style: '--cat: var(--' + (CHIP_COLOURS[id] || 'yellow') + ')' }, cb, o.label) };
    });
    // Which files go in the ZIP when the slides are PowerPoint.
    let zip = null;
    if (kind.outputs.includes('pptx')) {
      const radios = [['pdf', 'PDF'], ['pptx', 'PowerPoint']].map(([value, label]) => {
        const input = h('input', { type: 'radio', name: 'pm-zip-' + kind.id, value, checked: state.zipAs === value });
        input.addEventListener('change', () => { state.zipAs = value; savePrefs({ zipAs: value }); });
        return { value, input, el: h('label', null, input, label) };
      });
      zip = { radios, el: h('div', { class: 'flags zip-as' }, h('span', { text: 'ZIP files as' }), radios.map((r) => r.el)) };
    }
    const why = h('div', { class: 'why' });
    const el = h('fieldset', { class: 'formats ' + kind.id }, h('legend', { text: kind.label + ' as' }),
      h('div', { class: 'chips' }, boxes.map((b) => b.el)), zip && zip.el, why);
    return { kind, picked, boxes, zip, why, el };
  });
  const flagBoxes = (runner.flags || []).map((o) => {
    const cb = checkbox(state.flags.has(o.id), (on) => { toggle(state.flags, o.id, on); savePrefs({ flags: [...state.flags] }); });
    return h('label', { title: o.hint || '' }, cb, o.label);
  });
  const flagRow = h('div', { class: 'flags md-flags' }, flagBoxes);

  const selectedItems = () => (state.scan ? state.scan.items.filter((i) => state.selected.has(i.uuid)) : []);
  // What would be exported: per kind, the ticked formats that its files allow.
  const chosenSets = () => formatSets.flatMap((f) => {
    const files = selectedItems().filter((i) => i.typeId === f.kind.typeId);
    const formats = files.map((i) => i.format || 'unknown');
    const outputs = f.kind.outputs.filter((id) => f.picked.has(id) && !blocked(id, formats));
    return files.length && outputs.length ? [{ typeId: f.kind.typeId, label: f.kind.label, outputs, zipAs: f.zip ? state.zipAs : 'pdf' }] : [];
  });

  function refreshFormats() {
    const selected = selectedItems();
    for (const f of formatSets) {
      const files = selected.filter((i) => i.typeId === f.kind.typeId);
      const formats = files.map((i) => i.format || 'unknown');
      f.el.hidden = state.scan ? !files.length : !state.types.has(f.kind.typeId);
      const reasons = new Map();
      for (const b of f.boxes) {
        const why = files.length ? blocked(b.id, formats) : '';
        b.cb.disabled = !!why || !!state.job;
        b.cb.checked = f.picked.has(b.id) && !why;
        b.el.classList.toggle('off', !!why);
        b.el.title = why ? (why === 'PowerPoint' ? 'Not for PowerPoint files' : 'Only when every file is PowerPoint') : b.o.hint || '';
        if (why) reasons.set(why, [...(reasons.get(why) || []), b.o.label]);
      }
      f.why.textContent = [
        reasons.has('PowerPoint') ? reasons.get('PowerPoint').join(', ') + ': not for PowerPoint files.' : '',
        reasons.has('needs PowerPoint') ? 'Merged PPTX: only when every file is PowerPoint.' : '',
      ].filter(Boolean).join(' ');
      if (f.zip) {
        const anyPptx = formats.includes('pptx');
        f.zip.el.hidden = !f.picked.has('zip') || !anyPptx;
        for (const r of f.zip.radios) r.input.disabled = !!state.job;
      }
    }
    flagRow.hidden = !chosenSets().some((s) => s.outputs.includes('md'));
    updateExportBtn();
  }
  // Dark slides: on unless switched off.
  const darkBox = h('input', { type: 'checkbox', checked: state.dark, role: 'switch' });
  darkBox.addEventListener('change', () => { state.dark = darkBox.checked; savePrefs({ dark: state.dark }); });
  const darkRow = h('label', { class: 'switch' }, darkBox, h('span', { class: 'track', 'aria-hidden': 'true' }),
    h('span', null, h('b', { text: 'Dark slides' }), h('small', { text: 'PDFs are saved in dark mode' })));
  const flagList = () => [...state.flags, ...(state.dark ? [DARK_FLAG] : [])];

  const folioBtn = h('button', { class: 'secondary folio', disabled: true }, pixel('Open in Folio'));
  const folioNote = h('div', { class: 'folio-note', text: 'Read, annotate and track progress. Folio has its own dark mode.' });

  const exportLabel = h('span');
  const exportBtn = h('button', { class: 'primary', disabled: true }, exportLabel);
  const cancelBtn = h('button', { class: 'secondary', hidden: true }, pixel('Cancel'));
  const summary = h('div', { class: 'summary', hidden: true, role: 'status' });
  const selAll = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Select all files' });
  const listCount = h('span');
  const retryBtn = h('button', { class: 'link-btn', text: 'Retry failed classes', hidden: true });
  const list = h('div', { class: 'list' });
  const itemEls = new Map();

  const panel = h('div', { class: 'panel', hidden: true, role: 'dialog', 'aria-label': 'PESUmate export panel' },
    h('div', { class: 'head' }, h('div', { class: 'brand' }, logo(), pixel('PESUmate+')), themeBtn, refreshBtn, closeBtn),
    h('div', { class: 'sub' }, course, title, status, bar),
    h('div', { class: 'body' },
      h('div', { class: 'list-head' }, h('label', null, selAll, listCount), retryBtn),
      list,
      h('div', { class: 'note' }, 'Unofficial. Files are processed in your browser only.', h('br'),
        'Made by ', link('adhi.fyi', 'https://adhi.fyi'), ' - ', link('GitHub', 'https://github.com/RealAdhi/pesumate-plus'))),
    h('div', { class: 'foot' },
      summary, typesSet, formatSets.map((f) => f.el), flagRow, darkRow,
      h('label', { class: 'name-row' }, 'Name', nameInput),
      h('div', { class: 'actions' }, exportBtn, cancelBtn),
      h('div', { class: 'or', text: 'or study it' }),
      h('div', { class: 'actions' }, folioBtn), folioNote));
  const launcher = h('button', { class: 'launcher', 'aria-label': 'Open PESUmate', 'aria-expanded': 'false' }, logo(), pixel('PESUmate'));
  const wrap = h('div', { class: 'pm', 'data-theme': state.theme }, launcher, panel);
  root.append(wrap);

  // ── Theme ──
  let themeTimer = null;
  function showTheme() {
    wrap.setAttribute('data-theme', state.theme);
    const next = state.theme === 'dark' ? 'light' : 'dark';
    themeBtn.replaceChildren(icon(next === 'light' ? 'sun' : 'moon'));
    themeBtn.title = 'Switch to ' + next + ' mode';
    themeBtn.setAttribute('aria-label', themeBtn.title);
  }
  themeBtn.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    savePrefs({ theme: state.theme });
    wrap.classList.add('theming');
    clearTimeout(themeTimer);
    themeTimer = setTimeout(() => wrap.classList.remove('theming'), 600);
    showTheme();
  });
  showTheme();

  // ── Helpers ──
  function setStatus(text, level) {
    status.textContent = text || '';
    status.className = 'status' + (level ? ' ' + level : '');
  }
  function setProgress(pct) {
    if (pct === null || pct === undefined) { bar.hidden = true; return; }
    bar.hidden = false;
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    barFill.style.width = v + '%';
    bar.setAttribute('aria-valuenow', String(v));
  }
  function updateExportBtn() {
    const n = state.selected.size;
    const busy = !!state.job || !state.scan || state.probing || !n;
    exportBtn.disabled = busy || !chosenSets().length;
    folioBtn.disabled = busy;
    const text = state.job ? 'Exporting...' : n && state.scan && n < state.scan.items.length ? 'Export ' + n + (n === 1 ? ' file' : ' files') : 'Export unit';
    if (exportLabel.textContent !== text) exportLabel.replaceChildren(pixel(text));
    refreshBtn.disabled = !!state.job || !!state.scanCtrl;
    typeBoxes.forEach((x) => { x.cb.disabled = !!state.job; });
    selAll.disabled = !!state.job;
  }
  function setItem(uuid, cls, text) {
    const r = itemEls.get(uuid);
    if (!r) return;
    r.row.className = 'item' + (cls ? ' ' + cls : '');
    r.s.textContent = text || '';
  }

  function renderList(res) {
    list.textContent = '';
    itemEls.clear();
    state.selected = new Set(res.items.map((i) => i.uuid));
    selAll.checked = res.items.length > 0;
    listCount.textContent = res.items.length + ' file' + (res.items.length === 1 ? '' : 's');
    let lastClass = null;
    for (const it of res.items) {
      if (it.classId !== lastClass) {
        lastClass = it.classId;
        list.append(h('div', { class: 'group' }, h('b', { text: String(it.classIndex + 1).padStart(2, '0') }), h('span', { text: it.className })));
      }
      const cb = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Include ' + it.title });
      cb.addEventListener('change', () => {
        if (cb.checked) state.selected.add(it.uuid); else state.selected.delete(it.uuid);
        selAll.checked = state.selected.size === res.items.length;
        refreshFormats();
      });
      const s = h('span', { class: 's' });
      const dl = h('button', { class: 'dl', title: 'Download this file', 'aria-label': 'Download ' + it.title }, icon('down'));
      dl.addEventListener('click', () => downloadOne(it, dl));
      const row = h('div', { class: 'item' }, cb, h('span', { class: 't', title: it.title, text: it.title }), s, dl);
      itemEls.set(it.uuid, { row, s, dl, cb });
      list.append(row);
    }
    retryBtn.hidden = !res.failed.length;
    refreshFormats();
  }
  selAll.addEventListener('change', () => {
    if (!state.scan) return;
    state.selected = selAll.checked ? new Set(state.scan.items.map((i) => i.uuid)) : new Set();
    for (const r of itemEls.values()) r.cb.checked = selAll.checked;
    refreshFormats();
  });

  function describeScan(res, fromCache) {
    const lines = [];
    if (!res.items.length) lines.push(res.classes.length ? 'No files found in ' + res.classes.length + ' classes' : 'No classes found - open a unit tab of a course first');
    else lines.push('Ready · ' + res.items.length + ' files in ' + res.classes.length + ' classes' + (fromCache ? ' · cached' : ''));
    if (res.failed.length) lines.push(res.failed.length + ' class scan' + (res.failed.length > 1 ? 's' : '') + ' failed (' + errMsg(res.failed[0].error) + ')');
    if (!res.confirmed && res.classes.length) lines.push('Could not confirm the class list belongs to this unit - press the rescan button if it looks wrong');
    return { text: lines.join('\n'), level: res.failed.length || !res.confirmed ? 'warn' : '' };
  }

  // ── File types ──
  const typeName = (format) => (format && format !== 'unknown' && format !== 'other' ? format.toUpperCase() : '');
  async function checkTypes(res, ctrl, done) {
    for (const it of res.items) if (it.format) setItem(it.uuid, '', typeName(it.format));
    if (res.items.every((i) => i.format)) return setStatus(done.text, done.level);
    state.probing = true;
    setStatus('Checking file types…');
    updateExportBtn();
    await probeItems(res.items, {
      signal: ctrl.signal,
      onItem: (it) => { if (state.scan === res) { setItem(it.uuid, '', typeName(it.format)); refreshFormats(); } },
    }).catch(() => {});
    if (ctrl.signal.aborted) return;
    state.probing = false;
    setStatus(done.text, done.level);
    refreshFormats();
  }

  // ── Scan ──
  function showNames(res, unit) {
    course.textContent = res.courseName || '';
    if (!state.nameEdited || !nameInput.value) { nameInput.value = outputBase(res.courseName, unit.name); state.nameEdited = false; }
  }
  async function rescan(force, retryOnly) {
    if (state.job) { state.pendingRescan = true; return; }
    if (state.scanCtrl) state.scanCtrl.abort();
    const ctrl = new AbortController();
    state.scanCtrl = ctrl;
    state.probing = false;
    const unit = activeUnit(document) || { id: null, name: 'Unit' };
    const types = RESOURCE_TYPES.map((t) => t.id).filter((id) => state.types.has(id));
    title.textContent = unit.name;
    summary.hidden = true;
    updateExportBtn();
    try {
      let res = null;
      const keyPart = unit.id + ':' + types.join(',');
      if (!force) {
        for (const [k, v] of cache) if (k.endsWith(':' + keyPart) && v.subjectId && document.querySelector('[onclick*="\'' + v.subjectId + '\'"]')) { res = v; break; }
      }
      if (res && !retryOnly) {
        state.scan = res;
        showNames(res, unit);
        renderList(res);
        await checkTypes(res, ctrl, describeScan(res, true));
        return;
      }
      list.textContent = '';
      state.scan = null;
      setStatus('Reading classes…');
      setProgress(3);
      res = await scanUnit({
        unit, types, signal: ctrl.signal,
        onProgress: (done, total, name) => {
          setStatus('Scanning ' + done + '/' + total + ': ' + name);
          setProgress(5 + (95 * done) / total);
        },
      });
      if (ctrl.signal.aborted) return;
      setProgress(null);
      if (res.items.length && !res.failed.length) cache.set(res.subjectId + ':' + keyPart, res);
      state.scan = res;
      showNames(res, unit);
      renderList(res);
      await checkTypes(res, ctrl, describeScan(res, false));
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      setProgress(null);
      setStatus('Scan failed: ' + errMsg(e), 'error');
    } finally {
      if (state.scanCtrl === ctrl) state.scanCtrl = null;
      updateExportBtn();
    }
  }

  // ── Export ──
  async function runExport(toFolio) {
    if (state.job || !state.scan) return;
    const items = selectedItems();
    const sets = toFolio ? null : chosenSets();
    if (!items.length || (sets && !sets.length)) return;
    const ctrl = new AbortController();
    state.job = { ctrl };
    cancelBtn.hidden = false;
    summary.hidden = true;
    refreshFormats();
    for (const it of items) setItem(it.uuid, '', 'queued');
    const base = nameInput.value.trim() || outputBase(state.scan.courseName, state.scan.unit && state.scan.unit.name);
    setProgress(1);
    try {
      const result = await runner.exportUnit({
        base,
        courseName: state.scan.courseName,
        unitName: state.scan.unit ? state.scan.unit.name : '',
        items,
        outputs: toFolio ? ['folio'] : [],
        sets,
        flags: flagList(),
        openFolio: toFolio,
        signal: ctrl.signal,
        onItem: (uuid, cls, text) => setItem(uuid, cls, text),
        onProgress: (pct, text) => { setProgress(pct); if (text) setStatus(text); },
      });
      setProgress(null);
      const kinds = result.saved.map((o) => o.name.split('.').pop().toUpperCase() + (o.size ? ' ' + formatSize(o.size) : ''));
      const lines = kinds.length ? ['Saved ' + kinds.join(' · ')] : [];
      if (result.problems && result.problems.length) lines.push(result.problems.length + ' file(s) need attention - see list');
      if (result.relay) lines.push('(files were fetched through the page - direct download was refused)');
      if (result.opened) lines.unshift('Opened in Folio - see the new tab');
      if (result.note) lines.unshift(result.note);
      if (result.saved.length) lines.push('in Downloads/PESUmate/' + base.replace(/[<>:"/\\|?*]/g, '_'));
      summary.textContent = lines.join('\n') || 'Nothing was saved';
      summary.hidden = false;
      const ok = result.saved.length || result.opened;
      setStatus(ok ? 'Done · export again any time' : 'No output produced', ok ? '' : 'error');
    } catch (e) {
      setProgress(null);
      if (e && (e.name === 'AbortError' || e.code === 'cancelled')) setStatus('Cancelled', 'warn');
      else setStatus('Export failed: ' + errMsg(e), 'error');
    } finally {
      // Always reset (B05) and allow running again (B06).
      state.job = null;
      cancelBtn.hidden = true;
      refreshFormats();
      if (state.pendingRescan) { state.pendingRescan = false; rescan(false); }
    }
  }

  async function downloadOne(it, btn) {
    if (btn.disabled) return;
    btn.disabled = true; // B26
    setItem(it.uuid, 'busy', 'downloading…');
    try {
      const r = await runner.downloadOne(it, state.dark);
      setItem(it.uuid, 'ok', 'saved ' + (r && r.name ? r.name.split('.').pop().toUpperCase() : ''));
    } catch (e) {
      setItem(it.uuid, 'bad', errMsg(e));
    } finally {
      btn.disabled = false;
    }
  }

  exportBtn.addEventListener('click', () => runExport(false));
  folioBtn.addEventListener('click', () => runExport(true));
  cancelBtn.addEventListener('click', () => { if (state.job) { state.job.ctrl.abort(); if (runner.cancel) runner.cancel(); } });
  refreshBtn.addEventListener('click', () => rescan(true));
  retryBtn.addEventListener('click', () => rescan(true, true));
  closeBtn.addEventListener('click', () => setOpen(false));
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });

  function setOpen(open) {
    state.open = open;
    panel.hidden = !open;
    launcher.hidden = open;
    launcher.setAttribute('aria-expanded', String(open));
    if (open) {
      const u = activeUnit(document);
      const key = u ? u.id + '|' + u.name : '';
      if (key !== state.unitKey || !state.scan) { state.unitKey = key; rescan(false); }
      closeBtn.focus();
    }
  }
  launcher.addEventListener('click', () => setOpen(true));
  refreshFormats();

  // The launcher only exists on course pages.
  function setOnCourse(on) {
    if (!on && state.open) setOpen(false);
    wrap.hidden = !on;
  }

  function onUnitChanged() {
    const u = activeUnit(document);
    const key = u ? u.id + '|' + u.name : '';
    if (key === state.unitKey) return;
    state.unitKey = key;
    if (!state.nameEdited) nameInput.value = '';
    if (state.open) rescan(false);
    else state.scan = null;
  }

  return { host, setOpen, setOnCourse, onUnitChanged, isOpen: () => state.open };
}

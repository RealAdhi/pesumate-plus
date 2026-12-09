// DOM scraping for PESU Academy course pages and the per-class content pane.
// Pure functions over a Document (browser DOMParser in the extension,
// linkedom in the Node tests), so they can be tested against fixtures.

export const UNIT_RE = /handleclassUnit\(\s*'([^']+)'/;
// handleclasscoursecontentunit('<classUuid>','<subjectid>','<unitId>','<classNo>',<type>,event)
export const CLASS_RE = /handleclasscoursecontentunit\('([^']+)','([^']+)'(?:\s*,\s*'([^']*)')?(?:\s*,\s*'([^']*)')?/;
export const DOC_RE = /downloadcoursedoc\('([^']+)'\)/;
export const SLIDE_RE = /loadIframe\('([^']+)'/;
const UUID_TAIL_RE = /\/([^/?#]+)(?:[?#].*)?$/;

// Value of `id=` in the scan call, as used by the course table's column links.
export const RESOURCE_TYPES = [
  { id: '2', label: 'Slides' },
  { id: '3', label: 'Notes' },
  { id: '5', label: 'Assignments' },
  { id: '6', label: 'Question bank' },
  { id: '7', label: 'Q&A' },
  { id: '9', label: 'References' },
];

export const OWN_TAB_ID = 'pesu-dl-tab-btn';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// Unit tabs: #courselistunit li a[onclick*=handleclassUnit]. Our own tab is ignored.
export function readUnitTabs(doc) {
  const out = [];
  const lis = doc.querySelectorAll('#courselistunit li');
  for (const li of lis) {
    if (li.id === OWN_TAB_ID) continue;
    const a = li.querySelector('a');
    if (!a) continue;
    const m = (a.getAttribute('onclick') || '').match(UNIT_RE);
    out.push({
      id: m ? m[1] : null,
      name: clean(a.textContent),
      active: li.classList.contains('active'),
    });
  }
  return out;
}

export function activeUnit(doc) {
  const tabs = readUnitTabs(doc);
  const t = tabs.find((x) => x.active);
  if (!t) return null;
  return { id: t.id, name: t.name || (t.id ? 'Unit ' + t.id : 'Unit') };
}

// Class links of the page. Returns every class (deduped by UUID, in page order),
// with the unit id carried in its onclick so callers can tell stale DOM apart (B01).
export function readClasses(doc) {
  const root = doc.querySelector('#CourseContentId') || doc;
  let nodes = root.querySelectorAll('[onclick*="handleclasscoursecontentunit"]');
  if (!nodes.length && root !== doc) nodes = doc.querySelectorAll('[onclick*="handleclasscoursecontentunit"]');
  const classes = [];
  const seen = new Set();
  let subjectId = null;
  for (const el of nodes) {
    const m = (el.getAttribute('onclick') || '').match(CLASS_RE);
    if (!m) continue;
    if (!subjectId) subjectId = m[2];
    const uuid = m[1];
    if (seen.has(uuid)) continue; // a class repeats once per content type
    seen.add(uuid);
    classes.push({
      id: uuid,
      subjectId: m[2],
      unitId: m[3] || null,
      classNo: m[4] || null,
      // The live site puts the handler on the whole table row; its first cell is the name.
      name: clean((el.tagName === 'TR' && el.querySelector('td') ? el.querySelector('td') : el).textContent) || 'Class ' + (classes.length + 1),
    });
  }
  return { subjectId, classes };
}

// Classes that belong to `unitId`. If the page's class links carry no unit id,
// all classes are returned (cannot tell; old behaviour).
export function classesForUnit(classes, unitId) {
  if (!unitId) return classes;
  const tagged = classes.filter((c) => c.unitId);
  if (!tagged.length) return classes;
  return classes.filter((c) => c.unitId === unitId);
}

// Best-effort course title. PESU's markup for it is not known for sure, so try
// a few likely places and fall back to the subject id. The user can edit it.
export function detectCourseName(doc, subjectId) {
  // Live site: "My Courses > CODE : Title", the title being the last text of the breadcrumb.
  const crumb = doc.querySelector('.cmc_breadcrum');
  if (crumb) {
    const last = [...crumb.childNodes].map((n) => clean(n.textContent)).filter(Boolean).pop();
    if (last && last.length >= 3 && last.length <= 120 && last !== 'My Courses') return last;
  }
  const sels = [
    '#CourseContentId h4', '#CourseContentId h3', '.coursetitle', '.course-title', '.courseName',
    '#courseName', '.breadcrumb li.active', '.breadcrumb li:last-child', '.page-title', 'h3.title',
  ];
  for (const s of sels) {
    const el = doc.querySelector(s);
    const t = el && clean(el.textContent);
    if (t && t.length >= 3 && t.length <= 120 && !/^unit\b/i.test(t)) return t;
  }
  return subjectId ? 'Course ' + subjectId : 'Course';
}

function itemTitle(el) {
  const t = clean(el.getAttribute('title')) || clean(el.textContent);
  return t;
}

// Parse the HTML returned by the per-class scan call into download items, in
// document order (B17), deduped by file UUID across both link forms (B16).
// `parse(html)` must return an inert Document (DOMParser), never innerHTML (B23).
export function parseScanHtml(html, parse, cls, seen = new Set()) {
  const doc = parse(String(html || ''));
  const items = [];
  const nodes = doc.querySelectorAll('[onclick]');
  let n = 0;
  for (const el of nodes) {
    const oc = el.getAttribute('onclick') || '';
    let uuid = null;
    let url = null;
    let kind = null;
    if (oc.includes('downloadslidecoursedoc')) {
      const m = oc.match(SLIDE_RE);
      if (!m) continue;
      url = m[1].split('#')[0];
      const t = url.match(UUID_TAIL_RE);
      uuid = t ? t[1] : url;
      kind = 'slide';
    } else {
      const m = oc.match(DOC_RE);
      if (!m) continue;
      uuid = m[1];
      url = '/Academy/s/referenceMeterials/downloadcoursedoc/' + uuid;
      kind = 'doc';
    }
    if (seen.has(uuid)) continue;
    seen.add(uuid);
    n++;
    items.push({
      uuid,
      url,
      kind,
      title: itemTitle(el) || (cls ? cls.name : 'File') + (n > 1 ? ' (' + n + ')' : ''),
      classId: cls ? cls.id : null,
      className: cls ? cls.name : '',
    });
  }
  return items;
}

// Query string for the scan call (unitid must be the class UUID, not the unit id).
export function scanParams(subjectId, classId, typeId = '2') {
  return new URLSearchParams({
    url: 'studentProfilePESUAdmin', controllerMode: '6403', actionType: '60',
    selectedData: subjectId, id: String(typeId), unitid: classId,
  }).toString();
}

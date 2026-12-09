// Synthetic model of a PESU Academy course page, built from what the code and
// docs reveal (docs/HOW-IT-WORKS.md). Used by the Node tests and the e2e server.
// All names/ids are made up.

export const SUBJECT = '22902';
export const COURSE_TITLE = 'UE24CS252B Operating Systems';
export const CSRF = 'fixture-csrf-token';

// file: {uuid, src (fixture file), form ('slide'|'doc'), text (link text), cd (Content-Disposition or null), flaky, slow}
export const UNITS = [
  {
    id: '69624',
    name: 'Unit 1',
    classes: [
      {
        id: '3f0ce449-ec4d-449a-a113-f9233218bbb5', name: 'Process Scheduling',
        files: [
          { uuid: '3ed71b6a-5ca5-424d-a549-570b1f08fe97', src: 'lecture1.pdf', form: 'slide', text: 'Scheduling slides', cd: 'attachment; filename="Lecture 1 - Scheduling.pdf"' },
          { uuid: 'aa11aa11-0000-4000-8000-000000000001', src: 'assignment.docx', form: 'doc', text: 'Assignment 1', cd: null },
          // Same file linked twice in two forms (B16)
          { uuid: 'aa11aa11-0000-4000-8000-000000000002', src: 'memory.pptx', form: 'doc', text: 'Memory management deck', cd: "attachment; filename*=UTF-8''Memory%20Management%20%E2%80%93%20Prof%27s%20deck.pptx", alsoSlide: true },
        ],
      },
      {
        id: '7c4bce4b-6aa8-466a-a267-d01e32da40cf', name: 'Deadlocks',
        files: [
          { uuid: 'aa11aa11-0000-4000-8000-000000000003', src: 'lecture2.pdf', form: 'doc', text: 'Deadlocks', cd: null },
          { uuid: 'aa11aa11-0000-4000-8000-000000000004', src: 'protected.pdf', form: 'slide', text: 'Protected handout', cd: 'attachment; filename=protected.pdf' },
          { uuid: 'aa11aa11-0000-4000-8000-000000000005', src: 'virtual.pptx', form: 'slide', text: '', cd: null, flaky: true },
        ],
      },
      {
        id: '262140ec-5355-4b62-8081-8c4641c7686d', name: 'Extras – संसाधन',
        files: [
          { uuid: 'aa11aa11-0000-4000-8000-000000000006', src: 'legacy.ppt', form: 'doc', text: 'Old deck', cd: 'attachment; filename="old deck.ppt"' },
          { uuid: 'aa11aa11-0000-4000-8000-000000000007', src: 'diagram.png', form: 'doc', text: 'Diagram', cd: null },
        ],
      },
    ],
  },
  {
    id: '69625',
    name: 'Unit 2',
    classes: [
      {
        id: '9b9b9b9b-1111-4222-8333-444455556666', name: 'File Systems',
        files: [
          { uuid: 'bb22bb22-0000-4000-8000-000000000001', src: 'lecture2.pdf', form: 'slide', text: 'FS slides', cd: 'attachment; filename="fs.pdf"', slow: true },
        ],
      },
    ],
  },
];

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function allFiles() {
  return UNITS.flatMap((u) => u.classes.flatMap((c) => c.files));
}

// The class links the page shows for a unit: each class repeated once per content type.
export function renderClassList(unit) {
  const rows = unit.classes.map((c, i) => {
    const links = [1, 2, 3, 5]
      .map((t) => `<a href="javascript:void(0)" onclick="handleclasscoursecontentunit('${c.id}','${SUBJECT}','${unit.id}','${i + 1}',${t},event)">${t === 1 ? esc(c.name) : ''}</a>`)
      .join('');
    return `<tr><td>${i + 1}</td><td class="cname">${links}</td></tr>`;
  });
  return `<table class="table"><tbody>${rows.join('')}</tbody></table>`;
}

export function renderCoursePage(activeUnitId = UNITS[0].id, { script = '' } = {}) {
  const unit = UNITS.find((u) => u.id === activeUnitId);
  const tabs = UNITS.map((u) => `<li class="${u.id === activeUnitId ? 'active' : ''}"><a href="javascript:void(0)" onclick="handleclassUnit('${u.id}')">${esc(u.name)}</a></li>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>PESU Academy</title>
<meta name="csrf-token" content="${CSRF}">
<style>body{font-family:Arial,sans-serif;margin:0;background:#f3f5f7}.top{background:#1d3756;color:#fff;padding:12px 20px}
.wrap{padding:16px 24px}#courselistunit{list-style:none;display:flex;gap:4px;padding:0;margin:0 0 12px;border-bottom:1px solid #ccd}
#courselistunit li a{display:inline-block;padding:8px 15px;color:#1d3756;text-decoration:none}#courselistunit li.active a{border-bottom:2px solid #0091cd;font-weight:bold}
table{background:#fff;border-collapse:collapse;width:640px}td{border:1px solid #dde;padding:6px 10px}.cname a{margin-right:6px}</style>
</head><body><div class="top">PESU Academy (offline fixture)</div><div class="wrap">
<h4 class="coursetitle">${esc(COURSE_TITLE)}</h4>
<ul id="courselistunit" class="nav nav-tabs">${tabs}</ul>
<div id="CourseContentId">${renderClassList(unit)}</div></div>${script}</body></html>`;
}

// HTML fragment of the per-class content pane (scan call, id=2).
// Links are interleaved (doc, slide, doc...) to check document order (B17).
export function renderScanPane(classId, typeId = '2') {
  for (const u of UNITS) {
    const c = u.classes.find((x) => x.id === classId);
    if (!c) continue;
    if (String(typeId) !== '2') return '<div class="empty">No content</div>';
    const parts = [];
    for (const f of c.files) {
      const slide = `<a href="javascript:void(0)" onclick="loadIframe('/Academy/a/referenceMeterials/downloadslidecoursedoc/${f.uuid}#view=FitH&toolbar=0&navpanes=0&scrollbar=0','${f.uuid}')"><img src="/img/pdf.png">${esc(f.text)}</a>`;
      const doc = `<a href="javascript:void(0)" onclick="downloadcoursedoc('${f.uuid}')"><img src="/img/doc.png" onerror="window.__pwned=1">${esc(f.text)}</a>`;
      parts.push(`<div class="link-preview">${f.form === 'slide' ? slide : doc}</div>`);
      if (f.alsoSlide) parts.push(`<div class="link-preview">${slide}</div>`);
    }
    return `<div class="slide-viewer"><h5>${esc(c.name)}</h5>${parts.join('\n')}</div>`;
  }
  return '<div>Not found</div>';
}

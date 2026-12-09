// Word/PowerPoint equations (OMML) -> one line of readable text, e.g.
// y = (a)/(b), x_i^2, ∑_(i=1)^n w_i. Without this, equations vanish.
import { kid, kids, textOf } from './xml.js';

// Bracket anything longer than a single symbol or number.
const group = (s) => (/^(.|[\p{L}\p{N}.]+)$/u.test(s) ? s : '(' + s + ')');
const val = (el, props, name, fallback) => {
  const p = kid(el, props);
  const v = p && kid(p, name);
  return v ? v.attrs['m:val'] ?? '' : fallback;
};

export function mathText(el) {
  if (!el) return '';
  const part = (name) => mathText(kid(el, name)).trim();
  const script = (mark, name) => {
    const s = part(name);
    return s ? mark + group(s) : '';
  };
  switch (el.name) {
    case 'm:t':
    case 'a:t':
    case 'w:t':
      return textOf(el);
    case 'm:f':
      return group(part('m:num')) + '/' + group(part('m:den'));
    case 'm:sSup':
      return part('m:e') + script('^', 'm:sup');
    case 'm:sSub':
      return part('m:e') + script('_', 'm:sub');
    case 'm:sSubSup':
      return part('m:e') + script('_', 'm:sub') + script('^', 'm:sup');
    case 'm:sPre':
      return script('_', 'm:sub') + script('^', 'm:sup') + part('m:e');
    case 'm:rad': {
      const degree = part('m:deg');
      return (degree ? degree + '√' : '√') + '(' + part('m:e') + ')';
    }
    case 'm:nary':
      return val(el, 'm:naryPr', 'm:chr', '∫') + script('_', 'm:sub') + script('^', 'm:sup') + ' ' + part('m:e');
    case 'm:d':
      return val(el, 'm:dPr', 'm:begChr', '(')
        + kids(el, 'm:e').map((e) => mathText(e).trim()).join(val(el, 'm:dPr', 'm:sepChr', '|'))
        + val(el, 'm:dPr', 'm:endChr', ')');
    case 'm:func':
      return part('m:fName') + ' ' + part('m:e');
    case 'm:limLow':
      return part('m:e') + script('_', 'm:lim');
    case 'm:limUpp':
      return part('m:e') + script('^', 'm:lim');
    case 'm:acc': {
      const mark = val(el, 'm:accPr', 'm:chr', '\u0302');
      const name = { '\u0302': 'hat', '\u0304': 'bar', '\u0305': 'bar', '\u20d7': 'vec', '\u0303': 'tilde', '\u0307': 'dot' }[mark] || 'acc';
      return name + '(' + part('m:e') + ')';
    }
    case 'm:bar':
      return 'bar(' + part('m:e') + ')';
    case 'm:m':
      return '[' + kids(el, 'm:mr').map((row) => kids(row, 'm:e').map((e) => mathText(e).trim()).join(', ')).join('; ') + ']';
    case 'm:eqArr':
      return kids(el, 'm:e').map((e) => mathText(e).trim()).join('; ');
    default:
      // Containers; property elements (…Pr) carry no text.
      return /Pr$/.test(el.name) ? '' : el.children.map(mathText).join('');
  }
}

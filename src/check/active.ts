// Takes out of a file what a form on paper never had: programs that start, buttons that send answers away,
// and leftovers that nobody sees. What stays although it does something is listed, so that a person can decide.
import {
  PDFDocument,
  PDFDict,
  PDFName,
  PDFArray,
  PDFRef,
  PDFStream,
  PDFContext,
  PDFObject,
  PDFString,
  PDFHexString,
} from '@cantoo/pdf-lib';
import { get, look, nm, nu, streamBytes } from '../read/fonts';
import { str, allFields } from '../read/forms';

export interface Active {
  removed: string[];
  kept: string[];
  /** buttons that have nothing to do any more */
  dead: Set<PDFDict>;
}
/** Commands with which a script reaches out of the form. */
const REACH =
  /submitForm|mailDoc|mailForm|mailMsg|launchURL|getURL|openDoc|newDoc|importTextData|importAnF|importAnX|importDataObject|exportDataObject|exportAs|saveAs|SOAP|Net\.|\bADBC\b|Collab\.|app\.execMenuItem|createDataObject|hostContainer|\beval\b|unescape|XMLData|setTimeOut|setInterval/i;
/** Everything a plain calculation, format or check is written with. A script that uses any other word is not left in. */
const WORDS = new Set(
  `AFNumber_Format AFNumber_Keystroke AFPercent_Format AFPercent_Keystroke AFDate_Format AFDate_FormatEx AFDate_Keystroke AFDate_KeystrokeEx
  AFTime_Format AFTime_FormatEx AFTime_Keystroke AFTime_KeystrokeEx AFSpecial_Format AFSpecial_Keystroke AFSpecial_KeystrokeEx
  AFSimple_Calculate AFSimple AFRange_Validate AFMakeNumber AFMergeChange AFExtractNums AFParseDateEx AFStringReplace
  var let const if else for while do break continue return switch case default function new true false null undefined typeof NaN Infinity
  this getField event value valueAsString rc change willCommit selStart selEnd target source name commitKey display hidden visible noView noPrint
  required readonly isBoxChecked numPages
  Number String Boolean Array Date parseFloat parseInt isNaN isFinite Math PI abs ceil floor round max min pow sqrt
  toFixed toString toUpperCase toLowerCase trim length indexOf lastIndexOf substring substr slice charAt replace split join push concat sort
  getDate getDay getMonth getFullYear getYear getTime getHours getMinutes setDate setMonth setFullYear setHours
  util printd printf printx scand app alert beep
  print getPrintParams bUI bSilent bShrinkToFit nStart nEnd resetForm calculateNow setFocus dirty`.split(/\s+/),
);
/** The words of a script outside its texts and remarks; undefined when it is written in a way that hides them. */
const wordsOf = (src: string): { used: Set<string>; own: Set<string> } | undefined => {
  if (src.length > 60_000 || src === '?') return undefined;
  const bare = src.replace(
    /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\*[\s\S]*?\*\/|\/\/[^\n\r]*|([(,=:!&|]\s*)\/(?![*/])(?:\\.|[^/\\\n])+\/[gimsuy]*/g,
    (_, lead?: string) => (lead ?? '') + '0',
  );
  // brackets that pick a member by a name put together on the spot, escapes and templates
  if (/[\\`"'#@]/.test(bare) || /\[(?!\s*(\d+\s*)?\])(?![\s\d.,]*\])/.test(bare)) return undefined;
  const used = new Set(bare.replace(/\b\d[\w.]*/g, '0').match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []);
  // a name of its own is only its own when it stands alone, never as a part of something else
  for (const m of bare.matchAll(/\.\s*([\p{L}_$][\p{L}\p{N}_$]*)/gu)) if (!WORDS.has(m[1])) return undefined;
  const own = new Set<string>();
  for (const m of bare.matchAll(/\b(?:var|let|const|function)\s+([^;=(){}]+)/g))
    for (const w of m[1].split(',')) if (/^\s*[\p{L}_$][\p{L}\p{N}_$]*\s*$/u.test(w)) own.add(w.trim());
  for (const m of bare.matchAll(/,\s*([\p{L}_$][\p{L}\p{N}_$]*)\s*=[^=]/gu)) own.add(m[1]);
  for (const m of bare.matchAll(/\bfunction\b[^()]*\(([^()]*)\)/g)) for (const w of m[1].split(',')) if (w.trim()) own.add(w.trim());
  return { used, own };
};
const N = PDFName.of;
/** What an action does, in plain words. Those that are not listed here stay: going to a page, showing and hiding, emptying the form. */
const AWAY: Record<string, string> = {
  Launch: 'a command that starts another program',
  SubmitForm: 'a button that sends the answers to a server',
  ImportData: 'a command that loads answers from a file',
  GoToR: 'a link to another file',
  GoToE: 'a link to a file inside this one',
  Rendition: 'a command that plays a film',
  Movie: 'a command that plays a film',
  Sound: 'a command that plays a sound',
  RichMediaExecute: 'a command for a film or an animation',
  GoTo3DView: 'a command for a 3D picture',
  Thread: 'a jump to a text thread',
};
const url = (c: PDFContext, o: unknown): string => {
  if (o instanceof PDFDict) return str(get(c, o, 'F')) || str(get(c, o, 'UF'));
  return str(o);
};
/** Lists what a file does, without changing it. */
export const activity = (pdf: PDFDocument) => sweep(pdf, false);
/** Takes it out. */
export const calm = (pdf: PDFDocument) => sweep(pdf, true);

function sweep(pdf: PDFDocument, cut: boolean): Active {
  const c = pdf.context;
  const cat = pdf.catalog;
  const gone = new Map<string, number>();
  const kept = new Map<string, number>();
  const dead = new Set<PDFDict>();
  const note = (m: Map<string, number>, s: string) => m.set(s, (m.get(s) ?? 0) + 1);
  const code = (a: PDFDict) => {
    const j = get(c, a, 'JS');
    if (j && !(j instanceof PDFStream) && !(j instanceof PDFString) && !(j instanceof PDFHexString)) return '?';
    return j instanceof PDFStream ? new TextDecoder('latin1').decode(streamBytes(j) ?? new Uint8Array()) : str(j);
  };
  /** functions that the file defines for its calculations */
  const shared = new Set<string>();
  const plain = (txt: string) => {
    const w = wordsOf(txt);
    return !!w && [...w.used].every((x) => WORDS.has(x) || w.own.has(x) || shared.has(x));
  };
  /** true: the action has to go */
  const judge = (a: unknown, script: 'field' | 'other'): boolean => {
    if (!(a instanceof PDFDict)) return false;
    const s = nm(get(c, a, 'S')) ?? '';
    if (s === 'JavaScript') {
      const txt = code(a);
      if (REACH.test(txt)) {
        note(gone, 'a script that can reach out of the form');
        return true;
      }
      if (script === 'field' && plain(txt)) {
        note(
          kept,
          /\b(print|resetForm)\b/.test(txt)
            ? 'a command that prints the form or clears its answers'
            : 'a calculation, or a format for numbers or dates',
        );
        return false;
      }
      note(gone, script === 'field' ? 'a script that this program does not know' : 'a script');
      return true;
    }
    if (AWAY[s]) {
      const to = s === 'SubmitForm' || s === 'Launch' || s === 'GoToR' ? url(c, get(c, a, 'F')) || url(c, get(c, a, 'Win')) : '';
      note(gone, AWAY[s] + (to ? `: ${to.slice(0, 200)}` : ''));
      return true;
    }
    if (s === 'URI') {
      const u = str(get(c, a, 'URI')).trim();
      if (/^(https?:|mailto:|tel:)/i.test(u) || !/^[a-z][a-z0-9+.-]*:/i.test(u)) {
        note(kept, `a link to ${u.slice(0, 200) || 'an empty address'}`);
        return false;
      }
      note(gone, `a link with an unusual address: ${u.slice(0, 200)}`);
      return true;
    }
    return false;
  };
  /** Checks an action and those that follow it. */
  const chain = (holder: PDFDict, key: string, script: 'field' | 'other', d = 0) => {
    const a = get(c, holder, key);
    if (a instanceof PDFArray) {
      for (let i = a.size() - 1; i >= 0; i--) {
        const x = look(c, a.get(i));
        if (judge(x, script)) {
          if (cut) a.remove(i);
        } else if (x instanceof PDFDict && d < 20) chain(x, 'Next', script, d + 1);
      }
      return;
    }
    if (!(a instanceof PDFDict)) return;
    if (judge(a, script)) {
      if (cut) holder.delete(N(key));
    } else if (d < 20) chain(a, 'Next', script, d + 1);
  };
  const extras = (d: PDFDict, keep: RegExp) => {
    const aa = get(c, d, 'AA');
    if (!(aa instanceof PDFDict)) return;
    for (const k of aa.keys()) {
      const n = k.decodeText();
      if (keep.test(n)) chain(aa, n, 'field');
      else {
        note(gone, 'a script or a command that starts by itself');
        if (cut) aa.delete(k);
      }
    }
    if (cut && !aa.keys().length) d.delete(N('AA'));
  };
  // when the file opens
  const open = get(c, cat, 'OpenAction');
  if (open instanceof PDFDict && nm(get(c, open, 'S')) !== 'GoTo') {
    note(gone, 'a command that starts when the file opens');
    if (cut) cat.delete(N('OpenAction'));
  } else if (open instanceof PDFDict) chain(open, 'Next', 'other');
  extras(cat, /^$/);
  const names = get(c, cat, 'Names');
  if (names instanceof PDFDict) {
    // functions that the calculations of the fields call
    const js = get(c, names, 'JavaScript');
    if (js instanceof PDFDict) {
      const each = (t: PDFDict, d: number): string[] => {
        const l = get(c, t, 'Names');
        const k = get(c, t, 'Kids');
        return [
          ...(l instanceof PDFArray
            ? l
                .asArray()
                .slice(0, 2000)
                .map((x) => look(c, x))
                .filter((x): x is PDFDict => x instanceof PDFDict)
                .map(code)
            : []),
          ...(k instanceof PDFArray && d < 20
            ? k
                .asArray()
                .map((x) => look(c, x))
                .filter((x): x is PDFDict => x instanceof PDFDict)
                .flatMap((x) => each(x, d + 1))
            : []),
        ];
      };
      const all = each(js, 0).map(wordsOf);
      // a function counts as known once every word in it does
      for (let more = true; more;) {
        more = false;
        for (const w of all)
          if (w && [...w.own].some((x) => !shared.has(x)) && [...w.used].every((x) => WORDS.has(x) || w.own.has(x) || shared.has(x))) {
            w.own.forEach((x) => shared.add(x));
            more = true;
          }
      }
      const go = (t: PDFDict, d: number) => {
        const l = get(c, t, 'Names');
        if (l instanceof PDFArray)
          for (let i = l.size() - 2; i >= 0; i -= 2) {
            if (judge(look(c, l.get(i + 1)), 'field')) {
              if (cut) {
                l.remove(i + 1);
                l.remove(i);
              }
            }
          }
        const k = get(c, t, 'Kids');
        if (k instanceof PDFArray && d < 20)
          for (const x of k.asArray()) {
            const y = look(c, x);
            if (y instanceof PDFDict) go(y, d + 1);
          }
      };
      go(js, 0);
    }
    const files = get(c, names, 'EmbeddedFiles');
    if (files) {
      const list = attached(c, files);
      for (const f of list) note(kept, `an attached file: ${f.slice(0, 120)}`);
    }
  }
  const uri = get(c, cat, 'URI');
  if (uri instanceof PDFDict && uri.has(N('Base'))) {
    note(gone, 'a base address that changes where links lead');
    if (cut) cat.delete(N('URI'));
  }
  const perms = get(c, cat, 'Perms');
  if (perms instanceof PDFDict && cut) cat.delete(N('Perms'));
  const outline = (o: unknown, d: number, seen: Set<unknown>) => {
    let x = o;
    for (let n = 0; x instanceof PDFDict && n < 20_000 && d < 40 && !seen.has(x); n++) {
      seen.add(x);
      chain(x, 'A', 'other');
      outline(get(c, x, 'First'), d + 1, seen);
      x = get(c, x, 'Next');
    }
  };
  outline(get(c, get(c, cat, 'Outlines'), 'First'), 0, new Set());
  for (const p of pdf.getPages()) {
    extras(p.node, /^$/);
    if (cut) for (const k of ['PieceInfo', 'Thumb', 'Metadata', 'B', 'PresSteps']) p.node.delete(N(k));
    const an = look(c, p.node.get(N('Annots')));
    if (!(an instanceof PDFArray)) continue;
    for (let i = an.size() - 1; i >= 0; i--) {
      const a = look(c, an.get(i));
      if (!(a instanceof PDFDict)) continue;
      const st = nm(get(c, a, 'Subtype')) ?? '';
      if (/^(Screen|Movie|Sound|RichMedia|3D)$/.test(st)) {
        note(gone, 'a film, a sound or an animation');
        if (cut) an.remove(i);
        continue;
      }
      const had = a.has(N('A'));
      chain(a, 'A', st === 'Widget' ? 'field' : 'other');
      if (had && !a.has(N('A')) && st === 'Widget') dead.add(a);
      if (st === 'FileAttachment') note(kept, `an attached file: ${(url(c, get(c, a, 'FS')) || 'without a name').slice(0, 120)}`);
      extras(a, st === 'Widget' ? /^[KFVC]$/ : /^$/);
      if (cut) a.delete(N('PA'));
    }
  }
  for (const f of allFields(pdf)) {
    extras(f.dict, /^[KFVC]$/);
    if (!dead.has(f.dict)) chain(f.dict, 'A', 'field');
  }
  if (cut)
    for (const [, o] of c.enumerateIndirectObjects())
      if (o instanceof PDFStream && nm(get(c, o.dict, 'Subtype')) === 'Image') {
        o.dict.delete(N('Metadata'));
        o.dict.delete(N('PieceInfo'));
        o.dict.delete(N('OPI'));
      }
  const list = (m: Map<string, number>) => [...m].map(([s, n]) => (n > 1 ? `${s} (${n} times)` : s));
  return { removed: list(gone), kept: list(kept), dead };
}
function attached(c: PDFContext, tree: unknown): string[] {
  const out: string[] = [];
  const go = (o: unknown, d: number) => {
    const t = look(c, o as PDFObject | PDFRef);
    if (!(t instanceof PDFDict) || d > 20 || out.length > 200) return;
    const l = get(c, t, 'Names');
    if (l instanceof PDFArray)
      for (let i = 0; i + 1 < l.size(); i += 2) {
        const f = look(c, l.get(i + 1));
        out.push((f instanceof PDFDict && (str(get(c, f, 'UF')) || str(get(c, f, 'F')))) || str(look(c, l.get(i))) || 'without a name');
      }
    const k = get(c, t, 'Kids');
    if (k instanceof PDFArray) for (const x of k.asArray()) go(x, d + 1);
  };
  go(tree, 0);
  return out;
}

/** Things in the file that nobody sees on the page. */
export function unseen(pdf: PDFDocument): { fields: string[]; notes: number } {
  const c = pdf.context;
  const fields: string[] = [];
  let notes = 0;
  const shown = new Set<PDFDict>();
  for (const p of pdf.getPages()) {
    const an = look(c, p.node.get(N('Annots')));
    if (!(an instanceof PDFArray)) continue;
    for (const x of an.asArray()) {
      const a = look(c, x);
      if (!(a instanceof PDFDict)) continue;
      const hid = !!(nu(get(c, a, 'F')) & (2 | 32));
      const st = nm(get(c, a, 'Subtype'));
      if (st === 'Widget') {
        if (!hid) {
          let d: unknown = a;
          for (let n = 0; d instanceof PDFDict && n < 20; n++) {
            shown.add(d);
            d = get(c, d, 'Parent');
          }
        }
      } else if (hid && st !== 'Popup' && st !== 'Link') notes++;
    }
  }
  for (const f of allFields(pdf)) {
    if (shown.has(f.dict) || get(c, f.dict, 'Kids') instanceof PDFArray) continue;
    const v = str(f.value) || (nm(f.value) === 'Off' ? '' : (nm(f.value) ?? ''));
    fields.push(f.name + (v ? ` = ${v.slice(0, 80)}` : ''));
  }
  return { fields, notes };
}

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
  /** actions that were looked at and may stay */
  fine: Set<PDFDict>;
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
/** Behind these words a "/" begins a pattern and not a division. */
const BEFORE_PATTERN = /^(return|typeof|case|in|of|else|do|void|delete|throw|new|instanceof)$/;
/**
 * The script without its texts, patterns and remarks, which become a 0. Read sign by sign as JavaScript reads it, because a script
 * that is read in another way can hide words. Undefined when it cannot be read for certain, or picks a member by a text.
 */
function bareOf(src: string): string | undefined {
  // marks of old remarks, templates, and letters written as numbers outside a text
  if (/<!--|-->|`/.test(src)) return undefined;
  const end = (c: string | undefined) => c === undefined || c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';
  let out = '';
  /** what stands before: a value, a word, an open place, or something that can be both */
  let prev: 'value' | 'open' | 'unsure' = 'open';
  let word = '';
  const round: boolean[] = [];
  const square: number[] = [];
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (/[\s\ufeff]/.test(c)) {
      out += end(c) ? '\n' : ' ';
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (!end(src[i])) i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) return undefined;
      out += /[\n\r\u2028\u2029]/.test(src.slice(i, e)) ? '\n' : ' ';
      i = e + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let k = i + 1;
      for (; src[k] !== c; k++) {
        if (src[k] === '\\') k++;
        // in a text, the two rare line ends are ordinary signs
        else if (src[k] === undefined || src[k] === '\n' || src[k] === '\r') return undefined;
      }
      i = k + 1;
      out += ' 0 ';
      // this["name"] reaches what this.name reaches, and a text can be written so that nobody recognizes it
      if (square.length && square[square.length - 1]) return undefined;
      prev = 'value';
      word = '';
      continue;
    }
    if (c === '/') {
      if (prev === 'unsure') return undefined;
      if (prev === 'open') {
        let set = false;
        let k = i + 1;
        for (; set || src[k] !== '/'; k++) {
          if (end(src[k])) return undefined;
          if (src[k] === '\\') {
            if (end(src[++k])) return undefined;
          } else if (src[k] === '[') set = true;
          else if (src[k] === ']') set = false;
        }
        k++;
        while (/[a-z]/i.test(src[k] ?? '')) k++;
        i = k;
        out += ' 0 ';
        prev = 'value';
      } else {
        out += '/';
        i++;
        prev = 'open';
      }
      word = '';
      continue;
    }
    const w = /^[\p{L}\p{N}_$]+/u.exec(src.slice(i, i + 200))?.[0];
    if (w) {
      // a number that runs into a word
      if (/^\d/.test(w) && !/^(\d+(e\d*)?|0x[\da-f]+)$/i.test(w)) return undefined;
      // a name after a point is a member, whatever it is called
      const member = /\.\s*$/.test(out);
      out += w;
      i += w.length;
      word = w;
      prev = !member && BEFORE_PATTERN.test(w) ? 'open' : 'value';
      continue;
    }
    if (c === '(') {
      round.push(/^(if|while|for|with)$/.test(word) && !new RegExp(`\\.\\s*${word}\\s*$`).test(out));
      prev = 'open';
    } else if (c === ')') prev = round.pop() ? 'open' : 'value';
    else if (c === '[') {
      square.push(prev === 'open' ? 0 : 1);
      prev = 'open';
    } else if (c === ']') {
      square.pop();
      prev = 'value';
    } else if (c === '}') prev = 'unsure';
    else if ((c === '+' || c === '-') && src[i + 1] === c) {
      out += c + c;
      i += 2;
      prev = 'unsure';
      word = '';
      continue;
    } else prev = 'open';
    word = '';
    out += c;
    i++;
  }
  return out;
}
/** The words of a script outside its texts and remarks; undefined when it is written in a way that hides them. */
const wordsOf = (src: string): { used: Set<string>; own: Set<string> } | undefined => {
  if (src.length > 60_000 || src === '?') return undefined;
  const bare = bareOf(src);
  // brackets that pick a member by a name put together on the spot, escapes and templates
  if (bare === undefined || /[\\`"'#@]/.test(bare) || /\[(?!\s*(\d+\s*)?\])(?![\s\d.,]*\])/.test(bare)) return undefined;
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
  const fine = new Set<PDFDict>();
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
    const go = bad(a, script);
    if (!go) fine.add(a);
    return go;
  };
  const bad = (a: PDFDict, script: 'field' | 'other'): boolean => {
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
  /** where an action was looked at, so that nothing is counted twice and a circle ends */
  const met = new WeakMap<PDFDict, Set<string>>();
  const fresh = (holder: PDFDict, key: string) => {
    const k = met.get(holder) ?? new Set();
    if (k.has(key)) return false;
    met.set(holder, k.add(key));
    return true;
  };
  /** Checks an action and all that follow it. */
  const chain = (first: PDFDict, name: string, script: 'field' | 'other') => {
    const todo: [PDFDict, string][] = [[first, name]];
    for (let t = todo.pop(); t; t = todo.pop()) {
      const [holder, key] = t;
      if (!fresh(holder, key)) continue;
      const a = get(c, holder, key);
      if (a instanceof PDFArray)
        for (let i = a.size() - 1; i >= 0; i--) {
          const x = look(c, a.get(i));
          if (judge(x, script)) {
            if (cut) a.remove(i);
          } else if (x instanceof PDFDict) todo.push([x, 'Next']);
        }
      else if (!(a instanceof PDFDict)) continue;
      else if (judge(a, script)) {
        if (cut) holder.delete(N(key));
      } else todo.push([a, 'Next']);
    }
  };
  const extras = (d: PDFDict, keep: RegExp) => {
    const aa = get(c, d, 'AA');
    if (!(aa instanceof PDFDict) || !fresh(aa, '')) return;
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
      /** every branch of the tree of names, once */
      const branches: PDFDict[] = [];
      const seen = new Set<PDFDict>();
      for (const todo = [js]; todo.length;) {
        const t = todo.pop()!;
        if (seen.has(t)) continue;
        seen.add(t);
        branches.push(t);
        const k = get(c, t, 'Kids');
        if (k instanceof PDFArray)
          for (const x of k.asArray()) {
            const y = look(c, x);
            if (y instanceof PDFDict) todo.push(y);
          }
      }
      const all = branches
        .flatMap((t) => {
          const l = get(c, t, 'Names');
          return l instanceof PDFArray ? l.asArray().map((x) => look(c, x)) : [];
        })
        .filter((x): x is PDFDict => x instanceof PDFDict)
        .slice(0, 5000)
        .map((x) => wordsOf(code(x)));
      // a function counts as known once every word in it does
      for (let more = true; more;) {
        more = false;
        for (const w of all)
          if (w && [...w.own].some((x) => !shared.has(x)) && [...w.used].every((x) => WORDS.has(x) || w.own.has(x) || shared.has(x))) {
            w.own.forEach((x) => shared.add(x));
            more = true;
          }
      }
      for (const t of branches) {
        const l = get(c, t, 'Names');
        if (!(l instanceof PDFArray)) continue;
        for (let i = l.size() - 1; i >= 0; i--) {
          const x = look(c, l.get(i));
          if (!(x instanceof PDFDict)) continue;
          if (judge(x, 'field')) {
            if (cut) {
              l.remove(i);
              if (i % 2) l.remove(--i);
            }
          } else chain(x, 'Next', 'field');
        }
      }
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
  const marks = new Set<PDFDict>();
  for (const todo = [get(c, get(c, cat, 'Outlines'), 'First')]; todo.length;) {
    const x = todo.pop();
    if (!(x instanceof PDFDict) || marks.has(x)) continue;
    marks.add(x);
    chain(x, 'A', 'other');
    todo.push(get(c, x, 'Next'), get(c, x, 'First'));
  }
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
  return { removed: list(gone), kept: list(kept), dead, fine };
}
/**
 * The last look at a finished file: a script or a command in a place where no form has one. It is emptied where it stands.
 * Everything that is still in the file is asked, so nothing can hide behind a long way.
 */
export function strays(pdf: PDFDocument, fine: Set<PDFDict>): number {
  const seen = new Set<PDFObject>();
  let n = 0;
  const todo: PDFObject[] = pdf.context.enumerateIndirectObjects().map(([, o]) => o);
  for (let o = todo.pop(); o; o = todo.pop()) {
    if (seen.has(o)) continue;
    seen.add(o);
    const d = o instanceof PDFStream ? o.dict : o;
    if (d instanceof PDFArray) todo.push(...d.asArray().filter(holds));
    if (!(d instanceof PDFDict)) continue;
    const s = nm(get(pdf.context, d, 'S')) ?? '';
    if ((s === 'JavaScript' || AWAY[s]) && !fine.has(d)) {
      for (const k of d.keys()) d.delete(k);
      n++;
      continue;
    }
    todo.push(...d.values().filter(holds));
  }
  return n;
}
const holds = (o: PDFObject) => o instanceof PDFDict || o instanceof PDFArray || o instanceof PDFStream;

function attached(c: PDFContext, tree: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<PDFDict>();
  for (const todo = [tree]; todo.length && out.length < 200;) {
    const t = look(c, todo.pop() as PDFObject | PDFRef);
    if (!(t instanceof PDFDict) || seen.has(t)) continue;
    seen.add(t);
    const l = get(c, t, 'Names');
    if (l instanceof PDFArray)
      for (let i = 0; i + 1 < l.size(); i += 2) {
        const f = look(c, l.get(i + 1));
        out.push((f instanceof PDFDict && (str(get(c, f, 'UF')) || str(get(c, f, 'F')))) || str(look(c, l.get(i))) || 'without a name');
      }
    const k = get(c, t, 'Kids');
    if (k instanceof PDFArray) todo.push(...k.asArray().slice(0, 1000));
  }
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

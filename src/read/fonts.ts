import { ZAPF_CODES, SYMBOL_CODES } from './symbolcodes';
import {
  PDFDict,
  PDFName,
  PDFArray,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  PDFRef,
  PDFContext,
  PDFObject,
  decodePDFRawStream,
} from '@cantoo/pdf-lib';
import { Unzlib, Inflate } from 'fflate';
import { TooMuch, isTooMuch, left, spend, tick } from './budget';
import { AGL, STANDARD, MACROMAN } from './glyphdata';
import { Font as StdFont, FontNames } from '@pdf-lib/standard-fonts';

export interface Glyph {
  code: number;
  bytes: Uint8Array;
  uni: string;
  w: number;
}

const agl = new Map<string, string>(
  AGL.split(';').map((s) => {
    const [k, v] = s.split(',');
    return [k, String.fromCodePoint(parseInt(v, 16))];
  }),
);
const MORE: Record<string, string> = {
  fi: 'fi',
  fl: 'fl',
  ff: 'ff',
  ffi: 'ffi',
  ffl: 'ffl',
  circlecopyrt: '©',
  visiblespace: ' ',
  nbspace: '\u00a0',
  sfthyphen: '\u00ad',
  Euro: '€',
  euro: '€',
  Delta: 'Δ',
  Omega: 'Ω',
  mu: 'µ',
  periodmath: '.',
  slashbig: '/',
  bulletmath: '•',
  triangleright: '▷',
  checkmark: '✓',
  square: '□',
  openbullet: '◦',
  negationslash: '/',
  arrowright: '→',
  arrowleft: '←',
  lessequal: '≤',
  greaterequal: '≥',
  element: '∈',
  similar: '∼',
  prime: '′',
  epsilon1: 'ϵ',
  phi1: 'ϕ',
  dotlessi: 'ı',
  dotlessj: 'ȷ',
};
export function glyphNameToUni(n: string): string {
  if (!n || n === '.notdef') return '';
  const a = (Object.hasOwn(MORE, n) ? MORE[n] : undefined) ?? agl.get(n);
  if (a) return a;
  let m = /^uni([0-9A-F]{4})+$/i.exec(n);
  if (m) return (n.slice(3).match(/.{4}/g) || []).map((x) => String.fromCharCode(parseInt(x, 16))).join('');
  m = /^u([0-9A-F]{4,6})$/i.exec(n);
  if (m) {
    const c = parseInt(m[1], 16);
    return c < 0x110000 ? String.fromCodePoint(c) : '';
  }
  const base = n.split('.')[0];
  if (base !== n && base) return glyphNameToUni(base);
  if (n.includes('_')) return n.split('_').map(glyphNameToUni).join('');
  return '';
}
const std = STANDARD.split(' '),
  mac = MACROMAN.split(' ');
const cp1252 =
  '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';
const winUni = (c: number) =>
  [127, 129, 141, 143, 144, 157].includes(c) ? '\u2022' : c >= 128 && c < 160 ? cp1252[c - 128] : c < 32 ? '' : String.fromCharCode(c);
// Symbol-like fonts used for tick boxes
const ZAPF: Record<number, string> = Object.fromEntries(Object.entries(ZAPF_CODES).map(([k, v]) => [k, String.fromCodePoint(v)]));
const SYMB: Record<number, string> = Object.fromEntries(Object.entries(SYMBOL_CODES).map(([k, v]) => [k, String.fromCodePoint(v)]));
const WING: Record<number, string> = {
  0x6f: '□',
  0xa8: '◻',
  0x71: '❑',
  0x72: '❒',
  0x70: '❐',
  0x6e: '■',
  0xa7: '▪',
  0xfc: '✓',
  0xfe: '☑',
  0xfd: '☒',
  0xa1: '○',
  0x6c: '●',
  0xb7: '•',
  0x9f: '•',
  0x76: '❖',
  0xd8: '➢',
  0x46: '☞',
};

export const look = (ctx: PDFContext, o: PDFObject | undefined): any => (o instanceof PDFRef ? ctx.lookup(o) : o);
export const get = (ctx: PDFContext, d: PDFDict | undefined, k: string): any =>
  d instanceof PDFDict ? look(ctx, d.get(PDFName.of(k))) : undefined;
export const nm = (o: any): string | undefined => (o instanceof PDFName ? o.decodeText() : undefined);
export const nu = (o: any, d = 0): number => (o instanceof PDFNumber ? o.asNumber() : d);
/** Unpacks deflated data piece by piece. Data with a missing end gives what could be read. */
export function unpack(b: Uint8Array): Uint8Array | undefined {
  const parts: Uint8Array[] = [];
  let n = 0;
  const room = left('bytes');
  const go = (z: Unzlib | Inflate, from: Uint8Array) => {
    z.ondata = (d) => {
      n += d.length;
      if (n > room) throw new TooMuch('bytes');
      tick();
      parts.push(d.slice());
    };
    for (let i = 0; i < from.length; i += 4096) z.push(from.subarray(i, i + 4096), i + 4096 >= from.length);
  };
  try {
    go(new Unzlib(), b);
  } catch (e) {
    if (isTooMuch(e)) throw e;
    if (!n && b.length > 2)
      try {
        // a wrong head: the data behind it may still be good
        go(new Inflate(), b.subarray(2));
      } catch (e2) {
        if (isTooMuch(e2)) throw e2;
      }
  }
  if (!n && b.length > 8) return undefined;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
export function streamBytes(s: any): Uint8Array | undefined {
  try {
    if (s instanceof PDFRawStream) {
      const c = s.dict.context;
      const f = get(c, s.dict, 'Filter') ?? get(c, s.dict, 'F');
      const names = f instanceof PDFArray ? f.asArray().map((x) => nm(look(c, x)) ?? '') : f ? [nm(f) ?? ''] : [];
      let i = 0;
      let b = s.contents;
      const dp = get(c, s.dict, 'DecodeParms') ?? get(c, s.dict, 'DP');
      const parms = (k: number) => (dp instanceof PDFArray ? look(c, dp.get(k)) : k === 0 ? dp : undefined);
      while (i < names.length && /^(FlateDecode|Fl)$/.test(names[i]) && nu(get(c, parms(i), 'Predictor'), 1) < 2) {
        const d = unpack(b);
        if (!d) return undefined;
        b = d;
        i++;
      }
      if (i < names.length) {
        const d2 = PDFDict.withContext(c);
        d2.set(PDFName.of('Filter'), c.obj(names.slice(i)));
        if (dp !== undefined) d2.set(PDFName.of('DecodeParms'), dp instanceof PDFArray ? c.obj(dp.asArray().slice(i)) : dp);
        // the other packings cannot blow up a file beyond a known factor
        if (b.length * (names.slice(i).some((x) => /LZW|RunLength|^RL$|Flate|^Fl$/.test(x)) ? 40 : 1) > left('bytes') * 4)
          throw new TooMuch('bytes');
        b = decodePDFRawStream(PDFRawStream.of(d2, b)).decode();
      }
      spend('bytes', b.length);
      return b;
    }
    if (s instanceof PDFStream) return (s as any).getUnencodedContents ? (s as any).getUnencodedContents() : s.getContents();
  } catch (e) {
    if (isTooMuch(e)) throw e;
    return undefined;
  }
  return undefined;
}

const hexToNum = (h: string) => parseInt(h, 16);
const hexToUni = (h: string) => {
  let s = '';
  h = h.replace(/\s+/g, '');
  for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
  if (h.length === 2) s = String.fromCharCode(parseInt(h, 16));
  return s;
};
/** The parts of a text between two words. Written as a search and not as a pattern, so that a missing end costs nothing. */
function* between(txt: string, a: string, z: string): Generator<string> {
  let i = 0;
  for (;;) {
    const s = txt.indexOf(a, i);
    if (s < 0) return;
    const e = txt.indexOf(z, s + a.length);
    if (e < 0) return;
    yield txt.slice(s + a.length, e);
    i = e + z.length;
  }
}
function parseCMap(txt: string) {
  const map = new Map<number, string>();
  const cid = new Map<number, number>();
  let lens = new Set<number>();
  let n = 0;
  for (const m of between(txt, 'begincodespacerange', 'endcodespacerange'))
    for (const h of m.matchAll(/<([0-9a-fA-F]+)>/g)) lens.add(h[1].length / 2);
  for (const m of between(txt, 'beginbfchar', 'endbfchar'))
    for (const x of m.matchAll(/<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]*)>/g)) map.set(hexToNum(x[1].replace(/\s/g, '')), hexToUni(x[2]));
  for (const m of between(txt, 'beginbfrange', 'endbfrange'))
    for (const x of m.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F\s]*)>|\[([\s\S]*?)\])/g)) {
      const a = hexToNum(x[1]),
        b = hexToNum(x[2]);
      if (b - a > 70000 || (n += Math.max(0, b - a)) > 200000) continue;
      if (x[3] !== undefined) {
        const u = hexToUni(x[3]);
        for (let c = a; c <= b; c++) map.set(c, u.slice(0, -1) + String.fromCharCode((u.charCodeAt(u.length - 1) || 0) + c - a));
      } else {
        const l = [...x[4].matchAll(/<([0-9a-fA-F\s]*)>/g)];
        l.forEach((y, i) => map.set(a + i, hexToUni(y[1])));
      }
    }
  for (const m of between(txt, 'begincidrange', 'endcidrange'))
    for (const x of m.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\d+)/g)) {
      const a = hexToNum(x[1]),
        b = hexToNum(x[2]);
      if (b - a < 70000 && (n += b - a) < 400000) for (let c = a; c <= b; c++) cid.set(c, +x[3] + c - a);
    }
  for (const m of between(txt, 'begincidchar', 'endcidchar'))
    for (const x of m.matchAll(/<([0-9a-fA-F]+)>\s*(\d+)/g)) cid.set(hexToNum(x[1]), +x[2]);
  return { map, cid, lens };
}

const STD_ALIAS: [RegExp, string][] = [
  [/courier/i, 'Courier'],
  [/times|serif(?!.*sans)|roman/i, 'Times'],
  [/helvetica|arial|sans/i, 'Helvetica'],
];
export function stdFamily(base: string): 'Helvetica' | 'Times' | 'Courier' | undefined {
  const n = base.replace(/^[A-Z]{6}\+/, '');
  if (/^(symbol|zapfdingbats)/i.test(n)) return undefined;
  if (/^(helvetica|arial)(?!.*narrow)/i.test(n)) return 'Helvetica';
  if (/^times/i.test(n)) return 'Times';
  if (/^courier/i.test(n)) return 'Courier';
  return undefined;
}
function stdMetrics(base: string): any {
  const n = base.replace(/^[A-Z]{6}\+/, '');
  if (/^symbol/i.test(n)) return StdFont.load(FontNames.Symbol);
  if (/^zapf/i.test(n)) return StdFont.load(FontNames.ZapfDingbats);
  const fam = STD_ALIAS.find(([r]) => r.test(n))?.[1] ?? 'Helvetica';
  const b = /bold|black|heavy/i.test(n),
    i = /italic|oblique/i.test(n);
  const key =
    fam === 'Times'
      ? b && i
        ? 'TimesRomanBoldItalic'
        : b
          ? 'TimesRomanBold'
          : i
            ? 'TimesRomanItalic'
            : 'TimesRoman'
      : fam + (b ? 'Bold' : '') + (i ? 'Oblique' : '');
  return StdFont.load((FontNames as any)[key]);
}

/** character code -> glyph name, from the font file's own tables */
function postNames(b: Uint8Array): Map<number, string> {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const t = new Map<string, number>();
  for (let i = 0; i < d.getUint16(4); i++) {
    const o = 12 + i * 16;
    t.set(String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]), d.getUint32(o + 8));
  }
  const out = new Map<number, string>();
  const p = t.get('post'),
    c = t.get('cmap');
  if (p === undefined || c === undefined || d.getUint32(p) !== 0x20000) return out;
  const n = d.getUint16(p + 32);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(d.getUint16(p + 34 + i * 2));
  const names: string[] = [];
  let o = p + 34 + n * 2;
  while (names.length < n && o < b.length) {
    const l = b[o];
    names.push(latin(b.subarray(o + 1, o + 1 + l)));
    o += 1 + l;
  }
  const gn = (g: number) =>
    idx[g] >= 258 ? (names[idx[g] - 258] ?? '') : idx[g] >= 3 && idx[g] < 98 ? nameFor(String.fromCharCode(29 + idx[g])) : '';
  for (let i = 0; i < d.getUint16(c + 2); i++) {
    const o2 = c + d.getUint32(c + 8 + i * 8);
    const f = d.getUint16(o2);
    if (f === 0)
      for (let k = 0; k < 256; k++) {
        const g = b[o2 + 6 + k];
        if (g) out.set(k, gn(g));
      }
    else if (f === 6) {
      const st = d.getUint16(o2 + 6),
        ct = d.getUint16(o2 + 8);
      for (let k = 0; k < ct; k++) {
        const g = d.getUint16(o2 + 10 + k * 2);
        if (g && st + k < 256) out.set(st + k, gn(g));
      }
    }
  }
  return out;
}
export class FontInfo {
  name: string;
  subtype: string;
  bold: boolean;
  italic: boolean;
  embedded: boolean;
  private file?: PDFDict;
  private identity = false;
  private count?: number;
  composite: boolean;
  dict: PDFDict;
  private enc: string[] = [];
  private widths = new Map<number, number>();
  private dw = 1;
  private tu?: Map<number, string>;
  private cid?: Map<number, number>;
  private one = false;
  private uniTab?: Map<number, string>;
  symbolic = false;
  scale = 0.001;
  hasToUni = false;
  missingWidths = false;
  constructor(
    private ctx: PDFContext,
    dict: PDFDict,
  ) {
    this.dict = dict;
    this.subtype = nm(get(ctx, dict, 'Subtype')) ?? 'Type1';
    const base = nm(get(ctx, dict, 'BaseFont')) ?? nm(get(ctx, dict, 'Name')) ?? '';
    this.name = base.replace(/^[A-Z]{6}\+/, '');
    this.composite = this.subtype === 'Type0';
    const tus = streamBytes(get(ctx, dict, 'ToUnicode'));
    if (tus) {
      this.tu = parseCMap(latin(tus)).map;
      this.hasToUni = this.tu.size > 0;
    }
    let fd: PDFDict | undefined;
    if (this.composite) {
      const da = get(ctx, dict, 'DescendantFonts');
      const d = da instanceof PDFArray ? look(ctx, da.get(0)) : undefined;
      fd = get(ctx, d, 'FontDescriptor');
      this.dw = nu(get(ctx, d, 'DW'), 1000) / 1000;
      const e = get(ctx, dict, 'Encoding');
      const es = streamBytes(e);
      this.identity = !es && /^Identity/.test(nm(e) ?? '') && !(get(ctx, d, 'CIDToGIDMap') instanceof PDFStream);
      this.file = fd;
      if (es) {
        const c = parseCMap(latin(es));
        this.cid = c.cid;
        if (c.lens.size === 1 && c.lens.has(1)) this.one = true;
      }
      const W = get(ctx, d, 'W');
      let room = 140_000; // widths of all ranges together
      if (W instanceof PDFArray)
        for (let i = 0; i < W.size() && room > 0;) {
          tick();
          const a = nu(look(ctx, W.get(i)));
          const n = look(ctx, i + 1 < W.size() ? W.get(i + 1) : undefined);
          if (n instanceof PDFArray) {
            room -= n.size();
            for (let k = 0; k < n.size(); k++) this.widths.set(a + k, nu(look(ctx, n.get(k))) / 1000);
            i += 2;
          } else {
            const b = nu(n),
              v = nu(look(ctx, i + 2 < W.size() ? W.get(i + 2) : undefined)) / 1000;
            if (b - a < 70000 && b >= a && (room -= b - a) > 0) for (let c = a; c <= b; c++) this.widths.set(c, v);
            i += 3;
          }
        }
    } else {
      fd = get(ctx, dict, 'FontDescriptor');
      this.simple(base, fd);
    }
    const flags = nu(get(ctx, fd, 'Flags'));
    this.symbolic = !!(flags & 4);
    this.bold = /bold|black|heavy|semibold|demi/i.test(base) || !!(flags & 262144) || nu(get(ctx, fd, 'FontWeight')) >= 600;
    this.italic = /italic|oblique/i.test(base) || !!(flags & 64);
    this.embedded =
      this.subtype === 'Type3' ||
      !!(fd && (fd.get(PDFName.of('FontFile')) || fd.get(PDFName.of('FontFile2')) || fd.get(PDFName.of('FontFile3'))));
  }
  /** A sign that the font has no shape for: readers show an empty box or nothing. Only told for fonts that count their shapes. */
  shapeless(code: number): boolean {
    if (!this.composite || !this.embedded || !this.identity) return false;
    if (this.count === undefined) {
      this.count = 0;
      const b = streamBytes(get(this.ctx, this.file, 'FontFile2'));
      if (b && b.length > 12) {
        const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
        for (let i = 0, o = 12; i < v.getUint16(4) && o + 16 <= b.length; i++, o += 16)
          if (v.getUint32(o) === 0x6d617870) {
            const at = v.getUint32(o + 8);
            if (at + 6 <= b.length) this.count = v.getUint16(at + 4);
          }
      }
    }
    return code === 0 || (this.count > 0 && code >= this.count);
  }
  private simple(base: string, fd: PDFDict | undefined) {
    const ctx = this.ctx,
      d = this.dict;
    const e = get(ctx, d, 'Encoding');
    const isZapf = /zapf|dingbat/i.test(base),
      isWing = /wingding/i.test(base),
      isSym = /^([A-Z]{6}\+)?symbol/i.test(base);
    let bname = nm(e) ?? nm(get(ctx, e instanceof PDFDict ? e : undefined, 'BaseEncoding'));
    const tt = this.subtype === 'TrueType';
    const uni: string[] = new Array(256).fill('');
    for (let c = 0; c < 256; c++)
      uni[c] =
        bname === 'WinAnsiEncoding' || (!bname && tt)
          ? winUni(c)
          : bname === 'MacRomanEncoding'
            ? glyphNameToUni(mac[c])
            : isZapf
              ? (ZAPF[c] ?? '')
              : isSym && !bname
                ? (SYMB[c] ?? '')
                : isWing
                  ? (WING[c] ?? '')
                  : glyphNameToUni(std[c]);
    if (isZapf && !bname) for (const k in ZAPF) uni[+k] = ZAPF[k];
    if (e instanceof PDFDict) {
      const df = get(ctx, e, 'Differences');
      let c = 0;
      if (df instanceof PDFArray)
        for (let i = 0; i < df.size(); i++) {
          const x = look(ctx, df.get(i));
          if (x instanceof PDFNumber) c = x.asNumber();
          else if (x instanceof PDFName) {
            const g = x.decodeText();
            if (c >= 0 && c < 256) {
              uni[c] = glyphNameToUni(g) || (isZapf && /^a\d+$/.test(g) ? zapfName(g) : uni[c] && !this.hasToUni ? '' : '');
              this.enc[c] = g;
            }
            c++;
          }
        }
    }
    // subsets that name their glyphs by character number, such as MT101 for "e"
    {
      const names = this.enc.filter(Boolean);
      const p = names.map((x) => /^(MT|C|c)(\d{2,3})$/.exec(x));
      if (
        names.length >= 5 &&
        p.filter(Boolean).length === names.length &&
        new Set(p.map((x) => x![1])).size === 1 &&
        p.every((x) => +x![2] >= 32 && +x![2] < 256) &&
        p.some((x) => +x![2] >= 97 && +x![2] <= 122)
      )
        this.enc.forEach((x, c) => {
          const v = +/\d+/.exec(x)![0];
          uni[c] = winUni(v);
        });
    }
    // a cut-down symbolic font without any table of characters: ask the font file, and do not guess from 33 upwards
    if (tt && !e && !this.hasToUni && nu(get(ctx, fd, 'Flags')) & 4 && !isWing && /^[A-Z]{6}\+/.test(base)) {
      const b = streamBytes(get(ctx, fd, 'FontFile2'));
      let ok = false;
      try {
        const m = b ? postNames(b) : undefined;
        if (m?.size) {
          for (let c = 0; c < 256; c++) uni[c] = glyphNameToUni(m.get(c) ?? '');
          ok = uni.filter(Boolean).length > 0;
        }
      } catch {
        /* no names in the file */
      }
      if (!ok && nu(get(ctx, d, 'FirstChar')) >= 33 && nu(get(ctx, d, 'FirstChar')) < 36) uni.fill('');
    }
    if (isWing) for (let c = 0; c < 256; c++) uni[c] = WING[c] ?? uni[c];
    this.uniTab = new Map(uni.map((u, i) => [i, u]));
    const W = get(ctx, d, 'Widths');
    const fc = nu(get(ctx, d, 'FirstChar'));
    if (this.subtype === 'Type3') {
      const fm = get(ctx, d, 'FontMatrix');
      if (fm instanceof PDFArray) this.scale = Math.abs(nu(look(ctx, fm.get(0)), 0.001)) || 0.001;
    }
    this.dw = nu(get(ctx, fd, 'MissingWidth')) * this.scale;
    if (W instanceof PDFArray) for (let i = 0; i < W.size(); i++) this.widths.set(fc + i, nu(look(ctx, W.get(i))) * this.scale);
    else {
      this.missingWidths = true;
      const m = stdMetrics(base);
      const names: string[] = [];
      for (let c = 0; c < 256; c++)
        names[c] = this.enc[c] ?? (isSym || isZapf ? (m.CharMetrics.find((x: any) => x.C === c)?.N ?? '') : nameFor(uni[c]));
      for (let c = 0; c < 256; c++) {
        const v = m.getWidthOfGlyph(names[c]);
        this.widths.set(c, (typeof v === 'number' ? v : 250) / 1000);
      }
    }
  }
  /** each letter of the font once, however often it is painted */
  private glyphs = new Map<number, Glyph>();
  decode(b: Uint8Array): Glyph[] {
    const out: Glyph[] = [];
    const two = this.composite && !this.one;
    for (let i = 0; i + (two ? 1 : 0) < b.length; i += two ? 2 : 1) {
      const c = two ? b[i] * 256 + b[i + 1] : b[i];
      let g = this.glyphs.get(c);
      if (!g) {
        let u = this.tu?.get(c) ?? '';
        if (!two && (!u || u.charCodeAt(0) === 0)) u = this.uniTab?.get(c) ?? '';
        const cid = two && this.cid?.size ? (this.cid.get(c) ?? c) : c;
        g = { code: c, bytes: b.slice(i, i + (two ? 2 : 1)), uni: fixPua(u, this.name).slice(0, 12), w: this.widths.get(cid) ?? this.dw };
        this.glyphs.set(c, g);
      }
      out.push(g);
    }
    return out;
  }
  widthOf(c: number) {
    return this.widths.get(c) ?? this.dw;
  }
  uniOf(c: number) {
    return this.tu?.get(c) || this.uniTab?.get(c) || '';
  }
}
const byUni = new Map<string, string>();
for (const [k, v] of agl) if (!byUni.has(v) || k.length < byUni.get(v)!.length) byUni.set(v, k);
byUni.set(' ', 'space');
byUni.set('-', 'hyphen');
byUni.set('\u00a0', 'space');
byUni.set('\u00ad', 'hyphen');
export const nameFor = (u: string) => byUni.get(u) ?? '';
function zapfName(g: string) {
  const m: Record<string, string> = {
    a73: '■',
    a74: '❍',
    a71: '●',
    a75: '❏',
    a76: '❐',
    a203: '❐',
    a77: '❑',
    a204: '❑',
    a78: '❒',
    a19: '✓',
    a20: '✔',
  };
  return m[g] ?? '';
}
/** Private-use code points of Wingdings-like fonts to the sign they show */
function fixPua(u: string, font: string) {
  if (u.length !== 1) return u;
  const c = u.charCodeAt(0);
  if (c < 0xf000 || c > 0xf0ff) return u;
  const l = c - 0xf000;
  if (/wingding|opensymbol/i.test(font)) return WING[l] ?? (l >= 32 && l < 127 ? String.fromCharCode(l) : u);
  if (/symbol/i.test(font)) return l === 0xb7 ? '•' : l === 0x7f ? '□' : l >= 32 && l < 127 ? String.fromCharCode(l) : u;
  return WING[l] && l > 126 ? WING[l] : u;
}
export function latin(b: Uint8Array) {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

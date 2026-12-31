// Runs a page's content and lists what is painted on it, with positions in "view space":
// points, origin at the top left of the page as displayed, y going down.
import { PDFDocument, PDFPage, PDFDict, PDFName, PDFArray, PDFRef, PDFStream, PDFRawStream, PDFContext } from '@cantoo/pdf-lib';
import { parseContent, Op, Tok, num, nameOf } from './content';
import { Mat, Box, mul, pt, inv, boxOf, I } from './geom';
import { TooMuch, isTooMuch, spend, tick } from './budget';
import { FontInfo, Glyph, get, look, nu, nm, streamBytes } from './fonts';

export type Piece = { g: Glyph; x: number; x1: number } | { k: number };
export interface TextSeg {
  kind: 'text';
  id: number;
  ctx: number;
  op: number;
  p0: number;
  p1: number;
  text: string;
  box: Box;
  base: number;
  size: number;
  font: FontInfo;
  color: RGB;
  angle: number;
  hidden: boolean;
  type: 'text' | 'blank' | 'leader' | 'check' | 'space';
  xs: number[];
  /** later half of a mark such as [ ] that was painted in pieces */ part?: boolean;
}
export type RGB = [number, number, number];
export interface Sub {
  box: Box;
  rect: boolean;
  hline: boolean;
  vline: boolean;
  curve: boolean;
  n: number;
  round?: boolean;
  /** straight on all four sides, with rounded corners */ frame?: boolean;
}
export interface PathItem {
  kind: 'path';
  id: number;
  ctx: number;
  op: number;
  op1: number;
  box: Box;
  subs: Sub[];
  fill: boolean;
  stroke: boolean;
  color: RGB;
  scolor: RGB;
  lw: number;
  /** drawn in short strokes */ dash?: boolean;
  shading?: boolean;
}
export interface ImageItem {
  kind: 'image';
  id: number;
  ctx: number;
  op: number;
  box: Box;
  name: string;
  ref?: PDFRef;
}
export type Item = TextSeg | PathItem | ImageItem;
export interface Ctx {
  id: number;
  ops: Op[];
  bytes: Uint8Array;
  pieces: Map<number, Piece[]>;
  form?: { parent: number; op: number; dict: PDFStream; name: string };
  res: PDFDict | undefined;
  children: Map<number, number>;
  painted: Set<number>;
}
export interface PageContent {
  items: Item[];
  ctxs: Ctx[];
  w: number;
  h: number;
  view: Mat;
  unview: Mat;
  fonts: FontInfo[];
  broken: boolean;
  tooDeep: boolean;
  /** extra turn, in degrees clockwise, that makes sideways text upright */ turn: number;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const cmyk = (c: number, m: number, y: number, k: number): RGB => [
  clamp(1 - Math.min(1, c + k)),
  clamp(1 - Math.min(1, m + k)),
  clamp(1 - Math.min(1, y + k)),
];
export const lum = (c: RGB) => {
  const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};

interface GS {
  ctm: Mat;
  fill: RGB;
  stroke: RGB;
  lw: number;
  dash: boolean;
  font?: FontInfo;
  fs: number;
  tc: number;
  tw: number;
  tz: number;
  tl: number;
  tr: number;
  tm: number;
  clip?: Box;
}

const LETTER = { x0: 0, y0: 0, x1: 612, y1: 792 };
/** The part of the page that is shown. A box that makes no sense becomes a Letter page. */
export function pageBox(page: PDFPage) {
  type R = { x: number; y: number; width: number; height: number };
  const read = (f: () => R): R | undefined => {
    try {
      const r = f();
      return [r.x, r.y, r.width, r.height].every((v) => Number.isFinite(v) && Math.abs(v) < 1e5) ? r : undefined;
    } catch {
      return undefined;
    }
  };
  const mb = read(() => page.getMediaBox());
  const cb = read(() => page.getCropBox()) ?? mb;
  if (!mb || !cb) return LETTER;
  const x0 = Math.max(mb.x, cb.x);
  const y0 = Math.max(mb.y, cb.y);
  const x1 = Math.min(mb.x + mb.width, cb.x + cb.width);
  const y1 = Math.min(mb.y + mb.height, cb.y + cb.height);
  if (x1 - x0 > 1 && y1 - y0 > 1) return { x0, y0, x1, y1 };
  return mb.width > 1 && mb.height > 1 ? { x0: mb.x, y0: mb.y, x1: mb.x + mb.width, y1: mb.y + mb.height } : LETTER;
}
export function viewMatrix(page: PDFPage): { m: Mat; w: number; h: number } {
  const b = pageBox(page);
  const W = b.x1 - b.x0,
    H = b.y1 - b.y0;
  let turn = 0;
  try {
    turn = page.getRotation().angle || 0;
  } catch {
    /* not a number */
  }
  const r = (((Math.round(turn / 90) * 90) % 360) + 360) % 360;
  if (r === 90) return { m: [0, 1, 1, 0, -b.y0, -b.x0], w: H, h: W };
  if (r === 180) return { m: [-1, 0, 0, 1, b.x1, -b.y0], w: W, h: H };
  if (r === 270) return { m: [0, -1, -1, 0, b.y1, b.x1], w: H, h: W };
  return { m: [1, 0, 0, -1, -b.x0, b.y1], w: W, h: H };
}

const CHECK = /^[☐□◻◽▢❏❐❑❒⬜⬚○◯❍⚪☑☒■]$/;
export const ROUND = /^[○◯❍⚪]$/;
const PATHOPS = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're']);
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);
let gid = 0;

export function pageStreams(doc: PDFDocument, page: PDFPage): Uint8Array | undefined {
  const c = look(doc.context, page.node.get(PDFName.of('Contents')));
  const parts: Uint8Array[] = [];
  const known = new Map<any, Uint8Array | undefined>();
  let sum = 0;
  const add = (s: any) => {
    const b = known.has(s) ? known.get(s) : streamBytes(s);
    known.set(s, b);
    // the same piece named many times still has to fit
    if (b && (sum += b.length) > 64 * 1024 * 1024) throw new TooMuch('bytes');
    if (!b) return false;
    parts.push(b);
    return true;
  };
  if (c instanceof PDFArray) {
    for (let i = 0; i < c.size(); i++) {
      const s = look(doc.context, c.get(i));
      if (s instanceof PDFStream && !add(s)) return undefined;
    }
  } else if (c instanceof PDFStream) {
    if (!add(c)) return undefined;
  }
  let n = 0;
  for (const p of parts) n += p.length + 1;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
    out[o++] = 10;
  }
  return out;
}

export function readPage(doc: PDFDocument, page: PDFPage, fontCache: Map<PDFDict, FontInfo>, turned = 0): PageContent {
  let v = viewMatrix(page);
  if (turned === 90) v = { m: mul(v.m, [0, -1, 1, 0, 0, v.w]), w: v.h, h: v.w };
  else if (turned === -90) v = { m: mul(v.m, [0, 1, -1, 0, v.h, 0]), w: v.h, h: v.w };
  else if (turned) v = { m: mul(v.m, [-1, 0, 0, -1, v.w, v.h]), w: v.w, h: v.h };
  const out: PageContent = {
    items: [],
    ctxs: [],
    w: v.w,
    h: v.h,
    view: v.m,
    unview: inv(v.m),
    fonts: [],
    broken: false,
    tooDeep: false,
    turn: turned === 90 ? 270 : turned === -90 ? 90 : turned,
  };
  const bytes = pageStreams(doc, page);
  if (!bytes) {
    out.broken = true;
    return out;
  }
  let res: PDFDict | undefined;
  try {
    res = page.node.Resources();
  } catch {
    res = undefined;
  }
  run(doc.context, out, bytes, res, v.m, fontCache, 0, layersOff(doc));
  // a page whose text lies on its side is read, and shown, turned upright
  const n = new Map<number, number>();
  let all = 0;
  for (const t of out.items)
    if (t.kind === 'text' && t.type === 'text') {
      n.set(t.angle, (n.get(t.angle) ?? 0) + t.text.length);
      all += t.text.length;
    }
  const side = [90, -90, 180].find((a) => all > 40 && (n.get(a) ?? 0) > all * 0.6);
  if (side !== undefined && !turned) return readPage(doc, page, fontCache, side);
  return out;
}

/** Layers that are switched off when the file opens. What is on them is not on the page. */
const offCache = new WeakMap<PDFDocument, Set<PDFDict>>();
function layersOff(doc: PDFDocument): Set<PDFDict> {
  const known = offCache.get(doc);
  if (known) return known;
  const c = doc.context;
  const out = new Set<PDFDict>();
  const oc = get(c, doc.catalog, 'OCProperties');
  const list = (o: unknown) =>
    o instanceof PDFArray
      ? o
          .asArray()
          .map((x) => look(c, x))
          .filter((x): x is PDFDict => x instanceof PDFDict)
      : [];
  if (oc instanceof PDFDict) {
    const d = get(c, oc, 'D');
    if (nm(get(c, d, 'BaseState')) === 'OFF') list(get(c, oc, 'OCGs')).forEach((x) => out.add(x));
    list(get(c, d, 'ON')).forEach((x) => out.delete(x));
    list(get(c, d, 'OFF')).forEach((x) => out.add(x));
  }
  offCache.set(doc, out);
  return out;
}
/** Is this layer, or this group of layers, out of sight? */
function hiddenBy(pc: PDFContext, o: unknown, off: Set<PDFDict>): boolean {
  if (!(o instanceof PDFDict) || !off.size) return false;
  if (nm(get(pc, o, 'Type')) !== 'OCMD') return off.has(o);
  const g = get(pc, o, 'OCGs');
  const L = (g instanceof PDFArray ? g.asArray().map((x) => look(pc, x)) : [g]).filter((x): x is PDFDict => x instanceof PDFDict);
  if (!L.length) return false;
  const n = L.filter((x) => off.has(x)).length;
  const p = nm(get(pc, o, 'P')) ?? 'AnyOn';
  return p === 'AllOn' ? n > 0 : p === 'AnyOff' ? n === 0 : p === 'AllOff' ? n < L.length : n === L.length;
}

function run(
  pc: PDFContext,
  out: PageContent,
  bytes: Uint8Array,
  res: PDFDict | undefined,
  base: Mat,
  fc: Map<PDFDict, FontInfo>,
  depth: number,
  off: Set<PDFDict>,
  form?: Ctx['form'],
  g0?: GS,
  gone = false,
): number {
  spend('forms');
  const ops = parseContent(bytes);
  const dark: boolean[] = [];
  let hid = gone;
  const cx: Ctx = { id: out.ctxs.length, ops, bytes, pieces: new Map(), form, res, children: new Map(), painted: new Set() };
  out.ctxs.push(cx);
  let g: GS = g0
    ? { ...g0, ctm: base }
    : { ctm: base, fill: [0, 0, 0], stroke: [0, 0, 0], lw: 1, dash: false, fs: 1, tc: 0, tw: 0, tz: 1, tl: 0, tr: 0, tm: 0 };
  const stack: GS[] = [];
  let tm: Mat = I,
    tlm: Mat = I;
  let cs = '',
    CS = '';
  let subs: { ps: [number, number][]; curve: boolean; re: boolean; closed: boolean }[] = [];
  let pstart = -1;
  let cur: [number, number] = [0, 0];
  let pend = false;
  const font = (n?: string) => {
    const d = get(pc, get(pc, res, 'Font'), n ?? '');
    if (!(d instanceof PDFDict)) return undefined;
    let f = fc.get(d);
    if (!f) {
      try {
        f = new FontInfo(pc, d);
      } catch (e) {
        if (isTooMuch(e)) throw e;
        return undefined;
      }
      fc.set(d, f);
    }
    if (!out.fonts.includes(f)) out.fonts.push(f);
    return f;
  };
  const colour = (a: Tok[], space: string): RGB | undefined => {
    const n = a.filter((x) => x.t === 'num').map((x) => num(x));
    if (/lab|separation|devicen/i.test(space) && n.length === 1) return [1 - n[0], 1 - n[0], 1 - n[0]].map(clamp) as RGB;
    if (n.length === 1) return [clamp(n[0]), clamp(n[0]), clamp(n[0])];
    if (n.length === 3) return [clamp(n[0]), clamp(n[1]), clamp(n[2])];
    if (n.length === 4) return cmyk(n[0], n[1], n[2], n[3]);
    return undefined;
  };
  const spaceName = (a: Tok) => {
    const n = nameOf(a) ?? '';
    const o = get(pc, get(pc, res, 'ColorSpace'), n);
    if (o instanceof PDFArray) return nm(look(pc, o.get(0))) ?? n;
    return n;
  };
  const show = (i: number, el: Tok[]) => {
    const f = g.font;
    if (!f) return;
    const ps: Piece[] = [];
    const scale = g.fs * g.tz;
    for (const t of el) {
      if (t.t === 'num') {
        ps.push({ k: t.v });
        tm = mul([1, 0, 0, 1, (-t.v / 1000) * scale, 0], tm);
      } else if (t.t === 'str')
        for (const gl of f.decode(t.v)) {
          spend('glyphs');
          const adv = (gl.w * g.fs + g.tc + (gl.bytes.length === 1 && gl.code === 32 ? g.tw : 0)) * g.tz;
          const a = mul(tm, g.ctm);
          const p0 = pt(a, 0, 0),
            p1 = pt(a, gl.w * g.fs * g.tz, 0);
          const ang = Math.abs(a[1]) > Math.abs(a[0]) * 0.2;
          ps.push({ g: gl, x: ang ? p0[1] : p0[0], x1: ang ? p1[1] : p1[0] });
          tm = mul([1, 0, 0, 1, adv, 0], tm);
        }
    }
    cx.pieces.set(i, ps);
    cx.painted.add(i);
    split(out, cx, i, ps, g, mul(tm, g.ctm), f);
  };
  for (let i = 0; i < ops.length; i++) {
    const { op, args: a } = ops[i];
    tick();
    const had = out.items.length;
    if (op === 'BDC' || op === 'BMC') {
      dark.push(hid);
      if (op === 'BDC' && nameOf(a[0]) === 'OC') hid = hid || hiddenBy(pc, get(pc, get(pc, res, 'Properties'), nameOf(a[1]) ?? ''), off);
    } else if (op === 'EMC') hid = dark.pop() ?? gone;
    if (PATHOPS.has(op) && pstart < 0) {
      pstart = i;
      subs = [];
    }
    switch (op) {
      case 'q':
        stack.push(g);
        g = { ...g };
        if (stack.length > 2000) {
          out.tooDeep = true;
          return cx.id;
        }
        break;
      case 'Q':
        if (stack.length) g = stack.pop()!;
        break;
      case 'cm':
        g.ctm = mul([num(a[0], 1), num(a[1]), num(a[2]), num(a[3], 1), num(a[4]), num(a[5])], g.ctm);
        break;
      case 'w':
        g.lw = num(a[0]);
        break;
      case 'd':
        g.dash = a[0]?.t === 'arr' && a[0].v.some((x) => num(x) > 0);
        break;
      case 'g':
      case 'rg':
      case 'k':
        g.fill = colour(a, '') ?? g.fill;
        cs = '';
        break;
      case 'G':
      case 'RG':
      case 'K':
        g.stroke = colour(a, '') ?? g.stroke;
        CS = '';
        break;
      case 'cs':
        cs = spaceName(a[0]);
        g.fill = [0, 0, 0];
        break;
      case 'CS':
        CS = spaceName(a[0]);
        g.stroke = [0, 0, 0];
        break;
      case 'sc':
      case 'scn':
        g.fill = colour(a, cs) ?? (a.length && a[a.length - 1].t === 'name' ? [0.6, 0.6, 0.6] : g.fill);
        break;
      case 'SC':
      case 'SCN':
        g.stroke = colour(a, CS) ?? g.stroke;
        break;
      case 'gs': {
        const e = get(pc, get(pc, res, 'ExtGState'), nameOf(a[0]) ?? '');
        if (e instanceof PDFDict) {
          const f = get(pc, e, 'Font');
          if (f instanceof PDFArray) {
            const d = look(pc, f.get(0));
            if (d instanceof PDFDict) {
              let fi = fc.get(d);
              if (!fi) {
                try {
                  fi = new FontInfo(pc, d);
                  fc.set(d, fi);
                } catch {
                  /* unreadable font */
                }
              }
              if (fi) {
                g.font = fi;
                g.fs = nu(look(pc, f.get(1)), 1);
              }
            }
          }
          const l = get(pc, e, 'LW');
          if (l) g.lw = nu(l, g.lw);
        }
        break;
      }
      case 'BT':
        tm = tlm = I;
        break;
      case 'Tf':
        g.font = font(nameOf(a[0]));
        g.fs = num(a[1]);
        break;
      case 'Tc':
        g.tc = num(a[0]);
        break;
      case 'Tw':
        g.tw = num(a[0]);
        break;
      case 'Tz':
        g.tz = num(a[0], 100) / 100;
        break;
      case 'TL':
        g.tl = num(a[0]);
        break;
      case 'Ts':
        g.tr = num(a[0]);
        break;
      case 'Tr':
        g.tm = num(a[0]);
        break;
      case 'Td':
        tm = tlm = mul([1, 0, 0, 1, num(a[0]), num(a[1])], tlm);
        break;
      case 'TD':
        g.tl = -num(a[1]);
        tm = tlm = mul([1, 0, 0, 1, num(a[0]), num(a[1])], tlm);
        break;
      case 'Tm':
        tm = tlm = [num(a[0], 1), num(a[1]), num(a[2]), num(a[3], 1), num(a[4]), num(a[5])];
        break;
      case 'T*':
        tm = tlm = mul([1, 0, 0, 1, 0, -g.tl], tlm);
        break;
      case 'Tj':
        show(i, a.slice(-1));
        break;
      case 'TJ':
        show(i, a[0]?.t === 'arr' ? a[0].v : []);
        break;
      case "'":
        tm = tlm = mul([1, 0, 0, 1, 0, -g.tl], tlm);
        show(i, a.slice(-1));
        break;
      case '"':
        g.tw = num(a[0]);
        g.tc = num(a[1]);
        tm = tlm = mul([1, 0, 0, 1, 0, -g.tl], tlm);
        show(i, a.slice(-1));
        break;
      case 'm':
        cur = [num(a[0]), num(a[1])];
        subs.push({ ps: [pt(g.ctm, ...cur)], curve: false, re: false, closed: false });
        break;
      case 'l':
        cur = [num(a[0]), num(a[1])];
        (subs[subs.length - 1] ?? (subs.push({ ps: [], curve: false, re: false, closed: false }), subs[0])).ps.push(pt(g.ctm, ...cur));
        break;
      case 'c':
      case 'v':
      case 'y': {
        const s = subs[subs.length - 1];
        if (!s) break;
        s.curve = true;
        for (let k = 0; k + 1 < a.length; k += 2) s.ps.push(pt(g.ctm, num(a[k]), num(a[k + 1])));
        break;
      }
      case 'h': {
        const s = subs[subs.length - 1];
        if (s) s.closed = true;
        break;
      }
      case 're': {
        const [x, y, W, H] = [num(a[0]), num(a[1]), num(a[2]), num(a[3])];
        subs.push({
          ps: [pt(g.ctm, x, y), pt(g.ctm, x + W, y), pt(g.ctm, x + W, y + H), pt(g.ctm, x, y + H)],
          curve: false,
          re: true,
          closed: true,
        });
        break;
      }
      case 'W':
      case 'W*':
        pend = true;
        break;
      case 'sh':
      case 'Do':
      case 'BI':
        break;
      default:
    }
    if (PAINT.has(op)) {
      if (op !== 'n' && pstart >= 0 && subs.length) {
        const list: Sub[] = [];
        const sc = Math.sqrt(Math.abs(g.ctm[0] * g.ctm[3] - g.ctm[1] * g.ctm[2])) || 1;
        const st = /[SsBb]/.test(op),
          fi = /[fFBb]/.test(op);
        for (const s of subs) {
          if (!s.ps.length) continue;
          const b = boxOf(s.ps);
          const W = b.x1 - b.x0,
            H = b.y1 - b.y0;
          const ortho = s.re
            ? Math.min(Math.abs(s.ps[1][0] - s.ps[0][0]), Math.abs(s.ps[1][1] - s.ps[0][1])) < 0.6
            : !s.curve &&
              s.ps.every((p, k) => {
                const q = s.ps[(k + 1) % s.ps.length];
                return (k === s.ps.length - 1 && !s.closed && !fi) || Math.abs(p[0] - q[0]) < 0.6 || Math.abs(p[1] - q[1]) < 0.6;
              });
          const rect =
            ortho &&
            !s.curve &&
            W > 2 &&
            H > 2 &&
            (s.re || (s.ps.length >= 4 && s.ps.length <= 5 && (s.closed || fi || same(s.ps[0], s.ps[s.ps.length - 1]))));
          // a polyline that is not a simple rectangle is given as its straight parts
          if (!rect && ortho && !s.re && !s.curve && s.ps.length > 2 && st) {
            for (let k = 0; k < s.ps.length - (s.closed ? 0 : 1); k++) {
              const q = boxOf([s.ps[k], s.ps[(k + 1) % s.ps.length]]);
              const w1 = q.x1 - q.x0,
                h1 = q.y1 - q.y0;
              list.push({ box: q, rect: false, hline: h1 < 1 && w1 > 1, vline: w1 < 1 && h1 > 1, curve: false, n: 2 });
            }
            continue;
          }
          list.push({
            box: b,
            rect,
            hline: !rect && !s.curve && H <= 2.2 && W > H * 2,
            vline: !rect && !s.curve && W <= 2.2 && H > W * 2,
            curve: s.curve,
            n: s.ps.length,
            frame: s.curve && W > 8 && H > 8 && framed(s.ps, b),
            round:
              s.curve &&
              Math.abs(W - H) < 3 &&
              !(W > 8 && H > 8 && framed(s.ps, b)) &&
              Math.min(
                ...s.ps.map((q) => Math.min(...[b.x0, b.x1].flatMap((X) => [b.y0, b.y1].map((Y) => Math.hypot(q[0] - X, q[1] - Y))))),
              ) >
                0.165 * Math.min(W, H),
          });
        }
        if (list.length) {
          const bb = list
            .map((x) => x.box)
            .reduce((p, q) => ({ x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1) }));
          out.items.push({
            kind: 'path',
            id: gid++,
            ctx: cx.id,
            op: pstart,
            op1: i,
            box: bb,
            subs: list,
            fill: fi,
            stroke: st,
            color: g.fill,
            scolor: g.stroke,
            lw: g.lw * sc,
            dash: st && !fi && g.dash,
          });
          cx.painted.add(i);
        }
      }
      pstart = -1;
      subs = [];
      pend = false;
    } else if (op === 'BI') {
      out.items.push({
        kind: 'image',
        id: gid++,
        ctx: cx.id,
        op: i,
        box: boxOf([pt(g.ctm, 0, 0), pt(g.ctm, 1, 1), pt(g.ctm, 1, 0), pt(g.ctm, 0, 1)]),
        name: 'inline',
      });
      cx.painted.add(i);
    } else if (op === 'sh') {
      out.items.push({
        kind: 'path',
        id: gid++,
        ctx: cx.id,
        op: i,
        op1: i,
        box: { x0: 0, y0: 0, x1: out.w, y1: out.h },
        subs: [],
        fill: true,
        stroke: false,
        color: [0.9, 0.9, 0.9],
        scolor: g.stroke,
        lw: 0,
        shading: true,
      });
      cx.painted.add(i);
    } else if (op === 'Do') {
      const n = nameOf(a[0]) ?? '';
      const xd = get(pc, res, 'XObject');
      const ref = xd instanceof PDFDict ? xd.get(PDFName.of(n)) : undefined;
      const xo = look(pc, ref);
      if (!(xo instanceof PDFStream)) continue;
      const st = nm(get(pc, xo.dict, 'Subtype'));
      if (st === 'Image' && hiddenBy(pc, get(pc, xo.dict, 'OC'), off)) continue;
      if (st === 'Image') {
        out.items.push({
          kind: 'image',
          id: gid++,
          ctx: cx.id,
          op: i,
          box: boxOf([pt(g.ctm, 0, 0), pt(g.ctm, 1, 1), pt(g.ctm, 1, 0), pt(g.ctm, 0, 1)]),
          name: n,
          ref: ref instanceof PDFRef ? ref : undefined,
        });
        cx.painted.add(i);
      } else if (st === 'Form') {
        if (depth > 12 || out.ctxs.length > 3000) {
          out.tooDeep = true;
          continue;
        }
        const b = streamBytes(xo);
        if (!b) {
          out.broken = true;
          continue;
        }
        const mx = get(pc, xo.dict, 'Matrix');
        const M: Mat = mx instanceof PDFArray && mx.size() === 6 ? ([0, 1, 2, 3, 4, 5].map((k) => nu(look(pc, mx.get(k)))) as Mat) : I;
        const r2 = get(pc, xo.dict, 'Resources');
        const id = run(
          pc,
          out,
          b,
          r2 instanceof PDFDict ? r2 : res,
          mul(M, g.ctm),
          fc,
          depth + 1,
          off,
          { parent: cx.id, op: i, dict: xo, name: n },
          g,
          hid || hiddenBy(pc, get(pc, xo.dict, 'OC'), off),
        );
        cx.children.set(i, id);
      }
    }
    // what a switched-off layer paints is not on the page
    if (hid && out.items.length > had) out.items.length = had;
    else spend('items', out.items.length - had);
  }
  void pend;
  void nu;
  return cx.id;
}
const framed = (ps: [number, number][], b: Box) => {
  const t = [0, 0, 0, 0];
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i],
      q = ps[(i + 1) % ps.length];
    const dx = Math.abs(p[0] - q[0]),
      dy = Math.abs(p[1] - q[1]);
    if (dy < 0.3) {
      if (Math.abs(p[1] - b.y0) < 0.5) t[0] += dx;
      if (Math.abs(p[1] - b.y1) < 0.5) t[1] += dx;
    }
    if (dx < 0.3) {
      if (Math.abs(p[0] - b.x0) < 0.5) t[2] += dy;
      if (Math.abs(p[0] - b.x1) < 0.5) t[3] += dy;
    }
  }
  return t[0] > (b.x1 - b.x0) * 0.58 && t[1] > (b.x1 - b.x0) * 0.58 && t[2] > (b.y1 - b.y0) * 0.58 && t[3] > (b.y1 - b.y0) * 0.58;
};
const same = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;

/** Cuts a segment before glyph `at`. The second half gets a new id and goes right behind the first. */
export function cutSeg(pc: PageContent, t: TextSeg, at: number): TextSeg {
  const ps = pc.ctxs[t.ctx].pieces.get(t.op)!;
  const g: number[] = [];
  for (let i = t.p0; i < t.p1; i++) if ('g' in ps[i]) g.push(i);
  const P = ps[g[at]] as { g: Glyph; x: number; x1: number };
  const uni = (a: number, b: number) =>
    g
      .slice(a, b)
      .map((i) => (ps[i] as any).g.uni)
      .join('');
  const r: TextSeg = { ...t, id: gid++, p0: g[at], text: uni(at, g.length), xs: t.xs.slice(at), box: { ...t.box, x0: P.x } };
  const end = (ps[g[at - 1]] as any).x1;
  t.text = uni(0, at);
  t.p1 = g[at];
  t.xs = t.xs.slice(0, at);
  t.box = { ...t.box, x1: Math.max(end, t.box.x0) };
  for (const z of [t, r]) if (z.type === 'text' && !z.text.trim()) z.type = 'space';
  pc.items.splice(pc.items.indexOf(t) + 1, 0, r);
  return r;
}
/** Finds blanks, leaders and "[ ]" marks that were painted in several pieces along one line. */
export function joinMarks(pc: PageContent, line: TextSeg[]) {
  type E = { t: TextSeg; k: number; u: string; x: number; x1: number };
  const e: E[] = [];
  const push = (t: TextSeg) => {
    const ps = pc.ctxs[t.ctx].pieces.get(t.op);
    if (!ps) return;
    let k = 0;
    for (let i = t.p0; i < t.p1; i++) {
      const p = ps[i];
      if ('g' in p) {
        const u = p.g.uni;
        e.push({ t, k: k++, u: u.length === 1 ? u : u ? '\ufffe' : '\uffff', x: p.x, x1: p.x1 });
      }
    }
  };
  const ls = line.filter((t) => t.angle === 0).sort((a, b) => a.box.x0 - b.box.x0);
  ls.forEach(push);
  if (ls.length < 2) return;
  let s = '';
  const at: number[] = [];
  e.forEach((q, i) => {
    const p = e[i - 1];
    if (p && q.x - p.x1 > q.t.size * 0.9) {
      s += '\u2003';
      at.push(-1);
    }
    s += q.u;
    at.push(i);
  });
  const act: { a: number; b: number; type: TextSeg['type'] }[] = [];
  const find = (re: RegExp, type: TextSeg['type']) => {
    for (const m of s.matchAll(re)) {
      const ix = at.slice(m.index!, m.index! + m[0].length).filter((v) => v >= 0);
      if (!ix.length) continue;
      const a = ix[0],
        b = ix[ix.length - 1] + 1;
      const ts = new Set(e.slice(a, b).map((q) => q.t));
      if ([...ts].every((t) => t.type === type)) continue;
      if (act.some((z) => a < z.b && b > z.a)) continue;
      act.push({ a, b, type });
    }
  };
  find(/\[[ \u00a0\u2003]{0,5}\]/g, 'check');
  find(/\([ \u00a0]{1,4}\)(?=[\s\u2003]*[^\W\d_])/g, 'check');
  find(/_(?:[ \u00a0]?_)+/g, 'blank');
  find(/\.(?: ?\.){5,}/g, 'leader');
  for (const z of act.sort((p, q) => q.a - p.a)) {
    const own = e.slice(z.a, z.b);
    const res: TextSeg[] = [];
    for (const t of [...new Set(own.map((q) => q.t))]) {
      const ks = own.filter((q) => q.t === t).map((q) => q.k);
      const last = ks[ks.length - 1];
      let cur = t;
      const n = e.filter((q) => q.t === t).length;
      if (last + 1 < n) {
        const r = cutSeg(pc, cur, last + 1);
        e.forEach((q) => {
          if (q.t === t && q.k > last) {
            q.t = r;
            q.k -= last + 1;
          }
        });
      }
      if (ks[0] > 0) {
        const k0 = ks[0];
        const r = cutSeg(pc, cur, k0);
        e.forEach((q) => {
          if (q.t === t && q.k >= k0) {
            q.t = r;
            q.k -= k0;
          }
        });
        cur = r;
      }
      cur.type = z.type;
      res.push(cur);
    }
    if (z.type === 'check' && res.length > 1) {
      const f = res[0];
      f.box = { ...f.box, x1: Math.max(...res.map((r) => r.box.x1)) };
      f.text = '[ ]';
      res.slice(1).forEach((r) => {
        r.part = true;
      });
    }
  }
}

/** Cuts one show operator into segments: words that belong together, runs of underscores, dot leaders, tick boxes. */
function split(out: PageContent, cx: Ctx, op: number, ps: Piece[], g: GS, end: Mat, f: FontInfo) {
  const size = Math.max(0.1, Math.hypot(end[2], end[3]) * g.fs);
  const ang = Math.atan2(end[1], end[0]);
  const rot = Math.abs(end[1]) > Math.abs(end[0]) * 0.2;
  const flip = !rot && end[0] < 0;
  const gl: number[] = [];
  ps.forEach((p, i) => {
    if ('g' in p) gl.push(i);
  });
  if (!gl.length) return;
  const G = (k: number) => ps[gl[k]] as { g: Glyph; x: number; x1: number };
  const U = (k: number) => G(k).g.uni;
  const kind = new Array(gl.length).fill('text') as TextSeg['type'][];
  const s = gl
    .map((_, k) => {
      const u = U(k);
      return u.length === 1 ? u : u.length === 0 ? '\uffff' : u.length > 1 ? '\ufffe' : u;
    })
    .join('');
  const mark = (re: RegExp, t: TextSeg['type'], grp = 0) => {
    for (const m of s.matchAll(re)) {
      const st = m.index! + (grp ? m[0].indexOf(m[grp]) : 0);
      const len = (grp ? m[grp] : m[0]).length;
      for (let k = st; k < st + len; k++) kind[k] = t;
    }
  };
  mark(/ {4,}|\u00a0{4,}|[ \u00a0]{5,}/g, 'space');
  mark(/_(?:[ \u00a0]?_){2,}|_{2,}/g, 'blank');
  mark(/\.(?: ?\.){5,}|…{2,}|(?:· ?){6,}/g, 'leader');
  mark(/\[[ \u00a0]{0,5}\]/g, 'check');
  mark(/\([ \u00a0]{1,4}\)(?=\s*[^\W\d_])/g, 'check');
  for (let k = 0; k < gl.length; k++) if (CHECK.test(U(k)) && !(k && CHECK.test(U(k - 1)) && kind[k - 1] !== 'check')) kind[k] = 'check';
  const em = size;
  let a = 0;
  const flush = (b: number) => {
    if (b <= a) return;
    let i0 = a,
      i1 = b;
    const t = kind[a];
    let txt = '';
    for (let k = i0; k < i1; k++) txt += U(k);
    const xs = [];
    for (let k = i0; k < i1; k++) xs.push(G(k).x);
    const xa = Math.min(G(i0).x, G(i0).x1),
      xb = Math.max(...Array.from({ length: i1 - i0 }, (_, k) => Math.max(G(i0 + k).x, G(i0 + k).x1)));
    const y = rot ? end[4] : end[5] - 0;
    const p0 = i0 === 0 ? 0 : gl[i0],
      p1 = i1 === gl.length ? ps.length : gl[i1];
    const rise = g.tr * Math.hypot(end[2], end[3]);
    const base = y - rise;
    const up = size * 0.78,
      dn = size * 0.22;
    const box: Box = rot
      ? { x0: base - (ang < 0 ? up : dn), x1: base + (ang < 0 ? dn : up), y0: Math.min(xa, xb), y1: Math.max(xa, xb) }
      : { x0: xa, x1: xb, y0: base - up, y1: base + dn };
    out.items.push({
      kind: 'text',
      id: gid++,
      ctx: cx.id,
      op,
      p0,
      p1,
      text: txt,
      box,
      base,
      size,
      font: f,
      color: g.tm === 1 || g.tm === 5 ? g.stroke : g.fill,
      angle: rot ? (ang < 0 ? -90 : 90) : flip ? 180 : 0,
      hidden: g.tm === 3 || g.tm === 7,
      type: !txt.trim() ? 'space' : t,
      xs,
    });
    a = b;
  };
  for (let k = 1; k < gl.length; k++) {
    const gap = Math.abs(G(k).x - G(k - 1).x1);
    const back = !rot && !flip && G(k).x < G(k - 1).x - em;
    if (kind[k] !== kind[k - 1] || (kind[k] === 'check' && CHECK.test(U(k))) || (gap > em * 1.1 && gap > 5) || back) flush(k);
  }
  flush(gl.length);
}

/** Pages whose words were turned into outlines: letters for the eye, nothing for a screen reader. */
export function drawnWords(p: PageContent): boolean {
  let chars = 0,
    shapes = 0;
  for (const x of p.items) {
    if (x.kind === 'text' && !x.hidden) chars += x.text.trim().length;
    if (x.kind === 'path' && x.fill)
      for (const q of x.subs) {
        const w = q.box.x1 - q.box.x0,
          h = q.box.y1 - q.box.y0;
        if (q.curve && !q.round && !q.frame && h > 2 && h < 30 && w < 30) shapes++;
      }
  }
  return shapes > 200 && shapes > chars * 0.8;
}

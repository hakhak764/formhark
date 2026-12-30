// Content-stream tokenizer. Every operator keeps its byte range so untouched parts are copied as they are.
import { spend, tick } from './budget';
export type Tok =
  | { t: 'num'; v: number }
  | { t: 'name'; v: string }
  | { t: 'str'; v: Uint8Array }
  | { t: 'arr'; v: Tok[] }
  | { t: 'dict'; v: Map<string, Tok> }
  | { t: 'kw'; v: string };

export interface Op {
  op: string;
  args: Tok[];
  start: number;
  end: number;
  inlineDict?: Map<string, Tok>;
}

const WS = new Uint8Array(256);
[0, 9, 10, 12, 13, 32].forEach((c) => (WS[c] = 1));
const DELIM = new Uint8Array(256);
'()<>[]{}/%'.split('').forEach((c) => (DELIM[c.charCodeAt(0)] = 1));
const hexv = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
const MAX_DEPTH = 64;

class Lexer {
  p = 0;
  constructor(public b: Uint8Array) {}
  skip() {
    const b = this.b;
    for (;;) {
      while (this.p < b.length && WS[b[this.p]]) this.p++;
      if (b[this.p] === 37) {
        while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++;
      } else return;
    }
  }
  regular(): string {
    const s = this.p;
    const b = this.b;
    while (this.p < b.length && !WS[b[this.p]] && !DELIM[b[this.p]]) this.p++;
    let r = '';
    for (let i = s; i < this.p; i++) r += String.fromCharCode(b[i]);
    return r;
  }
  name(): string {
    this.p++;
    const raw = this.regular();
    return raw.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  str(): Uint8Array {
    const b = this.b;
    const out: number[] = [];
    let depth = 1;
    this.p++;
    while (this.p < b.length) {
      let c = b[this.p++];
      if (c === 40) {
        depth++;
        out.push(c);
      } else if (c === 41) {
        if (--depth === 0) break;
        out.push(c);
      } else if (c === 92) {
        c = b[this.p++];
        if (c === undefined) break;
        if (c === 110) out.push(10);
        else if (c === 114) out.push(13);
        else if (c === 116) out.push(9);
        else if (c === 98) out.push(8);
        else if (c === 102) out.push(12);
        else if (c === 13) {
          if (b[this.p] === 10) this.p++;
        } else if (c === 10) {
          /* line continuation */
        } else if (c >= 48 && c <= 55) {
          let v = c - 48;
          for (let k = 0; k < 2 && b[this.p] >= 48 && b[this.p] <= 55; k++) v = v * 8 + b[this.p++] - 48;
          out.push(v & 255);
        } else out.push(c);
      } else if (c === 13) {
        if (b[this.p] === 10) this.p++;
        out.push(10);
      } else out.push(c);
    }
    return Uint8Array.from(out);
  }
  hex(): Uint8Array {
    const b = this.b;
    const n: number[] = [];
    this.p++;
    while (this.p < b.length && b[this.p] !== 62) {
      const v = hexv(b[this.p++]);
      if (v >= 0) n.push(v);
    }
    this.p++;
    if (n.length % 2) n.push(0);
    const out = new Uint8Array(n.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = n[2 * i] * 16 + n[2 * i + 1];
    return out;
  }
  /** Returns an operand, or an operator name as {op}. undefined at the end. */
  next(depth = 0): Tok | { op: string } | undefined {
    this.skip();
    const b = this.b;
    if (this.p >= b.length) return undefined;
    const c = b[this.p];
    if (c === 47) return { t: 'name', v: this.name() };
    if (c === 40) return { t: 'str', v: this.str() };
    if (c === 60) {
      if (b[this.p + 1] === 60) {
        this.p += 2;
        const m = new Map<string, Tok>();
        if (depth > MAX_DEPTH) return { t: 'dict', v: m };
        for (;;) {
          this.skip();
          if (this.p >= b.length) break;
          if (b[this.p] === 62 && b[this.p + 1] === 62) {
            this.p += 2;
            break;
          }
          if (b[this.p] !== 47) {
            const x = this.next(depth + 1);
            if (x === undefined) break;
            continue;
          }
          const k = this.name();
          const v = this.next(depth + 1);
          if (v === undefined) break;
          if ('t' in v) m.set(k, v);
        }
        return { t: 'dict', v: m };
      }
      return { t: 'str', v: this.hex() };
    }
    if (c === 91) {
      this.p++;
      const a: Tok[] = [];
      if (depth > MAX_DEPTH) return { t: 'arr', v: a };
      for (;;) {
        this.skip();
        if (this.p >= b.length) break;
        if (b[this.p] === 93) {
          this.p++;
          break;
        }
        const v = this.next(depth + 1);
        if (v === undefined) break;
        if ('t' in v) a.push(v);
      }
      return { t: 'arr', v: a };
    }
    if (DELIM[c]) {
      this.p++;
      return this.next(depth);
    }
    const w = this.regular();
    if (/^[+-]*\d*\.?\d*(-\d*)?$/.test(w) && /\d/.test(w)) {
      let v = parseFloat(w);
      if (!isFinite(v)) v = parseFloat(w.replace(/^[+-]+/, '-')) || 0;
      return { t: 'num', v };
    }
    if (w === 'true' || w === 'false' || w === 'null') return { t: 'kw', v: w };
    return { op: w };
  }
}

export function parseContent(b: Uint8Array): Op[] {
  const lx = new Lexer(b);
  const ops: Op[] = [];
  let args: Tok[] = [];
  let start = -1;
  let n = 0;
  for (;;) {
    lx.skip();
    const s = lx.p;
    const x = lx.next();
    if (x === undefined) break;
    if ((++n & 1023) === 0) {
      spend('ops', 1024);
      tick();
    }
    if (start < 0) start = s;
    if ('t' in x) {
      args.push(x);
      if (args.length > 2000) args = args.slice(-100);
      continue;
    }
    if (x.op === 'BI') {
      const m = new Map<string, Tok>();
      for (;;) {
        lx.skip();
        if (lx.p >= b.length) break;
        if (b[lx.p] === 47) {
          const k = lx.name();
          const v = lx.next();
          if (v && 't' in v) m.set(k, v);
        } else {
          const y = lx.next();
          if (!y || ('op' in y && y.op === 'ID')) break;
        }
      }
      lx.p++; // the single white space after ID
      let q = lx.p;
      for (; q < b.length; q++) {
        if (b[q] === 69 && b[q + 1] === 73 && WS[b[q - 1]] && (q + 2 >= b.length || WS[b[q + 2]])) {
          // the bytes after EI must look like content, not image data
          let ok = true;
          for (let k = q + 2; k < Math.min(q + 12, b.length); k++) if (b[k] > 127 || (b[k] < 32 && !WS[b[k]])) ok = false;
          if (ok) break;
        }
      }
      lx.p = Math.min(q + 2, b.length);
      ops.push({ op: 'BI', args: [], start, end: lx.p, inlineDict: m });
    } else ops.push({ op: x.op, args, start, end: lx.p });
    args = [];
    start = -1;
  }
  return ops;
}

export const num = (t: Tok | undefined, d = 0) => (t && t.t === 'num' ? t.v : d);
export const nameOf = (t: Tok | undefined) => (t && t.t === 'name' ? t.v : undefined);

export function hexStr(b: Uint8Array): string {
  let s = '<';
  for (const c of b) s += (c < 16 ? '0' : '') + c.toString(16);
  return s + '>';
}
export function fmt(n: number): string {
  const r = Math.round(n * 10000) / 10000;
  return Object.is(r, -0) ? '0' : String(r).includes('e') ? r.toFixed(4) : String(r);
}

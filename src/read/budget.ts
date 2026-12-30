// How much one file may cost. A PDF of a few kilobytes can unpack to gigabytes or ask for work without end,
// by accident or on purpose. Everything that grows with the file is counted here, once for the whole file.

/** Thrown when a file asks for more than a form can need. */
export class TooMuch extends Error {
  constructor(public what: string) {
    super(`Too much: ${what}`);
  }
}
export const LIMITS = {
  /** unpacked bytes */ bytes: 260 * 1024 * 1024,
  /** drawing commands */ ops: 5_000_000,
  /** pieces of text, lines and pictures */ items: 260_000,
  /** letters */ glyphs: 4_000_000,
  /** drawings inside drawings, each use counted */ forms: 6_000,
  /** milliseconds */ time: 60_000,
};
type Kind = keyof typeof LIMITS;
let used: Record<Kind, number>;
let until = Infinity;
let turn = 0;
const zero = () => ({ bytes: 0, ops: 0, items: 0, glyphs: 0, forms: 0, time: 0 });
used = zero();

/** Starts a fresh account. Call it once for each file. */
export function startBudget(ms = LIMITS.time) {
  used = zero();
  until = Date.now() + ms;
  turn = 0;
}
export function spend(k: Kind, n = 1) {
  if ((used[k] += n) > LIMITS[k]) throw new TooMuch(k);
}
/** Room that is left, to stop a decoder before it has filled the memory. */
export const left = (k: Kind) => Math.max(0, LIMITS[k] - used[k]);
/** Call it in loops: looks at the clock now and then. */
export function tick() {
  if ((++turn & 255) === 0 && Date.now() > until) throw new TooMuch('time');
}
export const isTooMuch = (e: unknown): e is TooMuch =>
  e instanceof TooMuch || (e instanceof RangeError && /memory|array length|call stack|string length/i.test(e.message));

const D0 = 48;
const digit = (c: number) => c >= D0 && c <= D0 + 9;
/**
 * Looks at the raw bytes before the parser does. The parser reads some broken files again and again
 * from every position, so those are turned away here.
 */
export function prescan(b: Uint8Array) {
  const n = b.length;
  let run = 0,
    objs = 0,
    ends = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (digit(c)) {
      if (++run > 3000) throw new TooMuch('digits');
      continue;
    }
    run = 0;
    if (c === 111 && b[i + 1] === 98 && b[i + 2] === 106) {
      // "obj" or "endobj"
      if (b[i - 1] === 100 && b[i - 2] === 110 && b[i - 3] === 101) ends++;
      else if (b[i - 1] === 32 && digit(b[i - 2])) objs++;
      i += 2;
    } else if (c === 47 && b[i + 1] === 73 && b[i + 2] === 110 && b[i + 3] === 100 && b[i + 4] === 101 && b[i + 5] === 120) {
      // "/Index [first count …]" of a cross-reference stream
      let j = i + 6;
      while (j < n && b[j] !== 91 && j < i + 20) j++;
      const v: number[] = [];
      let x = -1;
      for (j++; j < n && b[j] !== 93 && v.length < 20_000; j++) {
        if (digit(b[j])) x = (x < 0 ? 0 : x) * 10 + b[j] - D0;
        else if (x >= 0) {
          v.push(x);
          x = -1;
        }
      }
      if (x >= 0) v.push(x);
      let sum = 0;
      for (let k = 1; k < v.length; k += 2) sum += v[k];
      if (sum > Math.max(200_000, n * 12)) throw new TooMuch('entries');
      i = j;
    }
  }
  if (objs > 400 && ends < objs * 0.6) throw new TooMuch('objects without an end');
}

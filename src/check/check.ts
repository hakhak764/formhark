// Checks a PDF form for barriers that a program can find, and says what each one means for the person filling it in.
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFStream } from '@cantoo/pdf-lib';
import { get, look, nm, nu, streamBytes } from '../read/fonts';
import { listWidgets, rectOf, str, goodName, RawWidget } from '../read/forms';
import { readPage, PageContent, TextSeg, drawnWords } from '../read/interpret';
import type { FontInfo } from '../read/fonts';
import { Tree, TagNode, readTags, eachTag } from '../read/tags';
import { area, Box, cx, cy, overlapX } from '../read/geom';
import { speak, Spoken } from './speak';
import { activity, unseen } from './active';
import { startBudget, prescan, isTooMuch } from '../read/budget';

export type Status = 'ok' | 'problem' | 'look';
export interface Finding {
  id: string;
  status: Status;
  title: string;
  /** what it means for a person who uses a screen reader or only a keyboard */
  meaning: string;
  /** the requirement behind it */
  rule: string;
  pages?: number[];
  examples?: string[];
}
export interface CheckResult {
  name: string;
  pages: number;
  fields: number;
  problems: number;
  verdict: string;
  verdictKind: 'blocked' | 'barriers' | 'clean' | 'unreadable';
  findings: Finding[];
  spoken: Spoken[];
  /** what the file says about itself */
  title?: string;
  lang?: string;
  /** no barrier for a reader, but against the letter of PDF/UA: the mark of the standard is not for this file */
  strict: boolean;
}

/** a letter that can be said; some programs write zeros where they know none */
const SAYS = /[^\0\ufeff\ufffe\ufffd]/;

/** What no program can decide. Shown under every result. */
export const HUMAN_CHECKS = [
  'Read the list of what a screen reader says from top to bottom. The order has to make sense without seeing the page.',
  'Compare the name of every field with the question printed next to it.',
  'Read the description of every picture. It has to say what the picture tells the reader.',
  'Fill in the form with the keyboard only: Tab to move, Space to check a box, no mouse.',
  'Look at the contrast of text and background, and make sure that no instruction depends on color alone.',
  'If you can, ask a person who uses a screen reader to fill it in once.',
];

const s = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const few = (a: string[], n = 4) => [...new Set(a.filter(Boolean))].slice(0, n);
const pagesOf = (a: number[]) => [...new Set(a)].sort((x, y) => x - y);

function xmp(pdf: PDFDocument): string {
  try {
    const m = get(pdf.context, pdf.catalog, 'Metadata');
    const b = m instanceof PDFStream ? streamBytes(m) : undefined;
    return b ? new TextDecoder().decode(b.subarray(0, 1_000_000)) : '';
  } catch {
    return '';
  }
}
function xmpTitle(x: string): string {
  const a = x.indexOf('<dc:title');
  const z = a < 0 ? -1 : x.indexOf('</dc:title>', a);
  if (z < 0) return '';
  const t = x.slice(a, Math.min(z, a + 4000));
  return t
    .slice(t.indexOf('>') + 1)
    .split('<')
    .map((p, i) => (i ? p.slice(p.indexOf('>') + 1) : p))
    .join('')
    .trim();
}

export async function openForCheck(
  bytes: Uint8Array,
): Promise<{ pdf?: PDFDocument; locked: boolean; restricted: boolean; error?: string }> {
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  if (!head.includes('%PDF')) return { locked: false, restricted: false, error: 'This is not a PDF file.' };
  startBudget();
  prescan(bytes);
  const open = (o: object) => PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false, ...o });
  try {
    return { pdf: await open({}), locked: false, restricted: false };
  } catch (e) {
    if (isTooMuch(e)) throw e;
    if (!/encrypt/i.test(String((e as Error)?.message)))
      return { locked: false, restricted: false, error: 'This PDF is damaged and could not be read.' };
  }
  try {
    return { pdf: await open({ password: '' }), locked: false, restricted: true };
  } catch {
    return { locked: true, restricted: true };
  }
}

const MAX_PAGES = 200;

export interface CheckOptions {
  /** blanks that a closer look found on the page, when the caller has one */
  places?: { page: number; box: Box }[];
}

const unreadable = (name: string, title: string, meaning: string): CheckResult => ({
  name,
  pages: 0,
  fields: 0,
  problems: 1,
  verdict: title,
  verdictKind: 'unreadable',
  strict: true,
  spoken: [],
  findings: [{ id: 'open', status: 'problem', title, meaning, rule: '' }],
});

export async function checkPdf(bytes: Uint8Array, name = 'form.pdf', opt: CheckOptions = {}): Promise<CheckResult> {
  try {
    return await check(bytes, name, opt);
  } catch (e) {
    if (isTooMuch(e))
      return unreadable(
        name,
        'This file is too large or too complicated for a form.',
        'Split it into smaller parts, or save a new copy from a PDF reader and check that one.',
      );
    // files can be broken in more ways than anyone can list
    return unreadable(
      name,
      'This PDF is built in a way that the program cannot follow.',
      'Open the file in a PDF reader. If it opens there, save it again under a new name and check the new copy.',
    );
  }
}
async function check(bytes: Uint8Array, name: string, opt: CheckOptions): Promise<CheckResult> {
  const o = await openForCheck(bytes);
  if (o.locked)
    return unreadable(name, 'This PDF asks for a password before it opens.', 'Save a copy without the password, then check that copy.');
  if (!o.pdf)
    return unreadable(
      name,
      o.error!,
      'Open the file in a PDF reader. If it opens there, save it again under a new name and check the new copy.',
    );
  const pdf = o.pdf;
  const ctx = pdf.context;
  let count = 0;
  try {
    count = pdf.getPageCount();
  } catch {
    count = 0;
  }
  if (!count) return unreadable(name, 'This PDF has no pages that can be read.', 'Export the form again from the program that made it.');
  if (count > MAX_PAGES)
    return unreadable(name, `This PDF has ${count} pages. The limit is ${MAX_PAGES}.`, 'Split the file, then check the parts.');
  const fonts = new Map<PDFDict, FontInfo>();
  const contents = pdf.getPages().map((p) => readPage(pdf, p, fonts));
  const widgets = listWidgets(pdf);
  const live = widgets.filter((w) => !w.push);
  const tree = readTags(pdf, contents);
  const marked = String(get(ctx, get(ctx, pdf.catalog, 'MarkInfo'), 'Marked')) === 'true';
  const tagged = !!tree && marked && tree.count > 1;
  const f: Finding[] = [];
  const add = (id: string, status: Status, title: string, meaning: string, rule: string, more: Partial<Finding> = {}) =>
    f.push({ id, status, title, meaning, rule, ...more });

  /* can it be filled in at all */
  const blanks = opt.places?.length;
  const looks = blanks ?? blanksSeen(contents);
  const rects = live.map((w) => ({ page: w.page, box: rectOf(pdf, w.widget, contents[w.page].view) }));
  const loose0 = live.length ? blanksLeft(contents, [...rects, ...(opt.places ?? [])]) : [];
  const dim = contents.map((p, i) => (p.broken ? i : -1)).filter((i) => i >= 0);
  if (dim.length)
    add(
      'broken',
      'problem',
      `The content of ${s(dim.length, 'page')} could not be read.`,
      'Nobody can say what is on it. Export the form again from the program that made it.',
      'WCAG 1.3.1 · PDF/UA-1 7.1',
      { pages: dim },
    );
  if (!live.length && looks >= 4) {
    add(
      'fields',
      'problem',
      blanks !== undefined
        ? `The form has ${s(looks, 'blank')} on paper and no field to type in.`
        : 'This looks like a form, but it has no field to type in.',
      'A person who cannot use a pen has no way to fill it in.',
      '',
    );
  } else if (live.length && blanks) {
    // many missing: the form cannot be completed. A few: they may be lines that nobody has to fill in
    const much = blanks >= 4 && blanks > live.length * 0.2;
    add(
      'fields',
      much ? 'problem' : 'look',
      much
        ? `${s(blanks, 'blank')} on the page ${blanks === 1 ? 'has' : 'have'} no field.`
        : `${s(blanks, 'place')} ${blanks === 1 ? 'looks' : 'look'} like a blank and ${blanks === 1 ? 'has' : 'have'} no field.`,
      much
        ? `${s(live.length, 'field')} can be filled in, the others cannot.`
        : 'Look at each one. If a person has to write there, it needs a field.',
      '',
      { pages: pagesOf(opt.places!.map((p) => p.page)) },
    );
  } else if (live.length) {
    add(
      'fields',
      'ok',
      `${s(live.length, 'field')} can be filled in on screen.`,
      loose0.length ? 'These can be filled in without a pen.' : 'The form can be completed without a pen.',
      'WCAG 2.1.1, 4.1.2',
    );
    if (loose0.length)
      add(
        'loose',
        loose0.length >= 4 && loose0.length > live.length * 0.2 ? 'problem' : 'look',
        `${s(loose0.length, 'line or box', 'lines or boxes')} without a field may be ${loose0.length === 1 ? 'a blank' : 'blanks'}.`,
        'Look at each one. If a person has to write there, it needs a field.',
        '',
        { pages: pagesOf(loose0.map((p) => p.page)) },
      );
  } else {
    add(
      'fields',
      'look',
      'This PDF has no form fields.',
      'That is fine for a document that only has to be read. If it is a form, it needs fields.',
      'WCAG 4.1.2',
    );
  }

  /* fields on top of printed words */
  const over = live
    .map((w, i) => ({ w, b: rects[i].box }))
    .filter(({ w, b }) => b && !w.noview && w.type !== 'checkbox' && w.type !== 'radio');
  const lying: { page: number; text: string; deep: boolean }[] = [];
  for (const { w, b } of over) {
    if (!b) continue;
    const H = b.y1 - b.y0;
    for (const t of contents[w.page].items) {
      if (t.kind !== 'text' || t.type !== 'text' || t.hidden || Math.abs(t.angle) > 1 || !/\p{L}{3}/u.test(t.text)) continue;
      const x = Math.min(b.x1, t.box.x1) - Math.max(b.x0, t.box.x0);
      const m = (t.base + (t.base - t.size * 0.7)) / 2;
      if (x < 0.6 * (t.box.x1 - t.box.x0) || m < b.y0 + 1 || m > b.y1 - 1) continue;
      // "mm/dd/yyyy" printed in the blank shows how to write the answer
      if (/^\W*(mm?|dd?|yy(yy)?|jj|aa(aa)?|month|day|year)(\W+(mm?|dd?|yy(yy)?|jj|aa(aa)?|month|day|year))*\W*$/i.test(t.text)) continue;
      const mid = w.type === 'multiline' ? H > 20 && m - b.y0 > 16 && b.y1 - m > 4 : Math.abs((b.y0 + b.y1) / 2 - m) < H * 0.25;
      lying.push({ page: w.page, text: `“${t.text.trim().slice(0, 60)}”`, deep: mid });
      break;
    }
  }
  if (lying.length) {
    const deep = lying.filter((q) => q.deep);
    const L = deep.length ? deep : lying;
    add(
      'over',
      deep.length ? 'problem' : 'look',
      `${s(L.length, 'field')} ${L.length === 1 ? 'lies' : 'lie'} on printed words.`,
      'What a person types there can cover the words. Move the field beside or below them.',
      'WCAG 1.4.3',
      { pages: pagesOf(L.map((q) => q.page)), examples: few(L.map((q) => q.text)) },
    );
  }

  /* names of the fields */
  if (live.length) {
    const bad = widgets.filter((w) => !goodName(w.label));
    if (bad.length) {
      const ex = few(bad.map((w) => (w.label || w.name ? `“${w.label || w.name}”` : 'nothing at all')));
      add(
        'names',
        'problem',
        `${bad.length} of ${s(widgets.length, 'field')} ${bad.length === 1 ? 'has' : 'have'} no useful name.`,
        'The screen reader stops at the field and cannot say what belongs in it.',
        'WCAG 1.3.1, 3.3.2, 4.1.2 · PDF/UA-1 7.18.1',
        { pages: pagesOf(bad.map((w) => w.page)), examples: ex },
      );
    } else
      add(
        'names',
        'ok',
        'Every field has a name.',
        'The screen reader says it at the field. Compare each name with the printed question: only a person can tell whether it is the right one.',
        'WCAG 1.3.1, 3.3.2, 4.1.2 · PDF/UA-1 7.18.1',
      );
    const same = new Map<string, RawWidget[]>();
    for (const w of live) {
      if (!goodName(w.label)) continue;
      const k = `${w.type === 'radio' || w.type === 'checkbox' ? 'c' : 't'}|${w.label.trim().toLowerCase()}`;
      if (!same.has(k)) same.set(k, []);
      same.get(k)!.push(w);
    }
    // the same field shown on several pages keeps one name on purpose
    const twins = [...same.values()].filter((x) => new Set(x.map((w) => w.field)).size > 1 || (x.length > 1 && x[0].type === 'radio'));
    if (twins.length)
      add(
        'twins',
        'problem',
        `${s(
          twins.reduce((n, x) => n + x.length, 0),
          'field',
        )} share a name with another field.`,
        'Two fields that sound the same cannot be told apart by ear.',
        'WCAG 2.4.6, 3.3.2',
        { pages: pagesOf(twins.flat().map((w) => w.page)), examples: few(twins.map((x) => `“${x[0].label}”, ${x.length} times`)) },
      );
  }

  if (live.length) {
    const single = new Map<PDFDict, RawWidget[]>();
    for (const w of live) if (w.type === 'radio') single.set(w.field, [...(single.get(w.field) ?? []), w]);
    const alone = [...single.values()].filter((x) => x.length === 1).flat();
    if (alone.length)
      add(
        'alone',
        'look',
        `${s(alone.length, 'radio button')} ${alone.length === 1 ? 'stands' : 'stand'} alone.`,
        'A round button belongs to a question with two answers or more. Once chosen, a single one cannot be taken back.',
        'WCAG 1.3.1',
        { pages: pagesOf(alone.map((w) => w.page)), examples: few(alone.map((w) => `“${w.label || w.name}”`)) },
      );
    const full = live.filter((w) => w.value && !/^off$/i.test(w.value) && (w.type === 'checkbox' || w.type === 'radio' ? w.on : true));
    if (full.length)
      add(
        'filled',
        'look',
        `${s(full.length, 'field')} ${full.length === 1 ? 'is' : 'are'} already filled in.`,
        'If somebody typed there before you got the file, their answers go out with it.',
        '',
        { pages: pagesOf(full.map((w) => w.page)), examples: few(full.map((w) => `“${w.label || w.name}”: ${w.value.slice(0, 40)}`)) },
      );
    const shy = live.filter((w) => w.noview);
    if (shy.length)
      add(
        'shy',
        'look',
        `${s(shy.length, 'field')} ${shy.length === 1 ? 'is' : 'are'} set to print, but not to show on screen.`,
        'Nobody sees them while filling in the form.',
        '',
        { examples: few(shy.map((w) => `“${w.label || w.name}”`)) },
      );
  }
  /* what the file does by itself, and what nobody sees */
  const act = activity(pdf);
  if (act.removed.length || act.kept.length)
    add(
      'active',
      'look',
      act.removed.length ? 'The file can do things by itself.' : 'The file has links, scripts or attached files.',
      act.removed.length
        ? 'Make sure that you know why. A button can send what people type to somebody else.'
        : 'Make sure that each one is wanted.',
      '',
      { examples: [...act.removed, ...act.kept].slice(0, 8) },
    );
  const dark = unseen(pdf);
  const ghost = contents
    .map((p, i) => ({
      i,
      t: p.items.filter(
        (x): x is TextSeg =>
          x.kind === 'text' &&
          x.type === 'text' &&
          ((x.hidden && !p.items.some((y) => y.kind === 'image' && area(y.box) > p.w * p.h * 0.5)) ||
            x.box.x1 < 0 ||
            x.box.y1 < 0 ||
            x.box.x0 > p.w ||
            x.box.y0 > p.h),
      ),
    }))
    .filter((x) => x.t.length);
  if (dark.fields.length || dark.notes || ghost.length)
    add(
      'unseen',
      'look',
      `The file holds things that the page does not show: ${[
        dark.fields.length ? s(dark.fields.length, 'hidden field') : '',
        dark.notes ? s(dark.notes, 'hidden comment') : '',
        ghost.length ? `invisible text on ${s(ghost.length, 'page')}` : '',
      ]
        .filter(Boolean)
        .join(', ')}.`,
      'They go out with the form. Make sure that nothing private is among them.',
      '',
      {
        pages: pagesOf(ghost.map((g) => g.i)),
        examples: [
          ...few(dark.fields),
          ...few(
            ghost.flatMap((g) => g.t.map((t) => `“${t.text.trim().slice(0, 60)}”`)),
            3,
          ),
        ],
      },
    );

  /* text that is only a picture */
  const visible = contents.map((p) => p.items.filter((x): x is TextSeg => x.kind === 'text' && x.type !== 'space' && !x.hidden));
  const scans = contents
    .map((p, i) => ({
      i,
      big: p.items.some((x) => x.kind === 'image' && area(x.box) > p.w * p.h * 0.5),
      n: visible[i].length,
      hidden: p.items.some((x) => x.kind === 'text' && x.hidden),
    }))
    .filter((x) => x.big && !x.n);
  if (scans.length) {
    const ocr = scans.every((x) => x.hidden);
    add(
      'scan',
      ocr ? 'look' : 'problem',
      `${s(scans.length, 'page')} ${scans.length === 1 ? 'is' : 'are'} a scanned picture.`,
      ocr
        ? 'There is hidden text behind the picture. Text that a computer guessed from a scan has mistakes, so read it once.'
        : 'A screen reader finds no text there. The page is silent.',
      'WCAG 1.1.1, 1.4.5',
      { pages: scans.map((x) => x.i) },
    );
  }
  const drawn = contents.map((p, i) => (drawnWords(p) ? i : -1)).filter((i) => i >= 0);
  if (drawn.length)
    add(
      scans.length ? 'drawn' : 'scan',
      'problem',
      `On ${s(drawn.length, 'page')} the words are drawn as shapes.`,
      'They look like letters, but they are no text. A screen reader stays silent there. Export the form again with its fonts kept.',
      'WCAG 1.1.1, 1.4.5',
      { pages: drawn },
    );
  else if (!scans.length && visible.some((v) => v.length))
    add('scan', 'ok', 'The text is real text, not a picture.', 'It can be read out, enlarged and copied.', 'WCAG 1.4.5');
  const mute = new Map<string, number[]>();
  contents.forEach((p, i) => {
    const n = new Map<FontInfo, [number, number]>();
    for (const t of visible[i]) {
      const e = n.get(t.font) ?? [0, 0];
      for (const g of p.ctxs[t.ctx].pieces.get(t.op)?.slice(t.p0, t.p1) ?? [])
        if ('g' in g) {
          e[0]++;
          if (!SAYS.test(g.g.uni)) e[1]++;
        }
      n.set(t.font, e);
    }
    for (const [k, [all, none]] of n)
      if (all && none / all > 0.3) mute.set(k.name || 'a font', [...(mute.get(k.name || 'a font') ?? []), i]);
  });
  if (mute.size)
    add(
      'letters',
      'problem',
      `Text in ${s(mute.size, 'font')} has no letters behind it.`,
      'It looks right on screen, and a screen reader says nothing or says nonsense.',
      'WCAG 1.3.1 · PDF/UA-1 7.21.7',
      { pages: pagesOf([...mute.values()].flat()), examples: few([...mute.keys()]) },
    );

  // single signs without a letter or without a shape, also among the spaces
  const odd = new Map<string, number[]>();
  let strange = 0;
  let bare = false;
  contents.forEach((p, i) => {
    for (const t of p.items) {
      if (t.kind !== 'text') continue;
      if (!t.font.embedded && !t.hidden) bare = true;
      for (const g of p.ctxs[t.ctx].pieces.get(t.op)?.slice(t.p0, t.p1) ?? []) {
        if (!('g' in g) || (SAYS.test(g.g.uni) && !t.font.shapeless(g.g.code))) continue;
        strange++;
        odd.set(t.font.name || 'a font', [...(odd.get(t.font.name || 'a font') ?? []), i]);
      }
    }
  });
  if (strange && !mute.size)
    add(
      'letters',
      'look',
      `${s(strange, 'sign')} in the text ${strange === 1 ? 'has' : 'have'} no letter or no shape in ${strange === 1 ? 'its' : 'their'} font.`,
      'Often a bullet or an empty box. A screen reader says nothing there. If it matters, type it again in the program that made the form.',
      'PDF/UA-1 7.21.7, 7.21.8',
      { pages: pagesOf([...odd.values()].flat()), examples: few([...odd.keys()]) },
    );

  /* structure */
  if (!tagged)
    add(
      'tags',
      'problem',
      'The file has no tags.',
      'Tags say what is a heading, a list, a table or a question. Without them the screen reader has to guess, also about the order.',
      'WCAG 1.3.1, 1.3.2 · PDF/UA-1 7.1',
    );
  else structure(pdf, contents, tree!, live, widgets, add);

  /* document information */
  const x = xmp(pdf);
  let title = xmpTitle(x);
  const inXmp = !!title;
  try {
    title = title || (pdf.getTitle() ?? '').trim();
  } catch {
    /* an unreadable title counts as missing */
  }
  const shown = String(get(ctx, get(ctx, pdf.catalog, 'ViewerPreferences'), 'DisplayDocTitle')) === 'true';
  if (!title || /\.(docx?|pdf|indd|xlsx?|pptx?)$/i.test(title) || /^(untitled|microsoft word)|^[a-z]:\\|\\/i.test(title))
    add(
      'title',
      'problem',
      title ? `The title of the document is only a file name: “${title}”.` : 'The document has no title.',
      'The title is the first thing a screen reader says when the file opens.',
      'WCAG 2.4.2 · PDF/UA-1 7.1',
    );
  else if (!shown)
    add(
      'title',
      'problem',
      'The document has a title, but the window shows the file name instead.',
      'The title is the first thing a screen reader says when the file opens.',
      'WCAG 2.4.2 · PDF/UA-1 7.1',
      { examples: [`“${title}”`] },
    );
  else if (!inXmp)
    add(
      'title',
      'look',
      'The document has a title, but only in its old place.',
      'Screen readers say it. The rules for PDF/UA want it in the XMP metadata as well.',
      'WCAG 2.4.2 · PDF/UA-1 7.1',
      { examples: [`“${title}”`] },
    );
  else
    add('title', 'ok', 'The document has a title.', 'The screen reader says it when the file opens.', 'WCAG 2.4.2 · PDF/UA-1 7.1', {
      examples: [`“${title}”`],
    });
  const lang = str(get(ctx, pdf.catalog, 'Lang'));
  if (!/^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(lang))
    add(
      'lang',
      'problem',
      'The language is not set.',
      'The screen reader may read the form with the wrong voice.',
      'WCAG 3.1.1 · PDF/UA-1 7.2',
    );
  else
    add('lang', 'ok', 'The language is set.', 'The screen reader picks the right voice.', 'WCAG 3.1.1 · PDF/UA-1 7.2', {
      examples: [lang],
    });
  if (o.restricted) {
    const p = nu(get(ctx, look(ctx, (ctx.trailerInfo as any).Encrypt), 'P'), -1);
    const closed = (p & (1 << 9)) === 0 && (p & (1 << 4)) === 0;
    add(
      'locked',
      closed ? 'problem' : 'look',
      closed ? 'The security settings keep screen readers out.' : 'The file is protected against changes.',
      closed
        ? 'Some screen readers cannot read a word of it.'
        : 'Reading works. Before you can repair the form, save a copy without the protection.',
      'WCAG 4.1.2 · PDF/UA-1 7.16',
    );
  }
  const loose = new Set<string>();
  for (const p of contents)
    for (const t of p.items)
      if (t.kind === 'text' && t.type !== 'space' && !t.hidden && !t.font.embedded) loose.add(t.font.name || 'a font');
  if (loose.size)
    add(
      'fonts',
      'problem',
      `${s(loose.size, 'font')} ${loose.size === 1 ? 'is' : 'are'} missing from the file.`,
      'Other computers show a different font, and signs can go missing.',
      'PDF/UA-1 7.21.4',
      { examples: few([...loose]) },
    );
  else
    add(
      'fonts',
      'ok',
      'All fonts are in the file.',
      'The form does not depend on what is installed on the computer of the reader.',
      'PDF/UA-1 7.21.4',
    );

  const spoken = speak(contents, tagged ? tree : undefined, widgets, (w) => rectOf(pdf, w.widget, contents[w.page].view), opt.places);
  const problems = f.filter((q) => q.status === 'problem').length;
  const has = (id: string) => f.some((q) => q.id === id && q.status === 'problem');
  const badShare = live.length ? live.filter((w) => !goodName(w.label)).length / live.length : 0;
  const blocked =
    (has('fields') && !live.length) ||
    (scans.length + drawn.length > 0 && scans.length + drawn.length === contents.length) ||
    badShare > 0.5 ||
    (has('locked') && o.restricted);
  const order: Status[] = ['problem', 'look', 'ok'];
  f.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return {
    name,
    pages: count,
    fields: live.length,
    problems,
    findings: f,
    spoken,
    title: title || undefined,
    lang: lang || undefined,
    strict: strange > 0 || bare,
    verdictKind: blocked ? 'blocked' : problems ? 'barriers' : 'clean',
    verdict: blocked
      ? 'A person who uses a screen reader cannot fill in this form.'
      : problems
        ? `${s(problems, 'barrier')} found.`
        : live.length
          ? `No barrier found by the program.${f.some((q) => q.status === 'look') ? ` ${s(f.filter((q) => q.status === 'look').length, 'point')} to look at.` : ''} A person still has to go through the list below.`
          : 'No barrier found by the program.',
  };
}

type Add = (id: string, status: Status, title: string, meaning: string, rule: string, more?: Partial<Finding>) => void;
function structure(pdf: PDFDocument, contents: PageContent[], tree: Tree, live: RawWidget[], widgets: RawWidget[], add: Add) {
  const ctx = pdf.context;
  // text on the page that no tag points at
  const lost: number[] = [];
  const words: string[] = [];
  let total = 0;
  contents.forEach((p, i) => {
    for (const t of p.items) {
      if (t.kind !== 'text' || t.type === 'space' || t.hidden) continue;
      total++;
      if (tree.used.has(t.id) || tree.marks[i].get(t.id) === 'artifact') continue;
      lost.push(i);
      words.push(t.text.trim());
    }
  });
  if (lost.length)
    add(
      'tags',
      'problem',
      `${Math.max(1, Math.round((lost.length / Math.max(1, total)) * 100))}% of the text is outside the tags.`,
      'A screen reader can skip it without a word.',
      'WCAG 1.3.1 · PDF/UA-1 7.1',
      { pages: pagesOf(lost), examples: few(words.map((w) => `“${w.slice(0, 60)}”`)) },
    );
  else
    add(
      'tags',
      'ok',
      'The file is tagged, and no text was found outside the tags.',
      'Headings, lists, tables and questions can be told apart by ear.',
      'WCAG 1.3.1, 1.3.2 · PDF/UA-1 7.1',
    );

  // fields inside the structure
  const astray = live.filter((w) => tree.objs.get(w.widget)?.tag !== 'Form');
  if (astray.length)
    add(
      'place',
      'problem',
      `${astray.length} of ${s(live.length, 'field')} ${astray.length === 1 ? 'has' : 'have'} no place in the reading order.`,
      'The screen reader reads the question in one place and offers the field somewhere else.',
      'WCAG 1.3.2, 2.4.3 · PDF/UA-1 7.18.4',
      { pages: pagesOf(astray.map((w) => w.page)) },
    );
  else if (live.length && late(pdf, contents, tree, live).length) {
    const l = late(pdf, contents, tree, live);
    add(
      'place',
      'problem',
      `${s(l.length, 'field')} ${l.length === 1 ? 'is' : 'are'} read before ${l.length === 1 ? 'its' : 'their'} question.`,
      'The listener is asked for an answer first and hears the question afterwards.',
      'WCAG 1.3.2 · PDF/UA-1 7.1',
      { pages: pagesOf(l.map((w) => w.page)), examples: few(l.map((w) => `“${w.label || w.name}”`)) },
    );
  } else if (live.length)
    add(
      'place',
      'ok',
      'Every field has its place in the reading order.',
      'Question and answer stay together.',
      'WCAG 1.3.2, 2.4.3 · PDF/UA-1 7.18.4',
    );
  const pages = pdf.getPages();
  const tabs = pages
    .map((p, i) => {
      const an = look(ctx, p.node.get(PDFName.of('Annots')));
      const any =
        an instanceof PDFArray &&
        an.asArray().some((r) => {
          const d = look(ctx, r);
          return d instanceof PDFDict && nm(get(ctx, d, 'Subtype')) !== 'Popup' && !(nu(get(ctx, d, 'F')) & 2);
        });
      return { i, has: any, tab: nm(get(ctx, p.node, 'Tabs')) };
    })
    .filter((x) => x.has && x.tab !== 'S');
  if (tabs.length)
    add(
      'tab',
      'problem',
      `The Tab key does not follow the reading order on ${s(tabs.length, 'page')}.`,
      'A person who fills in the form with the keyboard jumps from one corner to another.',
      'WCAG 2.4.3 · PDF/UA-1 7.18.3',
      { pages: tabs.map((x) => x.i) },
    );
  else if (live.length)
    add(
      'tab',
      'ok',
      'The Tab key follows the reading order.',
      'The keyboard moves from question to question.',
      'WCAG 2.4.3 · PDF/UA-1 7.18.3',
    );

  // pictures
  const figs: TagNode[] = [];
  const heads: TagNode[] = [];
  const tables: TagNode[] = [];
  eachTag(tree.top, (n) => {
    if (n.tag === 'Figure' || n.tag === 'Formula') figs.push(n);
    if (/^H\d?$/.test(n.tag)) heads.push(n);
    if (n.tag === 'Table') tables.push(n);
  });
  // the second case is what Formhark writes when nobody has described the picture yet
  const dumb = figs.filter((n) => (!n.alt.trim() && !n.actual.trim()) || /^picture without a description$/i.test(n.alt.trim()));
  const poor = figs.filter(
    (n) =>
      !dumb.includes(n) &&
      /^(picture|image|figure|graphic|photo|logo)?\s*\d*$|\.(png|jpe?g|gif|tiff?|bmp|svg)$/i.test(n.alt.trim()) &&
      n.alt.trim(),
  );
  if (dumb.length)
    add(
      'alt',
      'problem',
      `${dumb.length} of ${s(figs.length, 'picture')} ${dumb.length === 1 ? 'has' : 'have'} no description.`,
      'The listener hears “graphic” and never learns what it shows.',
      'WCAG 1.1.1 · PDF/UA-1 7.3',
      { pages: pagesOf(dumb.map((n) => n.page)) },
    );
  else if (poor.length)
    add(
      'alt',
      'look',
      `${s(poor.length, 'picture')} ${poor.length === 1 ? 'has a description' : 'have descriptions'} that ${poor.length === 1 ? 'says' : 'say'} very little.`,
      'Write what the picture tells the reader, for example whose logo it is.',
      'WCAG 1.1.1',
      { pages: pagesOf(poor.map((n) => n.page)), examples: few(poor.map((n) => `“${n.alt}”`)) },
    );
  else if (figs.length)
    add(
      'alt',
      'ok',
      `${s(figs.length, 'picture')} ${figs.length === 1 ? 'has' : 'have'} a description.`,
      'The listener learns what the picture shows.',
      'WCAG 1.1.1 · PDF/UA-1 7.3',
    );

  // headings
  const levels = heads.filter((n) => n.tag !== 'H').map((n) => +n.tag[1]);
  let last = 0;
  const jumps = levels.filter((l) => {
    const j = l > last + 1;
    last = l;
    return j;
  }).length;
  if (!heads.length)
    add(
      'heads',
      contents.length > 1 ? 'problem' : 'look',
      'There is no heading.',
      'A listener cannot jump from part to part and has to hear the form from the start every time.',
      'WCAG 1.3.1, 2.4.6',
    );
  else if (jumps)
    add(
      'heads',
      'problem',
      'The heading levels skip a step.',
      'The listener looks for a level that is not there.',
      'WCAG 1.3.1 · PDF/UA-1 7.4.2',
    );
  else
    add(
      'heads',
      'ok',
      `${s(heads.length, 'heading')}, in the right order of levels.`,
      'A listener can jump from part to part.',
      'WCAG 1.3.1, 2.4.6 · PDF/UA-1 7.4.2',
    );

  // tables
  const headless = tables.filter((t) => {
    let th = 0;
    let tied = 0;
    eachTag([t], (n) => {
      if (n.tag === 'TH') {
        th++;
        if (n.scope) tied++;
      }
      if (n.tag === 'TD' && n.headers) tied++;
    });
    return !th || !tied;
  });
  if (headless.length)
    add(
      'tables',
      'problem',
      `${headless.length} of ${s(tables.length, 'table')} ${headless.length === 1 ? 'has' : 'have'} no marked column or row titles.`,
      'The listener hears a value without knowing which column it belongs to.',
      'WCAG 1.3.1 · PDF/UA-1 7.5',
      { pages: pagesOf(headless.map((t) => t.page)) },
    );
  else if (tables.length)
    add(
      'tables',
      'ok',
      `${s(tables.length, 'table')} with marked titles.`,
      'Each cell can be read with its column or row title.',
      'WCAG 1.3.1 · PDF/UA-1 7.5',
    );

  // links
  const links: { page: number; d: PDFDict }[] = [];
  pages.forEach((p, i) => {
    const an = look(ctx, p.node.get(PDFName.of('Annots')));
    if (an instanceof PDFArray)
      for (const r of an.asArray()) {
        const d = look(ctx, r);
        if (d instanceof PDFDict && nm(get(ctx, d, 'Subtype')) === 'Link' && !(nu(get(ctx, d, 'F')) & 2)) links.push({ page: i, d });
      }
  });
  const off = links.filter((l) => tree.objs.get(l.d)?.tag !== 'Link');
  if (off.length)
    add(
      'links',
      'problem',
      `${off.length} of ${s(links.length, 'link')} ${off.length === 1 ? 'is' : 'are'} not marked as a link.`,
      'The listener does not hear that there is something to open.',
      'WCAG 1.3.1, 2.4.4 · PDF/UA-1 7.18.5',
      { pages: pagesOf(off.map((l) => l.page)) },
    );
  else if (links.some((l) => !str(get(ctx, l.d, 'Contents')).trim()))
    add(
      'links',
      'look',
      `${s(links.filter((l) => !str(get(ctx, l.d, 'Contents')).trim()).length, 'link')} without a description of ${links.length === 1 ? 'its' : 'their'} own.`,
      'Screen readers read the text of the link. The rules for PDF/UA want a description as well.',
      'PDF/UA-1 7.18.5',
    );
  else if (links.length)
    add(
      'links',
      'ok',
      `${s(links.length, 'link')} marked as links.`,
      'The listener hears that there is something to open.',
      'WCAG 2.4.4 · PDF/UA-1 7.18.5',
    );
}

/** Fields that the tags put before the words printed to their left. */
function late(pdf: PDFDocument, contents: PageContent[], tree: Tree, live: RawWidget[]): RawWidget[] {
  const at = new Map<number, number>();
  const when = new Map<PDFDict, number>();
  let n = 0;
  const go = (k: TagNode['kids'][number]) => {
    n++;
    if ('items' in k) k.items.forEach((i) => at.has(i) || at.set(i, n));
    else if ('obj' in k) when.set(k.obj, n);
    else k.kids.forEach(go);
  };
  tree.top.forEach(go);
  const boxes = live.map((w) => ({ w, b: rectOf(pdf, w.widget, contents[w.page].view), t: when.get(w.widget) }));
  const out: RawWidget[] = [];
  for (const { w, b, t: mine } of boxes) {
    if (mine === undefined || !b || w.type === 'checkbox' || w.type === 'radio') continue;
    const words = contents[w.page].items.filter(
      (t): t is TextSeg =>
        t.kind === 'text' &&
        t.type === 'text' &&
        /\p{L}{2}/u.test(t.text) &&
        Math.abs(t.angle) < 1 &&
        t.box.x1 <= b.x0 + 3 &&
        cy(t.box) > b.y0 - 2 &&
        cy(t.box) < b.y1 + 2 &&
        // nothing to fill in between the words and this field
        !boxes.some(
          (q) =>
            q.w !== w &&
            q.w.page === w.page &&
            q.b &&
            q.b.x0 >= t.box.x1 - 3 &&
            q.b.x1 <= b.x0 + 3 &&
            cy(q.b) > b.y0 - 2 &&
            cy(q.b) < b.y1 + 2,
        ),
    );
    if (words.length && words.every((t) => (at.get(t.id) ?? 0) > mine)) out.push(w);
  }
  return out;
}

/** Lines, boxes and typed blanks that no field covers, in a file that has fields. */
export function blanksLeft(contents: PageContent[], taken: { page: number; box?: Box }[]): { page: number; box: Box }[] {
  const out: { page: number; box: Box }[] = [];
  contents.forEach((p, page) => {
    const have = taken.filter((t) => t.page === page && t.box).map((t) => t.box!);
    const free = (b: Box, line: boolean) =>
      !have.some(
        (q) =>
          overlapX(q, b) > Math.min(q.x1 - q.x0, b.x1 - b.x0) * 0.4 &&
          (line ? q.y0 < b.y1 + 4 && q.y1 > b.y0 - 6 : (cy(q) > b.y0 - 6 && cy(q) < b.y1 + 6) || (cy(b) > q.y0 && cy(b) < q.y1)),
      );
    const ups: Box[] = [];
    const lines: Box[] = [];
    for (const t of p.items) {
      if (
        t.kind === 'text' &&
        !t.hidden &&
        (t.type === 'blank' || t.type === 'check') &&
        t.box.x1 - t.box.x0 > 5 &&
        free(t.box, t.type === 'blank')
      )
        out.push({ page, box: t.box });
      if (t.kind !== 'path') continue;
      for (const q of t.subs) {
        const W = q.box.x1 - q.box.x0;
        const H = q.box.y1 - q.box.y0;
        if ((q.vline && H > 6) || (q.rect && H > 14)) ups.push(q.box);
        if (q.rect && t.stroke && !t.fill && W >= 6 && W <= 16 && Math.abs(W - H) < 2 && free(q.box, false)) out.push({ page, box: q.box });
        if (q.hline && W > 60 && W < p.w * 0.62) lines.push(q.box);
      }
    }
    const texts = p.items.filter((t): t is TextSeg => t.kind === 'text' && t.type === 'text' && !t.hidden);
    for (const b of lines) {
      if (!free(b, true)) continue;
      // part of a table or a frame, or a line under a heading
      if (
        ups.some((v) => v.x0 > b.x0 - 3 && v.x1 < b.x1 + 3 && v.y0 < b.y1 + 3 && v.y1 > b.y0 - 3) ||
        ups.some((v) => cx(b) > v.x0 && cx(b) < v.x1 && b.y0 > v.y0 - 3 && b.y1 < v.y1 + 3)
      )
        continue;
      if (texts.some((t) => overlapX(t.box, b) > 3 && b.y0 - t.base < Math.max(5, t.size * 0.5) && b.y0 - t.base > -2)) continue;
      out.push({ page, box: b });
    }
  });
  return out;
}

/** A rough count of places to write or tick, for files without fields. */
export function blanksSeen(contents: PageContent[]): number {
  let n = 0;
  for (const p of contents) {
    const boxes = new Set<string>();
    for (const t of p.items) {
      if (t.kind === 'text' && (t.type === 'blank' || t.type === 'check')) n++;
      if (t.kind === 'path')
        for (const q of t.subs) {
          const W = q.box.x1 - q.box.x0;
          const H = q.box.y1 - q.box.y0;
          if (q.rect && t.stroke && !t.fill && W >= 6 && W <= 16 && Math.abs(W - H) < 2)
            boxes.add(`${Math.round(q.box.x0)}:${Math.round(q.box.y0)}`);
          if (q.hline && W > 60 && W < p.w * 0.8) boxes.add(`h${Math.round(q.box.y0)}:${Math.round(q.box.x0)}`);
        }
    }
    const colons = p.items.filter((t) => t.kind === 'text' && /[a-z)]:\s*$/i.test(t.text)).length;
    if (boxes.size > 2 || colons > 3) n += boxes.size;
  }
  // a paper with a few ruled tables is not a form
  const letters = contents.reduce(
    (m, p) => m + p.items.reduce((k, t) => k + (t.kind === 'text' && t.type === 'text' ? t.text.length : 0), 0),
    0,
  );
  return letters / Math.max(1, n) < 350 ? n : 0;
}

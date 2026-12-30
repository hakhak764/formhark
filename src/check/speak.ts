// Says, line by line, what a person hears from a form. Real screen readers use other words and give more choices.
import type { Box } from '../read/geom';
import type { PageContent, TextSeg } from '../read/interpret';
import { goodName, RawWidget } from '../read/forms';
import { Tree, TagNode, TagKid, isTag } from '../read/tags';

export interface Spoken {
  say: string;
  kind: 'note' | 'heading' | 'text' | 'field' | 'picture' | 'link' | 'table' | 'list';
  page: number;
  box?: Box;
  /** why this line is a barrier */
  bad?: string;
}

const squash = (s: string) =>
  s
    .replace(/[\u0000-\u001f\u00a0]+/g, ' ')
    .replace(/([_.\u2026])(?:\s*\1){3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const joined = (a: TextSeg[]) => {
  let s = '';
  let p: TextSeg | undefined;
  for (const t of a) {
    if (
      p &&
      !/\s$/.test(s) &&
      !/^\s/.test(t.text) &&
      (Math.abs(t.base - p.base) > p.size * 0.5 || t.box.x0 - p.box.x1 > p.size * 0.12 || t.box.x1 < p.box.x0)
    )
      s += ' ';
    s += t.text;
    p = t;
  }
  return s;
};
const around = (bs: Box[]): Box | undefined =>
  bs.length
    ? bs.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }))
    : undefined;

/** The buttons of each question, looked up once. */
const sets = new WeakMap<RawWidget[], Map<unknown, RawWidget[]>>();
const partners = (w: RawWidget, all: RawWidget[]): RawWidget[] => {
  let m = sets.get(all);
  if (!m) {
    m = new Map();
    for (const x of all) {
      const l = m.get(x.field);
      if (l) l.push(x);
      else m.set(x.field, [x]);
    }
    sets.set(all, m);
  }
  return m.get(w.field) ?? [w];
};
const short = (s: string) => (s.length > 80 ? s.slice(0, 77) + '…' : s);

export function sayField(w: RawWidget, all: RawWidget[]): { say: string; bad?: string } {
  const ok = goodName(w.label);
  const name = w.label || w.name;
  const need = w.required ? ', required' : '';
  const bad = ok ? undefined : name ? `The name “${name}” says nothing about the question.` : 'This field has no name.';
  const v = w.value ? `contains ${short(w.value)}` : 'blank';
  const c = w.on ? 'checked' : 'not checked';
  const what = {
    text: `edit, ${v}`,
    multiline: `edit, several lines, ${v}`,
    date: `edit, ${v}`,
    comb: `edit, ${v}`,
    signature: 'signature field',
    checkbox: `check box, ${c}`,
    radio: `radio button, ${c}`,
  }[w.type];
  if (w.push) return { say: `${name ? name + ', ' : ''}button`, bad };
  if (w.dropdown) return { say: `${name ? name + ', ' : ''}list to choose from${w.value ? `, ${short(w.value)}` : ''}${need}`, bad };
  if (w.type === 'radio') {
    const g = partners(w, all);
    return { say: `${name ? name + ', ' : ''}${what}${g.length > 1 ? `, ${g.indexOf(w) + 1} of ${g.length}` : ''}${need}`, bad };
  }
  return { say: `${name ? name + ', ' : ''}${what}${need}`, bad };
}

export function speak(
  contents: PageContent[],
  tree: Tree | undefined,
  widgets: RawWidget[],
  rect: (w: RawWidget) => Box | undefined,
  places: { page: number; box: Box }[] = [],
): Spoken[] {
  const out: Spoken[] = [];
  const texts = new Map<number, TextSeg>();
  contents.forEach((p) => p.items.forEach((x) => x.kind === 'text' && texts.set(x.id, x)));
  // blanks that are only drawn are silent: the line before them says where they are
  const open = new Set(places);
  const near = (page: number, b?: Box) => {
    let n = 0;
    if (b)
      for (const p of open)
        if (p.page === page && Math.min(p.box.y1, b.y1) - Math.max(p.box.y0, b.y0) > -14 && p.box.y1 > b.y0) {
          open.delete(p);
          n++;
        }
    return n;
  };
  const field = (w: RawWidget) => {
    const f = sayField(w, widgets);
    out.push({ kind: 'field', page: w.page, box: rect(w), say: f.say, bad: f.bad });
  };
  if (!tree) {
    out.push({ kind: 'note', page: 0, say: 'This file has no tags, so the screen reader guesses what comes first.', bad: 'No tags' });
    contents.forEach((p, page) => {
      const ws = widgets.filter((w) => w.page === page);
      const segs = p.items.filter((x): x is TextSeg => x.kind === 'text' && !x.hidden && (x.type !== 'space' || true));
      if (!segs.some((x) => x.type === 'text')) {
        if (p.items.some((x) => x.kind === 'image'))
          out.push({ kind: 'picture', page, say: 'Graphic', bad: 'The page is a picture. Nothing on it is read out.' });
        else if (!ws.length) out.push({ kind: 'note', page, say: 'Empty page' });
      }
      let line: TextSeg[] = [];
      const flush = () => {
        const s = squash(joined(line.filter((x) => x.type === 'text' || x.type === 'space')));
        const blank = line.filter((x) => x.type === 'blank' || x.type === 'check').length;
        const box = around(line.map((x) => x.box));
        const lost = s ? near(page, box) : 0;
        if (s || blank)
          out.push({
            kind: 'text',
            page,
            box,
            say: s + (blank && !ws.length ? `${s ? ', ' : ''}blank` : ''),
            bad: lost
              ? `${lost === 1 ? 'A blank is' : `${lost} blanks are`} drawn here. Nothing says so, and nothing can be typed or checked.`
              : blank && !ws.length
                ? 'There is nothing to type in or to check here.'
                : undefined,
          });
        line = [];
      };
      for (const t of segs) {
        const q = line[line.length - 1];
        if (q && Math.abs(q.base - t.base) > Math.max(2, q.size * 0.4)) flush();
        line.push(t);
      }
      flush();
      ws.forEach(field);
    });
    return out;
  }
  const byDict = new Map(widgets.map((w) => [w.widget, w]));
  const own = (n: TagNode): { say: string; boxes: Box[]; page: number } => {
    const segs: TextSeg[] = [];
    const go = (k: TagKid) => {
      if (isTag(k)) {
        if (k.tag !== 'Figure' && k.tag !== 'Form') k.kids.forEach(go);
      } else if ('items' in k)
        k.items.forEach((i) => {
          const t = texts.get(i);
          if (t) segs.push(t);
        });
    };
    n.kids.forEach(go);
    return { say: squash(n.actual || joined(segs)), boxes: segs.filter((t) => t.type !== 'space').map((t) => t.box), page: n.page };
  };
  const has = (n: TagNode, re: RegExp): boolean => n.kids.some((k) => isTag(k) && (re.test(k.tag) || has(k, re)));
  const BLOCK = /^(Figure|Form|Link|Table|L|P|H\d?|LI|Caption|Annot)$/;
  const walk = (n: TagNode, inList = 0) => {
    if (n.tag === 'Figure' || n.tag === 'Formula') {
      const t = /^picture without a description$/i.test(n.alt.trim()) ? '' : n.alt.trim() || n.actual.trim();
      out.push({
        kind: 'picture',
        page: n.page,
        say: t ? `Graphic, ${t}` : 'Graphic',
        bad: t ? undefined : 'Nobody says what this picture shows.',
      });
      return;
    }
    if (n.tag === 'Form') {
      for (const k of n.kids) {
        if (isTag(k)) walk(k);
        else if ('obj' in k) {
          const w = byDict.get(k.obj);
          if (w) field(w);
        }
      }
      return;
    }
    if (/^H\d?$/.test(n.tag) && !has(n, /^(Form|Figure)$/)) {
      const t = own(n);
      if (t.say)
        out.push({
          kind: 'heading',
          page: n.page,
          box: around(t.boxes),
          say: `Heading${n.tag.length > 1 ? ' level ' + n.tag[1] : ''}, ${t.say}`,
        });
      return;
    }
    if (n.tag === 'Link') {
      const t = own(n);
      out.push({
        kind: 'link',
        page: n.page,
        box: around(t.boxes),
        say: `Link, ${t.say || n.alt || 'without a name'}`,
        bad: t.say || n.alt ? undefined : 'This link has no text.',
      });
      return;
    }
    if (n.tag === 'L') {
      const c = n.kids.filter((k) => isTag(k) && k.tag === 'LI').length;
      if (c) out.push({ kind: 'list', page: n.page, say: `List with ${c} ${c === 1 ? 'item' : 'items'}` });
    }
    if (n.tag === 'Table') {
      const rows: TagNode[] = [];
      const go = (x: TagNode) =>
        x.kids.forEach((k) => isTag(k) && (k.tag === 'TR' ? rows.push(k) : /^T(Head|Body|Foot)$/.test(k.tag) && go(k)));
      go(n);
      const cols = Math.max(0, ...rows.map((r) => r.kids.filter(isTag).reduce((s, k) => s + k.colSpan, 0)));
      out.push({
        kind: 'table',
        page: n.page,
        say: `Table with ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} and ${cols} ${cols === 1 ? 'column' : 'columns'}`,
      });
      const heads: string[] = [];
      rows.forEach((r, i) => {
        let c = 0;
        r.kids.filter(isTag).forEach((cell) => {
          const t = own(cell);
          if (cell.tag === 'TH' && i === 0) heads[c] = t.say;
          const fields = has(cell, /^(Form|Figure|Link)$/);
          if (fields) {
            mixed(cell);
          } else if (t.say)
            out.push({
              kind: 'table',
              page: cell.page,
              box: around(t.boxes),
              say: `${i && heads[c] && cell.tag !== 'TH' && heads[c] !== t.say ? heads[c] + ', ' : ''}${t.say}`,
            });
          c += cell.colSpan;
        });
      });
      n.kids.forEach((k) => isTag(k) && k.tag === 'Caption' && walk(k));
      return;
    }
    if (n.kids.some((k) => isTag(k) && BLOCK.test(k.tag)) || has(n, /^(Form|Figure|Link|Table|L)$/)) {
      mixed(n);
      return;
    }
    if (
      n.kids.some((k) => !isTag(k) && 'items' in k) ||
      /^(P|LI|LBody|Lbl|Caption|Span|Note|BlockQuote|TD|TH|TOCI|Reference|Code|Quote)$/.test(n.tag)
    ) {
      const t = own(n);
      if (t.say) out.push({ kind: inList || n.tag === 'LI' ? 'list' : 'text', page: n.page, box: around(t.boxes), say: t.say });
      return;
    }
    n.kids.forEach((k) => isTag(k) && walk(k, inList));
  };
  // text and fields in turn, in the order of the tags
  const mixed = (n: TagNode) => {
    let run: TagKid[] = [];
    const flush = () => {
      if (!run.length) return;
      const t = own({ ...n, kids: run, actual: '' });
      if (t.say) out.push({ kind: n.tag === 'LI' ? 'list' : 'text', page: n.page, box: around(t.boxes), say: t.say });
      run = [];
    };
    for (const k of n.kids) {
      if (isTag(k) && (BLOCK.test(k.tag) || has(k, BLOCK))) {
        flush();
        walk(k);
      } else run.push(k);
    }
    flush();
  };
  tree.top.forEach((n) => walk(n));
  const placed = new Set([...tree.objs.keys()]);
  widgets.filter((w) => !placed.has(w.widget)).forEach(field);
  return out;
}

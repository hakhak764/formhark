// Reads the structure (tags) of a PDF and links it to the painted text, the way a screen reader does.
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFRef, PDFStream, PDFNumber } from '@cantoo/pdf-lib';
import { get, look, nm, nu } from './fonts';
import { str } from './forms';
import { tick } from './budget';
import { nameOf } from './content';
import type { Ctx, PageContent } from './interpret';

export interface TagNode {
  /** standard type after the role map */
  tag: string;
  /** type as written in the file */
  raw: string;
  alt: string;
  actual: string;
  lang: string;
  title: string;
  scope: string;
  headers: boolean;
  rowSpan: number;
  colSpan: number;
  page: number;
  kids: TagKid[];
}
export type TagKid = TagNode | { page: number; items: number[] } | { obj: PDFDict; ref?: PDFRef; page: number };
export const isTag = (k: TagKid): k is TagNode => 'tag' in k;

const STANDARD = new Set(
  'Document Part Art Sect Div BlockQuote Caption TOC TOCI Index NonStruct Private P H H1 H2 H3 H4 H5 H6 L LI Lbl LBody Table TR TH TD THead TBody TFoot Span Quote Note Reference BibEntry Code Link Annot Ruby RB RT RP Warichu WT WP Figure Formula Form'.split(
    ' ',
  ),
);

/** How each painted item is marked: with an MCID, as an artifact, or not at all. */
export type Mark = { mcid: number; owner: PDFStream | null } | 'artifact' | undefined;

export function itemMarks(pdf: PDFDocument, pc: PageContent): Map<number, Mark> {
  const ctx = pdf.context;
  const at = new Map<Ctx, Mark[]>();
  const marksOf = (cx: Ctx): Mark[] => {
    const known = at.get(cx);
    if (known) return known;
    const outer: Mark = cx.form ? marksOf(pc.ctxs[cx.form.parent])[cx.form.op] : undefined;
    const props = get(ctx, cx.res, 'Properties');
    const stack: Mark[] = [];
    const out: Mark[] = [];
    at.set(cx, out);
    cx.ops.forEach((op, i) => {
      if (op.op === 'BMC' || op.op === 'BDC') {
        const prev = stack.length ? stack[stack.length - 1] : outer;
        const p = op.args[1];
        let mcid: number | undefined;
        if (op.op === 'BDC' && p?.t === 'dict') {
          const m = p.v.get('MCID');
          if (m?.t === 'num') mcid = m.v;
        } else if (op.op === 'BDC' && p?.t === 'name') {
          const m = get(ctx, get(ctx, props, p.v), 'MCID');
          if (m instanceof PDFNumber) mcid = m.asNumber();
        }
        stack.push(mcid !== undefined ? { mcid, owner: cx.form?.dict ?? null } : nameOf(op.args[0]) === 'Artifact' ? 'artifact' : prev);
      } else if (op.op === 'EMC') stack.pop();
      out[i] = stack.length ? stack[stack.length - 1] : outer;
    });
    return out;
  };
  const res = new Map<number, Mark>();
  for (const it of pc.items) {
    const m = marksOf(pc.ctxs[it.ctx]);
    res.set(it.id, m[it.kind === 'path' ? it.op1 : it.op] ?? m[it.op]);
  }
  return res;
}

export interface Tree {
  top: TagNode[];
  /** painted items that a tag points at */
  used: Set<number>;
  /** annotations that a tag points at */
  objs: Map<PDFDict, TagNode>;
  marks: Map<number, Mark>[];
  unmapped: Set<string>;
  count: number;
}

const MAX_TAGS = 200_000;

export function readTags(pdf: PDFDocument, contents: PageContent[]): Tree | undefined {
  const ctx = pdf.context;
  const root = get(ctx, pdf.catalog, 'StructTreeRoot');
  if (!(root instanceof PDFDict)) return undefined;
  const marks = contents.map((pc) => itemMarks(pdf, pc));
  const byMcid = new Map<string, number[]>();
  const owners = new Map<PDFStream, number>();
  const key = (page: number, owner: PDFStream | null, mcid: number) => {
    let o = 0;
    if (owner) {
      if (!owners.has(owner)) owners.set(owner, owners.size + 1);
      o = owners.get(owner)!;
    }
    return `${page}/${o}/${mcid}`;
  };
  contents.forEach((pc, page) => {
    for (const it of pc.items) {
      const m = marks[page].get(it.id);
      if (!m || m === 'artifact') continue;
      const k = key(page, m.owner, m.mcid);
      if (!byMcid.has(k)) byMcid.set(k, []);
      byMcid.get(k)!.push(it.id);
    }
  });
  const pageNo = new Map<string, number>();
  pdf.getPages().forEach((p, i) => pageNo.set(p.ref.toString(), i));
  const roles = get(ctx, root, 'RoleMap');
  const unmapped = new Set<string>();
  const role = (raw: string): string => {
    let s = raw;
    for (let i = 0; i < 20 && !STANDARD.has(s); i++) {
      const n = nm(get(ctx, roles, s));
      if (!n || n === s) {
        unmapped.add(raw);
        return 'NonStruct';
      }
      s = n;
    }
    return s;
  };
  const used = new Set<number>();
  const objs = new Map<PDFDict, TagNode>();
  const seen = new Set<PDFDict>();
  let count = 0;
  const pageOf = (d: PDFDict, inherited: number) => {
    const r = d.get(PDFName.of('Pg'));
    return r instanceof PDFRef ? (pageNo.get(r.toString()) ?? inherited) : inherited;
  };
  const attr = (d: PDFDict, name: string): any => {
    const a = get(ctx, d, 'A');
    const list = a instanceof PDFArray ? a.asArray().map((x) => look(ctx, x)) : [a];
    for (const x of list) if (x instanceof PDFDict && x.has(PDFName.of(name))) return get(ctx, x, name);
    return undefined;
  };
  const content = (page: number, owner: PDFStream | null, mcid: number): TagKid => {
    tick();
    const id = key(page, owner, mcid);
    // a piece of content belongs to one tag
    const items = byMcid.get(id) ?? [];
    byMcid.delete(id);
    items.forEach((x) => used.add(x));
    return { page, items };
  };
  const elem = (d: PDFDict, inherited: number, depth: number): TagNode | undefined => {
    if (seen.has(d) || depth > 200 || ++count > MAX_TAGS) return undefined;
    seen.add(d);
    const raw = nm(get(ctx, d, 'S')) ?? '';
    const page = pageOf(d, inherited);
    const node: TagNode = {
      tag: role(raw),
      raw,
      page,
      kids: [],
      alt: str(get(ctx, d, 'Alt')),
      actual: str(get(ctx, d, 'ActualText')),
      lang: str(get(ctx, d, 'Lang')),
      title: str(get(ctx, d, 'T')),
      scope: nm(attr(d, 'Scope')) ?? '',
      headers: attr(d, 'Headers') instanceof PDFArray,
      rowSpan: nu(attr(d, 'RowSpan'), 1),
      colSpan: nu(attr(d, 'ColSpan'), 1),
    };
    const k = get(ctx, d, 'K');
    for (const x of k instanceof PDFArray ? k.asArray() : k === undefined ? [] : [d.get(PDFName.of('K'))!]) {
      const o = look(ctx, x);
      if (o instanceof PDFNumber) node.kids.push(content(page, null, o.asNumber()));
      else if (o instanceof PDFDict) {
        const type = nm(get(ctx, o, 'Type'));
        if (type === 'MCR' || (!type && o.has(PDFName.of('MCID')))) {
          const stm = get(ctx, o, 'Stm');
          node.kids.push(content(pageOf(o, page), stm instanceof PDFStream ? stm : null, nu(get(ctx, o, 'MCID'), -1)));
        } else if (type === 'OBJR') {
          const ref = o.get(PDFName.of('Obj'));
          const target = look(ctx, ref);
          if (target instanceof PDFDict) {
            node.kids.push({ obj: target, ref: ref instanceof PDFRef ? ref : undefined, page: pageOf(o, page) });
            objs.set(target, node);
          } else if (target instanceof PDFStream) {
            const items = contents.flatMap((pc) =>
              pc.items.filter((it) => it.kind === 'image' && ref instanceof PDFRef && it.ref === ref).map((it) => it.id),
            );
            items.forEach((q) => used.add(q));
            node.kids.push({ page: pageOf(o, page), items });
          }
        } else {
          const n = elem(o, page, depth + 1);
          if (n) node.kids.push(n);
        }
      }
    }
    return node;
  };
  const top: TagNode[] = [];
  const k = get(ctx, root, 'K');
  for (const x of k instanceof PDFArray ? k.asArray() : [k]) {
    const o = look(ctx, x);
    if (o instanceof PDFDict) {
      const n = elem(o, 0, 0);
      if (n) top.push(n);
    }
  }
  return { top, used, objs, marks, unmapped, count };
}

export function eachTag(ns: TagNode[], fn: (n: TagNode, parents: TagNode[]) => void, parents: TagNode[] = []) {
  for (const n of ns) {
    fn(n, parents);
    eachTag(n.kids.filter(isTag), fn, [...parents, n]);
  }
}

// The form fields and names a PDF already has.
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFRef, PDFString, PDFHexString, PDFContext } from '@cantoo/pdf-lib';
import { get, look, nm, nu } from './fonts';
import { Box, boxOf, pt } from './geom';
import { TooMuch } from './budget';
import type { PageContent } from './interpret';

export type FieldType = 'text' | 'multiline' | 'date' | 'signature' | 'checkbox' | 'radio' | 'comb';
export const str = (o: any): string => {
  try {
    return o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '';
  } catch {
    return '';
  }
};

/** What a list shows for the value that is stored: "TN" is shown as "Tunisia". */
const shown = (c: PDFContext, opt: unknown, v: unknown): string => {
  if (!(opt instanceof PDFArray)) return '';
  const want = v instanceof PDFArray ? v.asArray().map(str) : [str(v)];
  const say: string[] = [];
  for (const o of opt.asArray().slice(0, 5000)) {
    const p = look(c, o);
    if (p instanceof PDFArray && p.size() > 1 && want.includes(str(look(c, p.get(0))))) say.push(str(look(c, p.get(1))));
  }
  return say.filter(Boolean).join(', ');
};

export interface RawWidget {
  page: number;
  annot: number;
  field: PDFDict;
  widget: PDFDict;
  ref?: PDFRef;
  type: FieldType;
  label: string;
  name: string;
  dropdown: boolean;
  push: boolean;
  export?: string;
  maxLen?: number;
  required: boolean;
  signed: boolean;
  /** a name that all answers of one question share, so it is the question and not the answer */
  asked?: string;
  /** flags, also those a parent hands down */
  ff: number;
  /** what is filled in already: typed text, or the chosen answer */
  value: string;
  on: boolean;
  /** set to stay off the screen */
  noview: boolean;
}
const MAX_FIELDS = 6000;
/** Lists the form widgets of every page, with what their parents say. */
export function listWidgets(pdf: PDFDocument): RawWidget[] {
  const c = pdf.context;
  const out: RawWidget[] = [];
  pdf.getPages().forEach((p, page) => {
    const an = look(c, p.node.get(PDFName.of('Annots')));
    if (!(an instanceof PDFArray)) return;
    for (let i = 0; i < an.size(); i++) {
      const ref = an.get(i);
      const a = look(c, ref);
      if (!(a instanceof PDFDict) || nm(get(c, a, 'Subtype')) !== 'Widget') continue;
      if (nu(get(c, a, 'F')) & 2) continue;
      if (out.length >= MAX_FIELDS) throw new TooMuch('fields');
      const chain: PDFDict[] = [a];
      let q = get(c, a, 'Parent');
      let n = 0;
      while (q instanceof PDFDict && n++ < 20) {
        chain.push(q);
        q = get(c, q, 'Parent');
      }
      const inh = (k: string) => {
        for (const d of chain) {
          const v = get(c, d, k);
          if (v !== undefined) return v;
        }
        return undefined;
      };
      const ft = nm(inh('FT'));
      if (!ft) continue;
      const ff = nu(inh('Ff'));
      const btn = ft === 'Btn';
      const radio = btn && !!(ff & (1 << 15)),
        push = btn && !!(ff & (1 << 16));
      let exp: string | undefined;
      if (btn && !push) {
        const N = get(c, get(c, a, 'AP'), 'N');
        if (N instanceof PDFDict && !(N as any).contents)
          exp = N.keys()
            .map((k) => k.decodeText())
            .find((k) => k !== 'Off');
      }
      const type: FieldType = btn
        ? radio
          ? 'radio'
          : 'checkbox'
        : ft === 'Sig'
          ? 'signature'
          : ft === 'Tx' && ff & (1 << 24)
            ? 'comb'
            : ft === 'Tx' && ff & (1 << 12)
              ? 'multiline'
              : 'text';
      const v = inh('V');
      const as = nm(get(c, a, 'AS'));
      const own = str(get(c, a, 'TU'));
      const tu = own || str(inh('TU'));
      const up = get(c, a, 'Parent');
      const brood = up instanceof PDFDict && btn && !push ? get(c, up, 'Kids') : undefined;
      const names = chain
        .map((d) => str(get(c, d, 'T')))
        .filter(Boolean)
        .reverse();
      const field = chain.find((d) => get(c, d, 'T')) ?? a;
      out.push({
        page,
        annot: i,
        field,
        widget: a,
        ref: ref instanceof PDFRef ? ref : undefined,
        type,
        // a button says what is printed on it
        label: tu || (push ? str(get(c, get(c, a, 'MK'), 'CA')) : ''),
        name: names.join('.'),
        dropdown: ft === 'Ch',
        push,
        export: exp,
        maxLen: nu(inh('MaxLen')) || undefined,
        required: !!(ff & 2),
        signed: ft === 'Sig' && v instanceof PDFDict,
        asked: !own && tu && brood instanceof PDFArray && brood.size() > 1 ? tu : undefined,
        ff,
        value: (
          (ft === 'Ch' ? shown(c, inh('Opt'), v) : '') ||
          str(v) ||
          (v instanceof PDFArray ? v.asArray().map(str).filter(Boolean).join(', ') : btn && !push ? (nm(v) ?? '') : '')
        ).trim(),
        on: btn && !push && !!as && as !== 'Off',
        noview: !!(nu(get(c, a, 'F')) & 32),
      });
    }
  });
  // the same words on every answer of one field name the question too
  const by = new Map<string, RawWidget[]>();
  for (const r of out)
    if ((r.type === 'radio' || r.type === 'checkbox') && !r.push && r.label && !r.asked) {
      const k = `${r.name}|${r.label}`;
      by.set(k, [...(by.get(k) ?? []), r]);
    }
  for (const g of by.values()) if (g.length > 1 && new Set(g.map((r) => r.export)).size > 1) for (const r of g) r.asked = r.label;
  return out;
}
export function rectOf(pdf: PDFDocument, d: PDFDict, view: PageContent['view']): Box | undefined {
  const r = get(pdf.context, d, 'Rect');
  if (!(r instanceof PDFArray) || r.size() < 4) return undefined;
  const v = [0, 1, 2, 3].map((k) => nu(look(pdf.context, r.get(k))));
  return boxOf([pt(view, v[0], v[1]), pt(view, v[2], v[3])]);
}

/** Every field of the form, also those that no page shows. */
export function allFields(pdf: PDFDocument): { dict: PDFDict; name: string; type: string; value: unknown }[] {
  const c = pdf.context;
  const out: { dict: PDFDict; name: string; type: string; value: unknown }[] = [];
  const seen = new Set<PDFDict>();
  /** still to do, the next one last, so that the order of the file stays */
  const todo: [unknown, string, string, unknown][] = [];
  const add = (l: unknown, pre: string, ft: string, v: unknown) => {
    if (l instanceof PDFArray) for (let i = l.size() - 1; i >= 0; i--) todo.push([l.get(i), pre, ft, v]);
  };
  add(get(c, get(c, pdf.catalog, 'AcroForm'), 'Fields'), '', '', undefined);
  for (let t = todo.pop(); t; t = todo.pop()) {
    const [o, pre, ft, v] = t;
    const f = look(c, o as any);
    if (!(f instanceof PDFDict) || seen.has(f)) continue;
    seen.add(f);
    const own = str(get(c, f, 'T'));
    const name = (own ? (pre ? `${pre}.${own}` : own) : pre).slice(0, 2000);
    const type = nm(get(c, f, 'FT')) ?? ft;
    const val = get(c, f, 'V') ?? v;
    out.push({ dict: f, name, type, value: val });
    add(get(c, f, 'Kids'), name, type, val);
  }
  return out;
}

/** What Formhark writes when nobody has named a field yet, in each language it knows. */
const UNNAMED = /(?:^|[:?!] )(unnamed field|champ sans nom|campo sin nombre|feld ohne namen)\b/i;
/** Names that programs give by themselves: Text1, Check Box 3, ComboBox1, txtName, full_name, "Click or tap here to enter text." */
const FACTORY =
  /^(text|txt|field|fld|check|chk|combo|list|drop[\s-]?down|radio|option|push|button|btn|image|undefined|untitled|group|fill|toggle|numeric|champ|case|zone|campo|casilla|feld|kontrollk\S*)?\s?(box|field|button|list|area|control|input|group|feld)?[\s_.\-#]*\d*([_.\-\s]\d+)*$/i;
const CODE = /^(txt|chk|cbo?|rb|rdo|btn|ddl|lst|lbl|fld)[A-Z_]\w*$|^[a-z0-9]+(_[a-z0-9]+)+$/;
const NUMBERED = /^(signature|date|name|address|initials?)\d+(_\w+)*$/i;
/** The same from other programs and in other languages: cb1, "New Field 2", "Case à cocher1", "Campo de texto1", Row1, Cell12. */
const MADE = new RegExp(
  '^(?:' +
    [
      '(?:cb|rb|tb|tf|op|opt|sig|edit|num|chkbox|tick|zelle|select|input|control|element|widget)',
      '(?:new|my|unnamed|untitled|unlabell?ed|empty|blank)(?:\\s?(?:text|check|date|signature)?\\s?(?:field|box|form|label|item))?',
      '(?:text|edit|tick|check|combo|list|date|signature|number|amount|digital signature)\\s?(?:field|box|input)',
      '(?:textfe?ld|text|options|listen|kombinations|datums|unterschrifts|signatur|kontroll)-?\\s?(?:feld|k[äa]stchen)',
      '(?:zone|champ|case|bouton|liste)(?:\\s(?:de|d.une|à|a|radio|d[ée]roulante|combin[ée]e))*\\s?(?:texte|cocher|option|signature|liste|date)?',
      '(?:campo|casilla|cuadro|bot[óo]n|lista)(?:\\s(?:de|desplegable|combinado))*\\s?(?:texto|verificaci[óo]n|opci[óo]n|firma|lista|fecha|combinado)?',
      '(?:texte|texto|unterschrift|unterschriftsfeld|firma|signatur)(?=[\\s_-]*\\d)',
      // "Item 1" is what a person prints, Item1 is what a program writes
      '(?:number|amount|name|address|date|signature|initials?|unit|qty|cell|row|col|column|table|item|choice)(?=[_.#-]?\\d)',
      '(?:(?:page|table|row|col|column|cell|seite)\\s?\\d+\\s?){1,3}(?:field|feld)?',
      '(?:click here|please select|select|select one|insert text here|enter text here|fill|fill in|edit|tbd|todo|test|x{2,}|\\(?blank\\)?|on|off|no label|no name|no value|null|label)',
    ].join('|') +
    ')[\\s_.#-]*\\d*$',
  'iu',
);
/** A name that tells a listener what belongs in the field. */
export const goodName = (s: string) => {
  const t = s.trim();
  return (
    !!t &&
    (!FACTORY.test(t) || /^check\s?(#|number|no\.?)$/i.test(t)) &&
    !CODE.test(t) &&
    !NUMBERED.test(t) &&
    (!MADE.test(t) ||
      /^(date|signature|name|address|amount|number|initials?|firma|unterschrift|texte?|unit|cell|zone|test|qty|table|row|item|column)$/i.test(
        t,
      )) &&
    !/^[a-z]{1,3}[a-z]?\d*-[\w-]*generate/i.test(t) &&
    !/^[flm]\s?name\d*$/i.test(t) &&
    !UNNAMED.test(t) &&
    !/^click or tap (here )?to (enter|add)\b|^click here to enter|^choose an item\.?$|^enter text( here)?\.?$/i.test(t) &&
    !/^(topmostSubform|form1?\[)|\[\d+\]$/i.test(t) &&
    /\p{L}{2}/u.test(t.replace(/\./g, ''))
  );
};

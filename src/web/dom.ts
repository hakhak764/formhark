// Small helpers to build the page without a framework.
export type Kid = Node | string | number | false | null | undefined | Kid[];
type Attrs = Record<string, unknown>;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  // browsers can send typed words to a spelling or form service: not from this page
  if (tag === 'input') {
    e.setAttribute('autocomplete', 'off');
    e.setAttribute('spellcheck', 'false');
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'indeterminate')
      (e as unknown as Record<string, unknown>)[k] = v;
    else if (k === 'style') e.setAttribute('style', String(v));
    else e.setAttribute(k === 'cls' ? 'class' : k, v === true && !k.startsWith('aria-') ? '' : String(v));
  }
  put(e, kids);
  return e;
}
function put(e: Element, kids: Kid[]) {
  for (const k of kids) {
    if (Array.isArray(k)) put(e, k);
    else if (k instanceof Node) e.append(k);
    else if (k !== false && k !== null && k !== undefined) e.append(String(k));
  }
}

/** A drawn sign. It is always hidden from screen readers, because words stand next to it. */
export function icon(name: keyof typeof ICONS, cls = ''): SVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', `icon ${cls}`);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2.2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('focusable', 'false');
  for (const d of ICONS[name].split('|')) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}
export const ICONS = {
  text: 'M4 7V5h16v2|M12 5v14|M9 19h6',
  multiline: 'M4 6h16|M4 11h16|M4 16h10',
  date: 'M5 5h14v15H5z|M5 10h14|M9 3v4|M15 3v4',
  signature: 'M3 18c3-1 4-9 6-9s0 7 2 7 2-4 4-4 1 4 6 3|M3 21h18',
  checkbox: 'M4 4h16v16H4z|M8 12l3 3 5-6',
  radio: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  comb: 'M3 7h18v10H3z|M9 7v10|M15 7v10',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  problem: 'M6 6l12 12|M18 6L6 18',
  look: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  play: 'M7 4.5v15l12-7.5z',
  stop: 'M6 6h12v12H6z',
  up: 'M12 19V5|M6 11l6-6 6 6',
  down: 'M12 5v14|M6 13l6 6 6-6',
  trash: 'M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13',
  plus: 'M12 5v14|M5 12h14',
  save: 'M12 4v11|M7 10l5 5 5-5|M4 20h16',
  undo: 'M9 14L4 9l5-5|M4 9h10a6 6 0 0 1 0 12h-3',
  file: 'M6 3h8l5 5v13H6z|M14 3v5h5',
  close: 'M6 6l12 12|M18 6L6 18',
  press: 'M4 8h16v9H4z|M9 12.5h6',
} as const;

export function clear(e: Element) {
  while (e.firstChild) e.firstChild.remove();
}

/** Rebuilds a part of the page and puts the focus back where it was. */
export function redraw(host: Element, build: () => Kid) {
  const a = document.activeElement as HTMLElement | null;
  const key = a && host.contains(a) ? a.getAttribute('data-key') : null;
  const range = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement ? selectionOf(a) : null;
  const top = host.scrollTop;
  const fresh = build();
  clear(host);
  put(host, [fresh]);
  host.scrollTop = top;
  if (!key) return;
  const b = host.querySelector<HTMLElement>(`[data-key="${CSS_escape(key)}"]`);
  if (!b) return;
  b.focus({ preventScroll: true });
  if (range && (b instanceof HTMLInputElement || b instanceof HTMLTextAreaElement)) {
    try {
      b.setSelectionRange(range[0], range[1]);
    } catch {
      /* not a text input */
    }
  }
}
function selectionOf(a: HTMLInputElement | HTMLTextAreaElement): [number, number] | null {
  try {
    return a.selectionStart === null ? null : [a.selectionStart, a.selectionEnd ?? a.selectionStart];
  } catch {
    return null;
  }
}
const CSS_escape = (s: string) => s.replace(/["\\]/g, '\\$&');

export function download(bytes: Uint8Array | string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

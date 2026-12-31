// The free checker as one page: a PDF goes in, plain words come out. Nothing leaves the computer.
import { checkPdf, CheckResult, Finding, HUMAN_CHECKS } from '../check/check';
import { reportHtml } from '../check/report';
import { el, icon, clear, download } from './dom';
import { dryRun, serve, setProgram, TOO_LONG } from './guard';
import { localVoice, Voice } from './voice';
import { sample, NOTICES } from '../embedded';

declare const __VERSION__: string;
const PROGRAM = `Formhark Check ${__VERSION__}`;
const HOME = 'https://hakhak764.github.io/formhark/';
const MAX = 60 * 1024 * 1024;
const SIGN = { ok: 'ok', problem: 'problem', look: 'look' } as const;
const WORD = { ok: 'Fine: ', problem: 'Barrier: ', look: 'Look at this: ' } as const;

class Checker {
  private results: CheckResult[] = [];
  private shown = 0;
  private line = -1;
  private busy = false;
  private readonly live = el('div', { id: 'news', role: 'status' });
  private readonly out = el('div', { id: 'out' });
  private readonly pick = el('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, hidden: true, id: 'pick' });
  private voice = new Voice(
    (i) => this.mark(i),
    () => this.mark(-1),
  );

  constructor(private root: HTMLElement) {
    this.pick.addEventListener('change', () => {
      void this.take([...(this.pick.files ?? [])]);
      this.pick.value = '';
    });
    const logo = (document.getElementById('logo') as HTMLTemplateElement).content.cloneNode(true);
    this.root.append(
      el('a', { href: '#out', cls: 'skip' }, 'Skip to the result'),
      el(
        'header',
        { cls: 'top' },
        el('a', { cls: 'brand', href: HOME }, logo as Node, el('span', {}, 'Formhark ', el('b', {}, 'Check'))),
        el('span', { cls: 'pill' }, 'Free and open source'),
      ),
      el(
        'main',
        {},
        el(
          'section',
          { cls: 'hero' },
          el('h1', {}, 'Can a blind person fill in your PDF form?'),
          el('p', { cls: 'lead' }, 'Open the form and find out: what a screen reader says, and what it leaves out.'),
          el(
            'div',
            { cls: 'drop' },
            el(
              'button',
              { type: 'button', cls: 'main big', id: 'choose', onclick: () => this.pick.click() },
              icon('file'),
              'Choose PDF forms',
            ),
            el('p', {}, 'or drop them anywhere on this page'),
            el(
              'button',
              { type: 'button', cls: 'quiet', id: 'sample', onclick: () => void this.read([['sample-permit-form.pdf', sample()]]) },
              'Try it with a sample form',
            ),
            this.pick,
          ),
          el(
            'p',
            { cls: 'safe' },
            'Your files stay on this computer. This page is not allowed to connect to the internet, and it works without it.',
          ),
        ),
        this.live,
        this.out,
      ),
      el(
        'footer',
        { cls: 'foot' },
        el('p', {}, `${PROGRAM}. MIT license. Built by Hakim Balghouthi.`),
        el('p', {}, 'A program finds only part of all barriers. This is no certificate and no legal advice.'),
        el('button', { type: 'button', cls: 'plain', onclick: () => this.licenses() }, 'Works of other people inside'),
      ),
    );
    const over = (on: boolean) => document.body.classList.toggle('over', on);
    addEventListener('dragover', (e) => {
      e.preventDefault();
      over(true);
    });
    addEventListener('dragleave', (e) => !e.relatedTarget && over(false));
    addEventListener('drop', (e) => {
      e.preventDefault();
      over(false);
      void this.take([...(e.dataTransfer?.files ?? [])]);
    });
  }

  private async take(files: File[]) {
    const list: [string, Uint8Array | string][] = [];
    for (const f of files) {
      if (f.size > MAX) list.push([f.name, 'The file is larger than 60 MB. That is too large for a form.']);
      else list.push([f.name, new Uint8Array(await f.arrayBuffer())]);
    }
    await this.read(list);
  }
  async read(list: [string, Uint8Array | string][]) {
    if (!list.length || this.busy) return;
    this.busy = true;
    this.voice.stop();
    const got: CheckResult[] = [];
    for (const [name, b] of list) {
      this.live.textContent = `Reading ${name} …`;
      await new Promise((r) => setTimeout(r, 0));
      const no = (title: string): CheckResult => ({
        name,
        pages: 0,
        fields: 0,
        problems: 1,
        strict: true,
        verdict: title,
        verdictKind: 'unreadable',
        findings: [],
        spoken: [],
      });
      if (typeof b === 'string') got.push(no(b));
      else if (!(await dryRun(name, b))) got.push(no(TOO_LONG));
      else got.push(await checkPdf(b, name));
    }
    this.results = got;
    this.busy = false;
    this.live.textContent = '';
    this.show(0);
  }
  private show(n: number) {
    this.voice.stop();
    this.shown = n;
    this.line = -1;
    const r = this.results[n];
    clear(this.out);
    const good = r.verdictKind === 'clean';
    const title = el('h2', { tabindex: '-1', id: 'title' }, r.name);
    const count = (k: Finding['status']) => r.findings.filter((f) => f.status === k).length;
    const facts = [
      [r.fields, r.fields === 1 ? 'field to fill in' : 'fields to fill in'],
      [count('problem'), count('problem') === 1 ? 'barrier' : 'barriers'],
      [count('look'), count('look') === 1 ? 'point to look at' : 'points to look at'],
      [r.pages, r.pages === 1 ? 'page' : 'pages'],
    ] as const;
    const order = { problem: 0, look: 1, ok: 2 };
    this.out.append(
      ...(this.results.length > 1
        ? [
            el(
              'nav',
              { cls: 'many', 'aria-label': 'Files' },
              el(
                'ul',
                {},
                this.results.map((q, i) =>
                  el(
                    'li',
                    {},
                    el(
                      'button',
                      {
                        type: 'button',
                        'aria-current': i === n ? 'true' : undefined,
                        cls: q.verdictKind === 'clean' ? 'good' : 'bad',
                        onclick: () => this.show(i),
                      },
                      icon(q.verdictKind === 'clean' ? 'ok' : 'problem'),
                      el('span', {}, q.name),
                      el(
                        'small',
                        {},
                        q.verdictKind === 'clean'
                          ? 'no barrier found'
                          : q.verdictKind === 'unreadable'
                            ? 'not read'
                            : `${q.problems} ${q.problems === 1 ? 'barrier' : 'barriers'}`,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ]
        : []),
      el(
        'section',
        { cls: 'result', 'aria-labelledby': 'title' },
        title,
        el('p', { cls: `verdict ${good ? 'good' : 'bad'}` }, r.verdict),
        ...(r.findings.length > 1
          ? [
              el(
                'ul',
                { cls: 'facts' },
                facts.map(([a, b]) => el('li', {}, el('strong', {}, a), ' ', b)),
              ),
              el(
                'div',
                { cls: 'acts' },
                el(
                  'button',
                  { type: 'button', cls: 'quiet', id: 'report', onclick: () => this.report(r) },
                  icon('save'),
                  'Save the report',
                ),
              ),
            ]
          : []),
        el(
          'div',
          { cls: 'two' },
          el(
            'div',
            {},
            el('h3', {}, 'What the program found'),
            el(
              'ul',
              { cls: 'find' },
              [...r.findings].sort((a, b) => order[a.status] - order[b.status]).map((f) => this.finding(f)),
            ),
            el('h3', {}, 'What a person has to check'),
            el(
              'ul',
              { cls: 'human' },
              HUMAN_CHECKS.map((h) => el('li', {}, h)),
            ),
          ),
          el(
            'div',
            {},
            el('h3', {}, 'What a screen reader says'),
            el('p', { cls: 'soft' }, 'Close to it, not the same. Press a line to start there.'),
            el(
              'div',
              { cls: 'player' },
              el('button', { type: 'button', cls: 'main', id: 'listen', onclick: () => void this.listen(0) }, icon('play'), 'Listen'),
              el('span', { id: 'novoice', role: 'status' }),
            ),
            el(
              'ol',
              { cls: 'say' },
              r.spoken
                .slice(0, 1500)
                .map((s, i) =>
                  el(
                    'li',
                    { cls: `k-${s.kind}${s.bad ? ' bad' : ''}` },
                    el(
                      'button',
                      { type: 'button', onclick: () => void this.listen(i) },
                      s.say || '(silence)',
                      s.bad && el('span', { cls: 'why' }, s.bad),
                    ),
                  ),
                ),
            ),
          ),
        ),
        !good &&
          r.verdictKind !== 'unreadable' &&
          el(
            'aside',
            { cls: 'fix' },
            el('h3', {}, 'Repair it'),
            el(
              'p',
              {},
              'The checker is free. The Formhark app also repairs: it turns the blanks into fields, names them and writes the tags, on your own computer.',
            ),
            el('a', { cls: 'main', href: HOME }, 'See the Formhark app'),
          ),
      ),
    );
    title.focus({ preventScroll: true });
    this.out.scrollIntoView?.({ block: 'start' });
  }
  private finding(f: Finding) {
    return el(
      'li',
      { cls: f.status },
      icon(SIGN[f.status]),
      el(
        'div',
        {},
        el(
          'p',
          {},
          el('span', { cls: 'hear' }, WORD[f.status]),
          el('strong', {}, f.title),
          f.pages?.length ? el('span', { cls: 'soft' }, ` Page ${f.pages.map((p) => p + 1).join(', ')}`) : '',
        ),
        el('p', {}, f.meaning),
        f.examples?.length ? el('p', { cls: 'ex' }, f.examples.join('; ')) : '',
        f.rule ? el('p', { cls: 'rule' }, f.rule) : '',
      ),
    );
  }
  private mark(i: number) {
    this.line = i;
    const all = this.out.querySelectorAll('.say li');
    all.forEach((x, k) => x.classList.toggle('on', k === i));
    if (i >= 0) (all[i] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' });
    const b = this.out.querySelector('#listen');
    if (b) {
      clear(b);
      b.append(icon(i >= 0 ? 'stop' : 'play'), i >= 0 ? 'Stop' : 'Listen');
    }
  }
  private async listen(from: number) {
    if (this.voice.playing && (from === 0 || from === this.line)) {
      this.voice.stop();
      return this.mark(-1);
    }
    const r = this.results[this.shown];
    const v = localVoice(await Voice.voices(), r.lang || 'en');
    const say = this.out.querySelector('#novoice')!;
    say.textContent = v ? '' : 'This browser offers no voice that works without the internet. Read the list instead.';
    if (v) this.voice.play(r.spoken.slice(0, 1500), from, v);
  }
  private report(r: CheckResult) {
    const html = reportHtml({ name: r.name, title: r.title ?? '', before: r, made: new Date(), program: PROGRAM });
    download(html, r.name.replace(/\.pdf$/i, '') + '-report.html', 'text/html');
  }
  private licenses() {
    const d = el(
      'dialog',
      { 'aria-label': 'Works of other people inside' },
      el('pre', { tabindex: '0' }, NOTICES),
      el('button', { type: 'button', cls: 'main', onclick: () => d.close() }, 'Close'),
    );
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }
}

if (typeof document === 'undefined') {
  serve(async (job, tell) => {
    await checkPdf(job.bytes, job.name);
    tell('checked');
  });
} else {
  setProgram(document.currentScript?.textContent ?? '');
  (globalThis as Record<string, unknown>).checker = new Checker(document.getElementById('app')!);
}

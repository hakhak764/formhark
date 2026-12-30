// Opens the built page in jsdom, without a network. Run "npm run build" first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { JSDOM, VirtualConsole } from 'jsdom';
import { at } from './help';

const errors: string[] = [];
const said: string[] = [];
const saved: string[] = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => !/Not implemented/.test(e.message) && errors.push(String(e.stack ?? e.message)));
const dom = new JSDOM(readFileSync(at('docs/check.html'), 'utf8'), {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole: vc,
  url: 'https://formhark.invalid/',
  beforeParse(w: any) {
    Object.assign(w, { structuredClone, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer });
    w.URL.createObjectURL = () => 'blob:0';
    w.URL.revokeObjectURL = () => undefined;
    w.HTMLAnchorElement.prototype.click = function () {
      saved.push(this.download);
    };
    const no = () => {
      errors.push('network');
      throw new Error('no network');
    };
    Object.assign(w, {
      fetch: no,
      XMLHttpRequest: class {
        constructor() {
          no();
        }
      },
      WebSocket: class {
        constructor() {
          no();
        }
      },
    });
    w.SpeechSynthesisUtterance = class {
      onend?: () => void;
      constructor(public text: string) {}
    };
    w.speechSynthesis = {
      getVoices: () => [
        { name: 'Sends every word to a server', lang: 'en-US', localService: false, voiceURI: 'x' },
        { name: 'Installed', lang: 'en-GB', localService: true, voiceURI: 'y' },
      ],
      speak: (u: any) => {
        said.push(`${u.voice.name}: ${u.text}`);
        setTimeout(() => u.onend?.(), 1);
      },
      cancel: () => undefined,
    };
  },
});
const d = dom.window.document;
const $ = (q: string) => d.querySelector(q) as HTMLElement;
const wait = async (ok: () => boolean) => {
  const end = Date.now() + 9000;
  while (!ok()) {
    if (Date.now() > end) throw new Error('waited too long. ' + errors.join('\n'));
    await new Promise((r) => setTimeout(r, 15));
  }
};
after(() => {
  dom.window.close();
  setTimeout(() => process.exit(), 50);
});

test('the sample form is checked in the page', async () => {
  $('#sample').click();
  await wait(() => !!$('#title'));
  assert.match($('.verdict').textContent!, /cannot fill in this form/);
  assert.equal(d.querySelectorAll('.find .problem').length, 5);
  assert.equal(d.activeElement, $('#title'));
});
test('several files: each has its own result', async () => {
  const f = (n: string, p: string) => ({ name: n, size: 1000, arrayBuffer: async () => readFileSync(at(p)) });
  await (dom.window as any).checker.take([
    f('a.pdf', 'assets/sample/permit-form.pdf'),
    f('<b>b</b>.pdf', 'test/files/permit-form-accessible.pdf'),
    { name: 'c.pdf', size: 1e9 },
  ]);
  assert.equal(d.querySelectorAll('.many button').length, 3);
  (d.querySelectorAll('.many button')[1] as HTMLElement).click();
  assert.equal($('#title').textContent, '<b>b</b>.pdf');
  assert.ok($('.verdict').classList.contains('good'));
  assert.equal($('.fix'), null);
});
test('only a voice of this computer reads aloud', async () => {
  $('#listen').click();
  await wait(() => said.length > 3);
  assert.ok(said.every((s) => s.startsWith('Installed: ')));
  $('#listen').click();
});
test('the report is saved', () => {
  $('#report').click();
  assert.deepEqual(saved, ['<b>b</b>-report.html']);
});
test('every control has a name, there is one main heading, and nothing went out', () => {
  for (const b of d.querySelectorAll('button,a[href]'))
    assert.ok((b.getAttribute('aria-label') ?? b.textContent ?? '').trim(), b.outerHTML);
  assert.equal(d.querySelectorAll('h1').length, 1);
  assert.deepEqual(errors, []);
});

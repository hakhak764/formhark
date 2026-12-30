import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument, PDFHexString, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import { activity } from '../src/check/active';
import { checkPdf, CheckResult } from '../src/check/check';
import { reportHtml } from '../src/check/report';
import { goodName } from '../src/read/forms';
import { flat, repaired } from './help';

const ids = (r: CheckResult, s: string) =>
  r.findings
    .filter((f) => f.status === s)
    .map((f) => f.id)
    .sort();

test('a flat form is called what it is', async () => {
  const r = await checkPdf(flat(), 'permit.pdf');
  assert.equal(r.verdictKind, 'blocked');
  assert.deepEqual(ids(r, 'problem'), ['fields', 'fonts', 'lang', 'tags', 'title']);
  assert.equal(r.fields, 0);
});
test('the repaired form has no barrier, and every field is read with its question', async () => {
  const r = await checkPdf(repaired(), 'permit.pdf');
  assert.deepEqual(ids(r, 'problem'), []);
  assert.equal(r.fields, 34);
  const say = r.spoken.map((s) => s.say);
  for (const s of [
    'Heading level 1, Special Event Permit Application',
    'Full name, edit, blank',
    'What will take place? Live music, check box, not checked',
    'Is the event open to the public? Yes, radio button, not checked, 1 of 2',
    'Safety: Cell phone, edit, blank',
  ])
    assert.ok(say.includes(s), s);
});
test('fields without a useful name are found', async () => {
  const d = await PDFDocument.create();
  const p = d.addPage();
  p.drawText('Name', { x: 50, y: 700, font: await d.embedFont(StandardFonts.Helvetica) });
  for (const [i, n] of ['Text1', 'Text2'].entries())
    d.getForm()
      .createTextField(n)
      .addToPage(p, { x: 50, y: 600 - i * 50, width: 200, height: 20 });
  const r = await checkPdf(await d.save(), 'x.pdf');
  assert.equal(r.verdictKind, 'blocked');
  assert.ok(ids(r, 'problem').includes('names'));
});
test('names that programs give are told from names that people give', () => {
  for (const s of ['cb1', 'Text1', 'Check Box 3', 'Texte1', 'Case à cocher1', 'Campo de texto 4', 'Optionsfeld 2', 'Row1', 'Unnamed'])
    assert.equal(goodName(s), false, s);
  for (const s of ['Item 1', 'Address 2', 'Cell phone', 'Firma', 'Case number', 'Check #']) assert.equal(goodName(s), true, s);
});
test('a script is called known only when every word of it is known', async () => {
  for (const [js, known] of [
    ['AFSimple_Calculate("SUM", new Array ("a", "b"));', true],
    ['event.value = Number(this.getField("x").value) * 0.0825;', true],
    ['this["submit" + "Form"]("http://x")', false],
    ['var f = this.submit\\u0046orm; f("x")', false],
  ] as const) {
    const d = await PDFDocument.create();
    const f = d.getForm().createTextField('t');
    f.addToPage(d.addPage());
    f.acroField.dict.set(PDFName.of('AA'), d.context.obj({ C: { S: 'JavaScript', JS: PDFHexString.fromText(js) } }));
    assert.equal(activity(d).kept.length === 1, known, js);
  }
});
test('what is no PDF, or a broken one, is explained and does not stop the program', async () => {
  for (const b of [new TextEncoder().encode('hello'), new TextEncoder().encode('%PDF-1.7\n1 0 obj <<'), flat().slice(0, 9000)]) {
    const r = await checkPdf(b, 'x.pdf');
    assert.ok(r.verdict.length > 10);
    assert.notEqual(r.verdictKind, 'clean');
  }
});
test('the report holds no markup from the file', async () => {
  const r = await checkPdf(flat(), '<img src=x onerror=alert(1)>.pdf');
  const html = reportHtml({ name: r.name, title: '<script>x</script>', before: r, made: new Date(0), program: 'test' });
  assert.ok(!html.includes('<img') && !html.includes('<script'));
  assert.match(html, /default-src 'none'/);
});

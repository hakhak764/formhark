// Works on the built program: run "npm run build" first.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { at } from './help';

const run = (...a: string[]) => spawnSync(process.execPath, [at('bin/formhark-check.mjs'), ...a], { encoding: 'utf8' });
const dir = mkdtempSync(join(tmpdir(), 'formhark-'));
copyFileSync(at('assets/sample/permit-form.pdf'), join(dir, 'flat.pdf'));
copyFileSync(at('test/files/permit-form-accessible.pdf'), join(dir, 'repaired.pdf'));

test('exit codes: 0 nothing found, 1 barriers, 2 not readable', () => {
  assert.equal(run(join(dir, 'repaired.pdf')).status, 0);
  assert.equal(run(join(dir, 'flat.pdf')).status, 1);
  writeFileSync(join(dir, 'no.txt'), 'no');
  assert.equal(run(join(dir, 'no.txt')).status, 2);
  assert.equal(run(join(dir, 'missing.pdf')).status, 2);
  assert.equal(run().status, 2);
  assert.equal(run('--help').status, 0);
});
test('a folder is checked file by file, as text and as JSON', () => {
  const r = run(dir, '--json', '--say');
  const j = JSON.parse(r.stdout);
  assert.deepEqual(
    j.map((x: { name: string; verdictKind: string }) => [x.name, x.verdictKind]),
    [
      ['flat.pdf', 'blocked'],
      ['repaired.pdf', 'clean'],
    ],
  );
  assert.ok(j[1].spoken.length > 50);
});
test('a report is written once and never replaced without a word', () => {
  assert.equal(run(join(dir, 'flat.pdf'), '--report').status, 1);
  assert.ok(existsSync(join(dir, 'flat-report.html')));
  assert.equal(run(join(dir, 'flat.pdf'), '--report').status, 2);
  assert.equal(run(join(dir, 'flat.pdf'), '--report', '--force').status, 1);
  assert.deepEqual(
    readdirSync(dir)
      .filter((f) => f.endsWith('.pdf'))
      .sort(),
    ['flat.pdf', 'repaired.pdf'],
  );
});

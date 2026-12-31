// The report as one page that can be printed, sent, or read by a screen reader.
import { CheckResult, Finding, HUMAN_CHECKS } from './check';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export interface ReportInput {
  name: string;
  title: string;
  before: CheckResult;
  after?: CheckResult;
  human?: boolean[];
  /** the form was changed after these checks */
  stale?: boolean;
  notes?: string[];
  /** what the file did by itself or sent somewhere: taken out, and left in */
  active?: { removed: string[]; kept: string[] };
  made: Date;
  program: string;
}
const WORD = { ok: 'Fine', problem: 'Barrier', look: 'Look at this' } as const;

function row(f: Finding): string {
  const pages = f.pages?.length
    ? ` <span class="pages">Page${f.pages.length > 1 ? 's' : ''} ${f.pages.map((p) => p + 1).join(', ')}</span>`
    : '';
  const ex = f.examples?.length ? `<p class="ex">${f.examples.map(esc).join('; ')}</p>` : '';
  return `<li class="${f.status}"><p class="t"><strong>${WORD[f.status]}:</strong> ${esc(f.title)}${pages}</p><p>${esc(f.meaning)}</p>${ex}${f.rule ? `<p class="rule">${esc(f.rule)}</p>` : ''}</li>`;
}
const list = (r: CheckResult) => `<ul class="f">${r.findings.map(row).join('\n')}</ul>`;
const spoken = (r: CheckResult) =>
  `<ol class="say">${r.spoken
    .slice(0, 1500)
    .map(
      (s) => `<li${s.bad ? ' class="bad"' : ''}>${esc(s.say) || '(silence)'}${s.bad ? ` <span class="why">${esc(s.bad)}</span>` : ''}</li>`,
    )
    .join('\n')}</ol>`;

const items = (x: string[]) => `<ul>${x.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
const does = (a: ReportInput['active']) =>
  a && a.removed.length + a.kept.length
    ? `<h2>Things in the file that do something</h2>${a.removed.length ? `<p>Taken out of the new file:</p>${items(a.removed)}` : ''}${a.kept.length ? `<p>Still in the new file:</p>${items(a.kept)}` : ''}`
    : '';

export function reportHtml(r: ReportInput): string {
  const last = r.after ?? r.before;
  const done = r.human ?? [];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Accessibility report: ${esc(r.title || r.name)}</title>
<style>
:root{color-scheme:light}
body{font:17px/1.55 "Atkinson Hyperlegible Next","Atkinson Hyperlegible",Verdana,Arial,sans-serif;color:#0b1f33;background:#fff;margin:0}
main{max-width:50rem;margin:0 auto;padding:2.5rem 1.25rem 4rem}
h1{font-size:2rem;line-height:1.2;margin:0 0 .4rem}h2{font-size:1.35rem;margin:2.4rem 0 .6rem}
p{margin:.2rem 0}.meta{color:#42566a}
.verdict{border-left:.5rem solid #ffc72c;background:#fff8e3;padding:1rem 1.2rem;margin:1.6rem 0;font-size:1.15rem}
table{border-collapse:collapse;width:100%;margin:.8rem 0}th,td{border-bottom:1px solid #c5d0da;text-align:left;padding:.5rem .6rem .5rem 0}
ul.f{list-style:none;padding:0}ul.f li{border-top:1px solid #c5d0da;padding:.8rem 0 .9rem}
.problem .t strong{color:#8f2a00}.ok .t strong{color:#12603a}.look .t strong{color:#1b4f9c}
ul:not(.f) li{overflow-wrap:anywhere}
.pages,.rule{color:#42566a;font-size:.9rem}.ex{font-size:.95rem}
ol.say{padding-left:2.2rem}ol.say li{padding:.15rem 0}.bad{background:#fff1e8}.why{color:#8f2a00}
@media print{main{max-width:none;padding:0}ul.f li,ol.say li{break-inside:avoid}}
</style>
</head>
<body>
<main>
<h1>Accessibility report</h1>
<p class="meta">${esc(r.title || r.name)}<br>File: ${esc(r.name)}, ${last.pages} ${last.pages === 1 ? 'page' : 'pages'}, ${last.fields} ${last.fields === 1 ? 'field' : 'fields'}<br>Made on ${r.made.toISOString().slice(0, 10)} with ${esc(r.program)}</p>
<p class="verdict">${esc(last.verdict)}</p>
${
  r.after
    ? `<h2>Before and after</h2>
<table><thead><tr><th scope="col">Question</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>
<tr><th scope="row">Barriers found by the program</th><td>${r.before.problems}</td><td>${r.after.problems}</td></tr>
<tr><th scope="row">Fields that can be filled in</th><td>${r.before.fields}</td><td>${r.after.fields}</td></tr>
</tbody></table>`
    : ''
}
<h2>${r.after ? 'The new file' : 'What the program found'}</h2>
${list(last)}
<h2>What a person has to check</h2>
<p>A program finds only part of all barriers. These points need a person.</p>
${r.stale ? '<p><strong>The form was changed after these checks.</strong></p>' : ''}<ul>${HUMAN_CHECKS.map((h, i) => `<li>${done[i] ? '<strong>Done:</strong>' : '<strong>Open:</strong>'} ${esc(h)}</li>`).join('\n')}</ul>
${r.notes?.length ? `<h2>Notes about this file</h2><ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
${does(r.active)}
<h2>What a screen reader says</h2>
<p>This is a simulation. Real screen readers use other words and let the listener jump around.</p>
${spoken(last)}
${r.after ? `<h2>The original file, for comparison</h2>${list(r.before)}` : ''}
<p class="meta">This report describes the state of one file on one day. It is not a certificate and not legal advice.</p>
</main>
</body>
</html>
`;
}

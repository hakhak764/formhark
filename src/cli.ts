// The free checker on the command line. Every file gets a process of its own, so that a file that never ends stops only itself.
import { fork } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkPdf, CheckResult, HUMAN_CHECKS } from './check/check';
import { reportHtml } from './check/report';
import { NOTICES } from './embedded';

declare const __VERSION__: string;
const HELP = `Formhark Check ${__VERSION__}

  formhark-check FILE.pdf | FOLDER ...    say what keeps a screen reader user out

  -s, --say              print what a screen reader says
      --json             print the result as JSON
      --report           write a report beside each file: FILE-report.html
      --force            replace reports that are already there
      --timeout SECONDS  give up on a file after this time (default: 60)
  -h, --help
  -v, --version
      --licenses         the terms of the works of other people inside

Nothing is sent anywhere and no PDF is changed.
Exit code: 0 no barrier found, 1 barriers found, 2 a file could not be read.
`;
const MAX = 60 * 1024 * 1024;
/** Text from a PDF can hold signs that steer a terminal, and line breaks that look like lines of this program. */
const plain = (s: string) =>
  s
    .replace(/[\r\n\t\v\f\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '\ufffd');
const out = (s = '') => console.log(plain(s));
const SIGN = { ok: ' ok  ', problem: ' !!  ', look: ' ??  ' } as const;

interface Job {
  file: string;
  say: boolean;
  json: boolean;
  report?: string;
}
type Answer = { code: number; json: unknown };

function print(r: CheckResult, say: boolean) {
  out(`${r.name}: ${r.verdict}`);
  for (const f of r.findings) {
    out(`${SIGN[f.status]}${f.title}${f.pages?.length ? ` (page ${f.pages.map((p) => p + 1).join(', ')})` : ''}`);
    if (f.status !== 'ok' && f.examples?.length) out(`       ${f.examples.join('; ')}`);
  }
  if (r.verdictKind === 'clean') {
    out('  For a person to check:');
    for (const h of HUMAN_CHECKS) out(`       ${h}`);
  }
  if (say) for (const s of r.spoken) out(`  ${String(s.page + 1).padStart(3)}  ${s.say}${s.bad ? `   [${s.bad}]` : ''}`);
  out();
}
async function one(job: Job): Promise<Answer> {
  let bytes: Uint8Array;
  try {
    if (statSync(job.file).size > MAX) throw new Error('The file is larger than 60 MB.');
    bytes = new Uint8Array(readFileSync(job.file));
  } catch (e) {
    const why = /60 MB/.test(String(e)) ? 'the file is larger than 60 MB.' : 'the file could not be opened.';
    console.error(plain(`${job.file}: ${why}`));
    return { code: 2, json: { file: job.file, error: why } };
  }
  const r = await checkPdf(bytes, basename(job.file));
  if (job.report)
    writeFileSync(
      job.report,
      reportHtml({ name: r.name, title: r.title ?? '', before: r, made: new Date(), program: `Formhark Check ${__VERSION__}` }),
    );
  if (!job.json) print(r, job.say);
  return {
    code: r.verdictKind === 'unreadable' ? 2 : r.problems ? 1 : 0,
    json: { file: job.file, ...r, spoken: job.say ? r.spoken : undefined, report: job.report },
  };
}
const apart = (job: Job, seconds: number): Promise<Answer> =>
  new Promise((done) => {
    const p = fork(fileURLToPath(import.meta.url), [], {
      env: { ...process.env, FORMHARK_JOB: '1' },
      execArgv: ['--max-old-space-size=2048'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    let answer: Answer | undefined;
    let late = false;
    const clock = setTimeout(() => {
      late = true;
      p.kill('SIGKILL');
    }, seconds * 1000);
    p.on('message', (m) => (answer = m as Answer));
    p.on('error', () => undefined);
    p.on('close', () => {
      clearTimeout(clock);
      if (answer) return done(answer);
      const why = late ? `gave up after ${seconds} seconds.` : 'the file needs more memory than a form should.';
      console.error(plain(`${job.file}: ${why}`));
      done({ code: 2, json: { file: job.file, error: why } });
    });
    p.send(job);
  });
function collect(paths: string[]): string[] {
  const all = paths.flatMap((p) =>
    existsSync(p) && statSync(p).isDirectory()
      ? readdirSync(p)
          .filter((f) => /\.pdf$/i.test(f))
          .sort()
          .map((f) => join(p, f))
      : [p],
  );
  return [...new Map(all.map((f) => [resolve(f), f])).values()];
}
async function main(argv: string[]): Promise<number> {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      say: { type: 'boolean', short: 's' },
      json: { type: 'boolean' },
      report: { type: 'boolean' },
      force: { type: 'boolean' },
      timeout: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      licenses: { type: 'boolean' },
    },
  });
  if (o.version) return (console.log(__VERSION__), 0);
  if (o.licenses) return (console.log(NOTICES), 0);
  // "formhark-check check FILE" is understood too
  if (positionals[0] === 'check' && !existsSync('check')) positionals.shift();
  if (o.help || !positionals.length) return (console.log(HELP), o.help ? 0 : 2);
  const seconds = o.timeout === undefined ? 60 : +o.timeout;
  if (!(seconds >= 1 && seconds <= 3600)) return (console.error('--timeout is a number of seconds from 1 to 3600.'), 2);
  const files = collect(positionals);
  if (!files.length) return (console.error('No PDF file found.'), 2);
  let code = 0;
  const all: unknown[] = [];
  for (const file of files) {
    const report = o.report ? join(dirname(file), basename(file).replace(/\.pdf$/i, '') + '-report.html') : undefined;
    if (report && existsSync(report) && !o.force) {
      console.error(plain(`${report} is already there. Use --force to replace it.`));
      code = 2;
      continue;
    }
    const a = await apart({ file, say: !!o.say, json: !!o.json, report }, seconds);
    all.push(a.json);
    code = Math.max(code, a.code);
  }
  if (o.json) console.log(JSON.stringify(all, null, 2).replace(/[\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '\ufffd'));
  return code;
}
if (process.env.FORMHARK_JOB && process.send)
  process.once('message', async (job: Job) => {
    let a: Answer;
    try {
      a = await one(job);
    } catch {
      console.error(plain(`${job.file}: the report could not be written.`));
      a = { code: 2, json: { file: job.file, error: 'the report could not be written.' } };
    }
    process.send?.(a, () => process.disconnect?.());
  });
else
  main(process.argv.slice(2)).then(
    (c) => (process.exitCode = c),
    (e) => {
      console.error(e instanceof Error ? plain(e.message) : 'Something went wrong.');
      process.exitCode = 2;
    },
  );

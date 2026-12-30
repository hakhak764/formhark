// A trial run of every new file in a second thread. A PDF can be built so that reading it never ends.
// There, such a file is stopped after a while; in the page itself it would freeze everything that is open.

/** Seconds without any news from the trial run. */
const PATIENCE = 20;
const MOST = 90;
export const TOO_LONG = 'This file takes too long to read. It may be damaged, or built to slow programs down. It was not opened.';

/** Text of the program, so that the second thread runs the same code. No other file is loaded. */
let program = '';
export const setProgram = (s: string) => (program = s);

export type News = { step: string } | { end: true };
export interface Job {
  name: string;
  bytes: Uint8Array;
}

/** True when the file can be read in the page. Also true when the browser has no second thread to offer. */
export function dryRun(name: string, bytes: Uint8Array, patience = PATIENCE): Promise<boolean> {
  if (!program || typeof Worker === 'undefined') return Promise.resolve(true);
  return new Promise((done) => {
    let w: Worker;
    let url = '';
    try {
      url = URL.createObjectURL(new Blob([program], { type: 'text/javascript' }));
      w = new Worker(url);
    } catch {
      if (url) URL.revokeObjectURL(url);
      return done(true);
    }
    const start = Date.now();
    let heard = 0;
    let last = start;
    const end = (ok: boolean) => {
      clearInterval(clock);
      w.terminate();
      URL.revokeObjectURL(url);
      done(ok);
    };
    const clock = setInterval(() => {
      const now = Date.now();
      // a thread that never says a word was not allowed to start: the page has to do without it
      if (!heard && now - start > 8000) end(true);
      else if (heard && (now - last > patience * 1000 || now - start > MOST * 1000)) end(false);
    }, 250);
    w.onmessage = (e: MessageEvent<News>) => {
      heard++;
      last = Date.now();
      if ('end' in e.data) end(true);
    };
    w.onerror = (e) => {
      e.preventDefault?.();
      // before the first word the browser refused the thread, after it the file broke it
      end(!heard);
    };
    w.postMessage({ name, bytes } satisfies Job);
  });
}

/** The other side: does everything with the file that the page would do, and throws the result away. */
export function serve(run: (job: Job, tell: (step: string) => void) => Promise<void>) {
  const me = globalThis as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage(n: News): void };
  me.onmessage = async (e) => {
    me.postMessage({ step: 'start' });
    try {
      await run(e.data, (step) => me.postMessage({ step }));
    } catch {
      /* the page meets the same fault and explains it */
    }
    me.postMessage({ end: true });
  };
}

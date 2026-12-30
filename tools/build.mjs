// Builds the two things that ship: one HTML page for the browser and one program for the command line.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { notices } from './notices.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => join(root, ...p);
const read = (f) => readFileSync(at(f), 'utf8');
const version = JSON.parse(read('package.json')).version;
const zip = (b) => deflateRawSync(b, { level: 9 }).toString('base64');
const inside = (page) => ({
  name: 'inside',
  setup(b) {
    b.onResolve({ filter: /\/embedded$/ }, () => ({ path: 'embedded', namespace: 'inside' }));
    b.onLoad({ filter: /.*/, namespace: 'inside' }, () => ({
      resolveDir: root,
      loader: 'js',
      contents: `import { inflateSync } from 'fflate';
const open = (s) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return inflateSync(u); };
export const NOTICES = new TextDecoder().decode(open(${JSON.stringify(zip(notices(page)))}));
export const sample = () => open(${JSON.stringify(page ? zip(readFileSync(at('assets/sample/permit-form.pdf'))) : 'AwA=')});`,
    }));
  },
});
const shared = {
  bundle: true,
  minify: true,
  write: false,
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'error',
  define: { __VERSION__: JSON.stringify(version) },
};

const js = (
  await build({
    ...shared,
    entryPoints: [at('src/web/main.ts')],
    format: 'iife',
    platform: 'browser',
    target: ['chrome110', 'firefox115', 'safari16.4'],
    plugins: [inside(true)],
  })
).outputFiles[0].text
  .replace(/<\/(script)/gi, '<\\/$1')
  .replace(/<!--/g, '<\\!--');
const face = 'node_modules/@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-';
const fonts = [400, 600, 700]
  .map(
    (w) =>
      `@font-face{font-family:Hyper;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${readFileSync(at(`${face}${w}-normal.woff2`)).toString('base64')})}`,
  )
  .join('\n');
const hash = `'sha256-${createHash('sha256').update(js, 'utf8').digest('base64')}'`;
// the browser itself refuses every connection: the promise on the page, enforced
const csp = `default-src 'none'; script-src ${hash}; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; worker-src blob:; form-action 'none'; base-uri 'none'`;
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>PDF form accessibility checker, free and offline: Formhark Check</title>
<meta name="description" content="Find out whether a person who uses a screen reader can fill in your PDF form. Free, open source, and nothing is uploaded.">
<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(read('assets/logo/icon.svg')).toString('base64')}">
<style>${fonts}
${read('src/web/style.css')}</style>
</head>
<body>
<template id="logo">${read('assets/logo/symbol-on-dark.svg').trim().replace(' role="img" aria-label="Formhark"', ' aria-hidden="true"')}</template>
<div id="app"></div>
<noscript><p style="padding:2rem">Formhark Check needs JavaScript. It runs on this computer only.</p></noscript>
<script>${js}</script>
</body>
</html>
`;
mkdirSync(at('docs'), { recursive: true });
mkdirSync(at('bin'), { recursive: true });
writeFileSync(at('docs/check.html'), page);
const cli = await build({
  ...shared,
  entryPoints: [at('src/cli.ts')],
  format: 'esm',
  platform: 'node',
  target: 'node20',
  plugins: [inside(false)],
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
writeFileSync(at('bin/formhark-check.mjs'), cli.outputFiles[0].text, { mode: 0o755 });
writeFileSync(at('THIRD-PARTY-NOTICES.txt'), notices(true));
copyFileSync(at('assets/sample/permit-form.pdf'), at('docs/sample-permit-form.pdf'));
console.log(
  `docs/check.html ${(Buffer.byteLength(page) / 1024).toFixed(0)} KB\nbin/formhark-check.mjs ${(cli.outputFiles[0].text.length / 1024).toFixed(0)} KB`,
);

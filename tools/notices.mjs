// Collects the licenses of everything that travels inside the program.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const text = (f) =>
  readFileSync(join(root, f), 'utf8')
    .replace(/\r/g, '')
    .replace(/[ \t]+$/gm, '')
    .trim();
const version = (p) => JSON.parse(readFileSync(join(root, 'node_modules', p, 'package.json'), 'utf8')).version;
const npm = (p, what, file = 'LICENSE') => [
  `${what} ${version(p)}`,
  `https://www.npmjs.com/package/${p}`,
  text(`node_modules/${p}/${file}`),
];
const own = (what, where, file) => [what, where, text(`assets/licenses/${file}.txt`)];

/** page: with the letters that only the page contains */
export function notices(page = true) {
  const parts = [
    npm('@cantoo/pdf-lib', 'pdf-lib, edition of Cantoo Scribe', 'LICENSE.md'),
    ['UPNG.js, part of pdf-lib', 'https://github.com/photopea/UPNG.js', text('node_modules/@cantoo/pdf-lib/src/packages/upng/LICENSE')],
    npm('@pdf-lib/standard-fonts', 'Standard Fonts', 'LICENSE.md'),
    own(
      'Widths of the 14 standard fonts, from the Adobe AFM files. They were packed into another format.',
      'https://github.com/Hopding/standard-fonts',
      'afm',
    ),
    npm('culori', 'culori'),
    npm('node-html-better-parser', 'node-html-better-parser'),
    npm('html-entities', 'html-entities'),
    npm('fflate', 'fflate'),
    npm('pako', 'pako'),
    own('The parts of pako that come from zlib', 'https://github.com/nodeca/pako', 'zlib'),
    npm('tslib', 'tslib', 'CopyrightNotice.txt'),
    own('Adobe Glyph List. It was shortened and packed into another format.', 'https://github.com/adobe-type-tools/agl-aglfn', 'agl'),
    ...(page
      ? [
          [
            `Atkinson Hyperlegible Next, the letters of the page, SIL Open Font License 1.1`,
            'https://github.com/googlefonts/atkinson-hyperlegible-next',
            text('node_modules/@fontsource/atkinson-hyperlegible-next/LICENSE'),
          ],
        ]
      : []),
  ];
  const line = '='.repeat(78);
  return `Formhark Check contains the works listed here. Their authors have nothing to do\nwith it and do not recommend it. Formhark Check itself is under the MIT license.\n\n${parts
    .map(([what, where, t], i) => `${line}\n${i + 1}. ${what}\n${where}\n${line}\n\n${t}\n`)
    .join('\n')}`;
}

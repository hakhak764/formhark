// This repository is public. The paid program lives elsewhere, and nothing of it may land here by mistake.
// The one exception is docs/demo.html, the demo edition as a finished file.
// Every file is on this list. A new file is added here by hand, after a look at what is in it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = `
.gitattributes .gitignore .prettierignore .prettierrc.json
.github/ISSUE_TEMPLATE/bug.yml .github/ISSUE_TEMPLATE/config.yml .github/ISSUE_TEMPLATE/idea.yml
.github/ISSUE_TEMPLATE/wrong-result.yml .github/pull_request_template.md .github/workflows/test.yml
CHANGELOG.md CONTRIBUTING.md LICENSE README.md SECURITY.md THIRD-PARTY-NOTICES.txt
package-lock.json package.json tsconfig.json
assets/licenses/afm.txt assets/licenses/agl.txt assets/licenses/zlib.txt
assets/logo/icon.svg assets/logo/symbol-on-dark.svg assets/logo/symbol-on-light.svg
assets/sample/permit-form.pdf assets/sample/seal.png
bin/formhark-check.mjs
docs/.nojekyll docs/check.html docs/demo-license.txt docs/demo.html docs/index.html docs/sample-permit-form.pdf
docs/sample-web-form.html docs/site.css docs/guide/checks.md docs/guide/results.md docs/guide/purchasing.md
src/check/active.ts src/check/check.ts src/check/report.ts src/check/speak.ts src/cli.ts src/embedded.d.ts
src/read/budget.ts src/read/content.ts src/read/fonts.ts src/read/forms.ts src/read/geom.ts src/read/glyphdata.ts
src/read/interpret.ts src/read/symbolcodes.ts src/read/tags.ts
src/web/dom.ts src/web/guard.ts src/web/main.ts src/web/style.css src/web/voice.ts
test/check.test.ts test/cli.test.ts test/files/permit-form-accessible.pdf test/help.ts test/page.test.ts
tools/build.mjs tools/clean.mjs tools/notices.mjs`
  .trim()
  .split(/\s+/);
const PICTURE = /^docs\/img\/[a-z0-9-]+\.(png|svg|woff2)$/;
const PAID = 'formhark: paid' + ' program';

const bad = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || (dir === root && f === '.git')) continue;
    const p = join(dir, f);
    const name = relative(root, p).split(sep).join('/');
    if (statSync(p).isDirectory()) walk(p);
    else if (!FILES.includes(name) && !PICTURE.test(name)) bad.push(`${name}: is not on the list in tools/clean.mjs`);
    else if (name !== 'docs/demo.html' && readFileSync(p).includes(PAID)) bad.push(`${name}: is made from the paid program`);
  }
};
walk(root);
const demo = join(root, 'docs/demo.html');
if (existsSync(demo) && !readFileSync(demo, 'utf8').includes('<meta name="edition" content="demo">'))
  bad.push('docs/demo.html: is not the demo edition');
if (bad.length) {
  console.error(`Not fit to publish:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log('Every file is on the list, and nothing of the paid program is among them.');

<p align="center">
  <a href="https://hakhak764.github.io/formhark/"><img src="docs/img/hero.png" alt="Formhark. Your PDF form, ready for people who listen. Left: a printed form with empty lines, which a screen reader cannot fill in. Right: the same form with named fields." width="100%"></a>
</p>

<h1 align="center">Formhark Check</h1>

<p align="center"><strong>Can a person who uses a screen reader fill in this PDF form?</strong><br>
A free checker that answers in seconds, on your own computer.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-ffc72c?labelColor=0b1f33" alt="License: MIT"></a>
  <a href="https://github.com/hakhak764/formhark/actions/workflows/test.yml"><img src="https://github.com/hakhak764/formhark/actions/workflows/test.yml/badge.svg" alt="State of the tests"></a>
  <img src="https://img.shields.io/badge/upload-none-ffc72c?labelColor=0b1f33" alt="No upload">
  <img src="https://img.shields.io/badge/node-20_or_newer-ffc72c?labelColor=0b1f33" alt="Node 20 or newer">
</p>

<p align="center">
  <a href="https://hakhak764.github.io/formhark/check.html"><strong>Open the checker</strong></a> ·
  <a href="https://hakhak764.github.io/formhark/">Home page</a> ·
  <a href="docs/guide/checks.md">What it checks</a> ·
  <a href="docs/guide/results.md">Test results</a> ·
  <a href="docs/guide/purchasing.md">For purchasing and IT</a>
</p>

---

A form can look perfect and still be closed to a person who cannot see it: the lines are only drawn, nothing can be typed, and the screen reader says “Full name Phone” and stops there. **Formhark Check** opens the PDF, lists what stands in the way, says what each point means for the person filling it in, and shows the form as a screen reader would read it out.

## Try it in 60 seconds

**In the browser.** Open the [checker](https://hakhak764.github.io/formhark/check.html), press **Try it with a sample form**, then drop your own PDF on the page. The page may not connect to anything: you can switch the internet off first.

**On the command line.** You need Node.js 20 or newer, and nothing else. There is no install step, because the program is one file in this repository.

```bash
git clone https://github.com/hakhak764/formhark.git
cd formhark
node bin/formhark-check.mjs docs/sample-permit-form.pdf
```

```text
sample-permit-form.pdf: A person who uses a screen reader cannot fill in this form.
 !!  This looks like a form, but it has no field to type in.
 !!  The file has no tags.
 !!  The title of the document is only a file name: “Microsoft Word - eventpermit_v7_FINAL.doc”.
 !!  The language is not set.
 !!  2 fonts are missing from the file.
       Helvetica-Bold; Helvetica
 ok  The text is real text, not a picture.
```

The town and the form are invented.

## Hear the difference

`--say` prints the form the way a screen reader reads it.

<table>
<tr><th align="left">The flat form</th><th align="left">The same form, repaired</th></tr>
<tr valign="top"><td><img src="docs/img/who-before.png" alt="Printed words with empty lines" width="380"></td><td><img src="docs/img/who-after.png" alt="The same words, with a field on every line" width="380"></td></tr>
<tr valign="top"><td>

```text
1. Who is asking
Full name Phone
Mailing address
```

</td><td>

```text
Heading level 2, 1. Who is asking
Full name, edit, blank
Phone, edit, blank
Mailing address, edit, blank
```

</td></tr>
</table>

## What it looks at

| Part of the form   | What is asked                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fields**         | Is there anything to fill in? Does every field have a name that makes sense when you only hear it? Do two fields share one name? Does a field lie on printed words? |
| **Structure**      | Tags, headings and their levels, tables with marked titles, lists, text outside the tags                                                                            |
| **Order**          | Is each question read before its field? Does the Tab key follow the same path?                                                                                      |
| **The file**       | Title, language, missing fonts, pictures without a description, pages that are only a photo                                                                         |
| **Hidden actions** | Scripts, buttons that send answers to an address, attached files                                                                                                    |

Each finding names the requirement behind it in WCAG or PDF/UA-1. The [full list](docs/guide/checks.md) says how each one is found and where it can be wrong.

## For a whole folder, or for your build

```bash
node bin/formhark-check.mjs forms/ --report     # one report in HTML beside every form
node bin/formhark-check.mjs forms/ --json       # for other programs
```

| Exit code | Meaning                  |
| --------- | ------------------------ |
| `0`       | no barrier found         |
| `1`       | barriers found           |
| `2`       | a file could not be read |

Every file is checked in a process of its own, with a time limit, so one broken PDF does not stop the rest.

<details>
<summary><strong>In GitHub Actions</strong></summary>

```yaml
- uses: actions/checkout@v6
  with: { repository: hakhak764/formhark, path: formhark }
- run: node formhark/bin/formhark-check.mjs public/forms --json > forms.json
```

</details>

## What it cannot tell you

- **A clean result is no certificate.** A program finds only part of all barriers. It cannot judge whether a name is the right one, only whether it is there and looks usable. The checker lists what a person still has to look at.
- **No scans.** It says that a page is only a picture. It does not read the picture.
- **No protected files.** Remove the password first.
- **It imitates no particular screen reader.** NVDA, JAWS and VoiceOver each word things in their own way.
- **It is new.** It was run over some 900 public PDF files and over forms made to break it. No screen reader and no blind person has confirmed its words yet. If it is wrong about your form, [please say so](https://github.com/hakhak764/formhark/issues/new/choose), without attaching private data.

## And who repairs the form?

You can, by hand, with a good PDF editor. Or with **[Formhark](https://hakhak764.github.io/formhark/)**, the app by the same maker: it finds the blanks in a flat form, turns them into named fields and writes the tags, also on your own computer. It can write the same form as a web page for the phone: [see a sample](https://hakhak764.github.io/formhark/sample-web-form.html). The app is sold and is not part of this repository. Its [demo](https://hakhak764.github.io/formhark/demo.html) is free: it opens, corrects, checks and saves your own forms one at a time, with “Demo copy” written across every page.

## Privacy

No upload, no account, no counting of visitors, no cookies. The page is one HTML file whose security policy forbids every connection. [SECURITY.md](SECURITY.md) explains how to check that yourself.

## Build and test

```bash
npm ci
npm run all     # types, build, tests
```

| Folder                  | Content                                   |
| ----------------------- | ----------------------------------------- |
| `src/read`              | reads the PDF: fields, words, tags, fonts |
| `src/check`             | finds the barriers and speaks the form    |
| `src/web`, `src/cli.ts` | the page and the command line             |
| `docs`                  | the website, with the built checker       |
| `test`                  | the tests and their forms                 |

Contributions are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) says how, and a form that the checker gets wrong is the most useful one.

## License

The checker is under the [MIT license](LICENSE): use it, change it, build it into your own product. Works of other people inside it are listed in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). `docs/demo.html` is the demo of the paid app and has [its own license](docs/demo-license.txt). The name Formhark and the logo stay with the maker.

<p align="center"><br><img src="docs/img/icon.svg" alt="" width="56"><br><strong>Built by Hakim Balghouthi</strong></p>

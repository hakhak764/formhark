# Helping with Formhark Check

Thank you. The most useful thing you can send is **a form that the checker gets wrong**.

## A form that goes wrong

1. Take out everything private first. If the form cannot be shown, describe the place: “two check boxes in a table cell, the words are above them”.
2. Open an [issue](https://github.com/hakhak764/formhark/issues/new/choose) and choose **A form that is judged wrongly**.
3. Say what the checker said, and what is true. If you use a screen reader, tell us which one, and what you heard. That counts more than any rule.

## Code

You need Node.js 22 or newer to run all tests. The finished program works from version 20 on.

```bash
npm ci
npm run all        # types, build, tests
npm run format
```

- Write a test first that fails without your change. Small PDFs are drawn in the tests themselves, see `test/help.ts`.
- A finding is written for the person who has to fix the form: what is wrong, and what it means for somebody who only listens. No codes without words.
- A false alarm is as bad as a miss. When the program cannot be sure, the finding is marked “look at this” and not “problem”.
- Nothing may connect to the internet. The page forbids it and a test checks it.
- `docs/check.html`, `bin/formhark-check.mjs` and `THIRD-PARTY-NOTICES.txt` are built. Change `src/` and run `npm run build`.
- New libraries need a good reason and a license that allows use in products that are sold.

By sending a change you agree that it is published under the [MIT license](LICENSE) of this repository.

## Be kind

Many people who report a barrier have just been locked out by a form. Listen first. Rude or belittling comments are removed.

# Test results

Every number here says whether the program had seen the forms before. Only the first sight counts, because a program can always be fitted to forms that it knows.

## The app on real public forms

In December 2026 we took public forms that are already fillable (tax, court, immigration, benefits), removed their fields, and let the app find them again. The fields of the office are the answer key. These files are not part of this repository.

| Set, on first sight                                      | Places to fill in | Version 1.0 found | Version 1.1 found |
| -------------------------------------------------------- | ----------------- | ----------------- | ----------------- |
| 26 forms                                                 | 2,316             | 61.0%             | 84.4%             |
| 29 other forms, after the corrections from the first set | 3,910             | 65.1%             | 90.3%             |

What this means for you: on a crowded government form expect about one place in ten that you add by hand, and about one field in twenty that you remove. Simple forms of a town or a school come out better.

What else we counted, on 109 real files, after the corrections (so not first sight): 1 field in 100 is read before its question, and 2 in 100 have no useful name. The app lists both, so that you can put them right before you save.

**Weak spots today:** boxes that stand in a sentence without a label of their own, tax tables with rows of dots, titles printed sideways, forms whose lines are part of a background picture.

## The saved files, tested by somebody else's program

[veraPDF](https://verapdf.org/) tests what a machine can test of the PDF/UA-1 standard.

- We ran the app over 907 public PDF files of every kind and age, not only forms. 51 were refused with a reason, most of them because they are protected.
- The app writes the PDF/UA mark only when it finds nothing against it. It did so for 376 files. veraPDF agrees for 366 of them. The others have faults inside their old fonts, which the app does not see.
- Five web pages of forms were filled in, and the five PDFs that came out all pass.

## Invented forms

Three sets of forms, drawn one after the other, each counted on first sight with version 1.0:

| Set                                                                | Places | Found | Fields too many |
| ------------------------------------------------------------------ | ------ | ----- | --------------- |
| 1. Sixteen ordinary forms                                          | 1,169  | 87.6% |                 |
| 2. Twelve hard forms: typed lines, three languages, crowded tables | 1,055  | 80.9% |                 |
| 3. Ten ordinary forms, after the corrections from sets 1 and 2     | 719    | 719   | 4               |

In set 3, 91.4% of the names were the ones that a person had written down beforehand. The others were longer, shorter or wrong, which is why the app shows every name before it saves.

## The checker

The tests in this repository check, among other things, that

- the flat sample form is refused, with its five problems, and the repaired one is passed
- in the repaired form every field is read together with its question
- names made up by programs count as no name, and names given by people are left alone
- a damaged file, or a file that is no PDF, is explained and does not stop the program
- text from a PDF cannot become part of a report
- only a voice of your own computer reads aloud, and nothing goes out from the page
- every control of the page has a name
- the exit codes are the ones in the README

The badge at the top of the README shows whether they pass today. The code of each version was also reviewed by AI tools that had not written it. For version 1.1 they found twelve faults, all corrected before the release, each with a test that keeps it away.

**Not tested yet:** NVDA, JAWS or VoiceOver reading the saved files, Adobe Acrobat, a real phone, and Firefox and Safari by hand. The page and the app were tried by hand in Chromium, the base of Chrome and Edge.

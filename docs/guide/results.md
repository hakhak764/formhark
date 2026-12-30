# Test results

All forms named here are invented. No real form, no real office and no real person was used.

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

The badge at the top of the README shows whether they pass today.

Before the first version, the code was reviewed twice and its safety once, with AI tools that had not written it and with 59 further forms that were built to mislead the program. What they found was corrected.

**Not tested yet:** a large collection of forms from real offices, and a comparison with NVDA, JAWS or VoiceOver reading the same files. The page and the app were tried by hand in Chromium, the base of Chrome and Edge. Firefox and Safari still have to be tried by hand.

## The app that repairs forms

The app is a separate product. Its numbers stand here because the home page mentions them. Three sets of forms were drawn one after the other, and each was counted on **first sight**, before the program was changed because of it:

| Set | Blanks | Found | Fields too many |
|---|---|---|---|
| 1. Sixteen ordinary forms | 1,169 | 87.6% | |
| 2. Twelve hard forms: typed lines, three languages, crowded tables | 1,055 | 80.9% | |
| 3. Ten ordinary forms, after the corrections from sets 1 and 2 | 719 | 719 | 4 |

In set 3, 91.4% of the names were the ones that a person had written down beforehand. The others were longer, shorter or wrong, which is why the app shows every name before it saves.

The files that the app saved from the three sets, and from the sample forms, were then tested with veraPDF 1.30 for PDF/UA-1: 50 of 50 pass its machine tests. Of 59 forms that were built to mislead the program, 57 pass; for the other two the app itself said that barriers remain, and left out the mark that claims conformity.

A form from a real office can be harder than all of these.

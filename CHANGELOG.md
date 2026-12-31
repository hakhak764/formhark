# Changes

## 1.1.0

**The checker**

- New finding: signs without a letter behind them, or without a shape in the font. A screen reader cannot say them.
- Fields are matched to their own page also when all pages share one list of fields.
- The report says when a form was changed after it was checked.

**The app** (sold separately, the demo is in `docs/demo.html`)

- Finds more: 90.3% of the places on 29 real public forms that it had not seen before. Version 1.0 found 65.1% on the same forms. [Test results](docs/guide/results.md)
- Reads forms in two columns one column after the other, and tax forms line by line with their own boxes
- Corrected: in some files with several pages, the fields of all pages were put on every page
- New: a web page of the form, which gives people the filled PDF
- New: a record of the work on many forms, as a table and as a page
- More careful with the PDF/UA mark: it is held back when the letters of a font cannot be trusted
- Twelve faults found by a review of the new parts, corrected before the release

## 1.0.0

First version: the page, the command line program, reports in HTML and results in JSON.

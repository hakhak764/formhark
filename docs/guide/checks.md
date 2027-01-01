# What Formhark Check looks at

Every finding has one of three states:

- **problem**: stands in the way of a person who listens or who uses only the keyboard
- **look at this**: may be fine, a person has to decide
- **ok**: looked at, nothing found

The first line of a result sums it up. _Cannot fill in this form_ means that there is nothing to type in, or that nothing can be read. _Barriers_ means that some points are in the way. _No barrier found by the program_ means only that: the list at the end of this page is still to be done by a person.

## Can it be filled in?

| Finding                  | How it is found                                                                                      | Where it can be wrong                                        | Behind it         |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------- |
| A form with no field     | Four or more places that look like blanks (lines, empty boxes, check boxes) and no field in the file | Tables and ruled pages that nobody has to fill in            | WCAG 2.1.1, 4.1.2 |
| Lines without a field    | The same places, in a form that has some fields                                                      | “For office use only” lines                                  |                   |
| Field on printed words   | The place where a person types covers words                                                          | Hints that belong inside the blank. “mm/dd/yyyy” is allowed. | WCAG 1.4.3        |
| Fields already filled in | A field has a value                                                                                  | Values that are meant to be there                            |                   |

## Can it be heard?

| Finding                          | How it is found                                                                 | Where it can be wrong                                       | Behind it                                 |
| -------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------- |
| Fields without a useful name     | No description, or one that a program made up, such as “Text1” or “Check Box 7” | It cannot tell whether a good-looking name is the right one | WCAG 1.3.1, 3.3.2, 4.1.2, PDF/UA-1 7.18.1 |
| Fields that share a name         | Two different fields sound the same                                             |                                                             | WCAG 2.4.6, 3.3.2                         |
| A radio button that stands alone | A round button without a second one                                             |                                                             | WCAG 1.3.1                                |
| Scanned page                     | One picture covers the page and there is no text                                |                                                             | WCAG 1.1.1, 1.4.5                         |
| Text without letters behind it   | The font does not say which letter a sign stands for                            |                                                             | PDF/UA-1 7.21.7                           |
| Signs that cannot be trusted     | A sign has no letter that can be spoken, or no shape in the font                | Ornaments that say nothing anyway                           | PDF/UA-1 7.21.7, 7.21.8                   |

## Is it in order?

| Finding                            | How it is found                                                          | Where it can be wrong                                                 | Behind it                          |
| ---------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------- | ---------------------------------- |
| No tags, or text outside the tags  | The structure of the file is read and compared with the text on the page |                                                                       | WCAG 1.3.1, PDF/UA-1 7.1           |
| Field without a place in the order | The field is missing in the structure                                    |                                                                       | WCAG 1.3.2, 2.4.3, PDF/UA-1 7.18.4 |
| Field read before its question     | The words to the left of a field come after it in the structure          | Unusual layouts, with the question under or to the right of the field | WCAG 1.3.2                         |
| Tab key                            | The page does not say that Tab follows the structure                     |                                                                       | WCAG 2.4.3, PDF/UA-1 7.18.3        |
| Headings                           | None at all, or a level is skipped                                       | Whether a heading is a good one                                       | WCAG 1.3.1, 2.4.6                  |
| Tables without marked titles       | No cell is marked as a title for others                                  | Tables that serve only the layout                                     | WCAG 1.3.1, PDF/UA-1 7.5           |
| Pictures without a description     | The description is empty or says only “image”                            | Whether the description is true                                       | WCAG 1.1.1, PDF/UA-1 7.3           |
| Links                              | A link is not marked as one                                              |                                                                       | WCAG 2.4.4, PDF/UA-1 7.18.5        |

## The file itself

| Finding                          | How it is found                                                           | Behind it                |
| -------------------------------- | ------------------------------------------------------------------------- | ------------------------ |
| Title                            | Missing, only a file name, or not shown in the window                     | WCAG 2.4.2, PDF/UA-1 7.1 |
| Language                         | Not set                                                                   | WCAG 3.1.1, PDF/UA-1 7.2 |
| Fonts                            | Used, but not inside the file                                             | PDF/UA-1 7.21.4          |
| Protection                       | The settings keep screen readers out, or keep you from repairing the file | PDF/UA-1 7.16            |
| Scripts, buttons, attached files | Anything that acts by itself or sends answers to an address               |                          |
| Hidden things                    | Hidden fields, hidden comments, invisible text                            |                          |

## What only a person can check

1. Read the list of what a screen reader says from top to bottom. The order has to make sense without seeing the page.
2. Compare the name of every field with the question printed next to it.
3. Read the description of every picture. It has to say what the picture tells the reader.
4. Fill in the form with the keyboard only: Tab to move, Space to check a box, no mouse.
5. Look at the contrast of text and background, and make sure that no instruction depends on color alone.
6. If you can, ask a person who uses a screen reader to fill it in once.

## What it does not replace

[veraPDF](https://verapdf.org/) and [PAC](https://pac.pdf-accessibility.org/) test a file against the PDF/UA standard point by point. If you have to prove conformity, use one of them as well. Formhark Check answers a narrower question, in plain words: can somebody fill in this form by ear?

This page is information and no legal advice.

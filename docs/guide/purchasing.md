# For purchasing and IT offices

Two papers in one: what we know about the accessibility of Formhark itself, and what it does with your data. Written by the maker for version 1.1, on December 31, 2026. No outside tester has confirmed them.

## 1. Security and privacy

| Question | Answer |
|---|---|
| Where does it run? | In the browser of the person who uses it, from one HTML file on their own disk or on your file server. There is no server of ours. |
| What does it send? | Nothing. The page carries a security policy (`connect-src 'none'`), so the browser itself refuses every connection. You can switch the network off and work on. |
| Accounts, cookies, telemetry, update checks | None |
| What does it store? | Nothing in the browser. It keeps the open forms in memory until the tab is closed. It writes only the files that a person saves. |
| Installation and rights | None. No administrator rights, no browser extension. |
| Does it use an AI service? | No. It works by fixed rules, and the same form gives the same result. |
| Hostile PDF files | A broken or hostile file is refused or stopped by limits on size, memory and time. Words from a PDF never become part of the page as markup. Tests with such files run before each version. |
| Scripts and buttons inside a PDF | Reported, and taken out of the copy unless a person decides to keep them |
| The command line program | One JavaScript file for Node.js 20 or newer. It reads and writes only the files that you name. |
| The web page of a form | One HTML file that you put on your own website. It sends nothing either: the answers stay on the device of the person who fills it in, and the saved PDF is theirs to hand in. After saving it offers to clear the answers, for shared computers. |
| Work of other people inside | Listed with their licenses in `THIRD-PARTY-NOTICES.txt`, which comes with the program |
| Reporting a fault | [SECURITY.md](../../SECURITY.md) |

**Check it yourself:** open the file, open the network tools of your browser (F12, Network), and work through a form. The list stays empty.

**What we do not have:** no SOC 2 or ISO 27001 report, no HECVAT, no penetration test by an outside company. There is no service of ours that could hold your data, so many of those questions do not apply, but you should know.

## 2. Accessibility of Formhark

This follows the order of the WCAG tables in a VPAT, without being one. It covers three things: the **app** (Formhark.html), the **checker** on this website, and the **web page of a form** that the app makes.

How it was looked at: by the maker, with automatic tests that run with every change (every control has a name, all work can be done with the keyboard, errors are tied to their fields), with measured contrast, and by hand in Chromium: the app with the keyboard, the web page of a form at the width of a phone, filled in, saved and cleared.

**Not tested yet:** a full pass with NVDA, JAWS or VoiceOver, Firefox and Safari, and a real phone in the hand. Where a line says *supports*, it means: built for it and tested as described above.

| WCAG 2.2, levels A and AA | App and checker | Web page of a form | Remarks |
|---|---|---|---|
| 1.1.1 Text alternatives | Supports | Depends on you | The page picture in the app has its fields and words as text beside it. On the web page a picture carries the description that you wrote. |
| 1.2.x Audio and video | Does not apply | Does not apply | |
| 1.3.1 Structure, 1.3.2 Order | Supports | Supports, as far as the form was read right | Read the web page once from top to bottom before you publish it. |
| 1.3.3 Sensory words | Supports | Depends on the words of your form | |
| 1.3.4 Orientation, 1.3.5 Purpose of inputs | Supports | Supports | Name, email, phone and address are marked, so that browsers can offer them. |
| 1.4.1 Color | Supports | Supports | |
| 1.4.3 Contrast of text | Supports | Supports | Lowest measured: 6.3 to 1 in the app, 6.8 to 1 on the web page |
| 1.4.4 Text size, 1.4.10 Reflow | Partly | Supports | The page of the PDF in the app scrolls in two directions when it is enlarged. Tables on the web page scroll sideways inside their own frame. |
| 1.4.5 Images of text | Supports | Supports | |
| 1.4.11 Contrast of controls | Supports | Supports | Lowest measured: 3.4 to 1 |
| 1.4.12 Text spacing, 1.4.13 Hover | Supports | Supports | |
| 2.1.1 Keyboard, 2.1.2 No trap | Supports | Supports | A field is added, moved, sized and removed without a mouse. |
| 2.1.4 Single letter keys | Supports | Supports | N, P and Delete work only while a field on the page has the focus. |
| 2.2.x Time, 2.3.1 Flashes | Supports | Supports | No time limit, nothing flashes |
| 2.4.1 to 2.4.7 Finding the way | Supports | Supports | The focus can be seen everywhere. |
| 2.4.11 Focus not hidden | Not tested at every size | Supports | |
| 2.5.1 to 2.5.4 Pointer | Supports | Supports | |
| 2.5.7 Dragging | Supports | Does not apply | Numbers or arrow keys do the same as dragging. |
| 2.5.8 Size of targets | Partly | Supports | A field on a small page picture can be smaller than 24 pixels. The list beside it holds the same fields as large buttons. |
| 3.1.1 Language, 3.1.2 Parts | Supports | Partly | English, French, Spanish and German pages speak their own language. For others the few words of the page itself stay English and are marked as such. |
| 3.2.x Predictable | Supports | Supports | |
| 3.3.1 to 3.3.3 Errors | Supports | Supports | What is missing is listed at the top, with links, and told at the field. |
| 3.3.4 Prevention of errors | Supports | Supports | Undo in the app. The web page sends nothing, and the PDF can be read before it is handed in. |
| 3.3.7 Entering twice, 3.3.8 Sign-in | Does not apply | Does not apply | |
| 4.1.2 Name, role, value | Supports | Supports, as far as the names are right | |
| 4.1.3 Messages | Supports | Supports | |

The command line program writes plain text and needs no mouse, no color and no screen.

**The PDF that comes out** is a different question: it is your document. The app checks it, says what is left, and writes the PDF/UA mark only when you ask for it and it finds nothing against it. [Test results](results.md) says how often an outside checker agreed.

If you find something that is not as written here, please [tell us](https://github.com/hakhak764/formhark/issues/new/choose).

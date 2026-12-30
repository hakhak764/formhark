# Security

A checker opens files that come from strangers, so safety is part of the job.

## Reporting a weakness

Please do not open a public issue. Use **Report a vulnerability** on the [Security tab](https://github.com/hakhak764/formhark/security) of this repository. Say which version you used and how to repeat it. Send no private form. You get an answer as soon as one person can give it, and your name in the notes if you like.

Only the newest version receives corrections.

## What the program does for your safety

- **No connections.** The page has a content security policy with `default-src 'none'` and no `connect-src`, so the browser refuses every request. To see it yourself, open the page, switch the internet off, and check a form. The command line program contains no network code.
- **Nothing in the PDF is run.** Scripts, buttons and links in a form are reported and never started.
- **Text from the PDF stays text.** It is put on the page and into reports as text and never as HTML. On the command line, signs that could steer the terminal are taken out.
- **Limits.** Files over 60 MB are refused. Packed data that grows without end, endless loops and very deep structures are stopped. On the command line each file has a process of its own with a time limit.
- **Your files are not changed.** The checker only reads.

## What it is not

It is no virus scanner. A form without barriers can still be a harmful file.

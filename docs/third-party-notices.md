# Third-party notices

Tessera is under the [PolyForm Noncommercial License 1.0.0](../LICENSE). Parts
of it are adapted from the work below, which keeps its own licence.

## LocoDeck

Source: <https://github.com/dan-tech-academy/locodeck>, version 0.17.0. Used in
`packages/core/src/memory`: how similar two texts are, which keys stand near
one another, and reading TMX files; in `packages/core/src/qa`: the tables and
patterns behind the checks of tags, numbers, punctuation, brackets, signs,
links, spaces and words, what of an AI proofreading is believed, and many of their test samples; in
`packages/core/src/on-screen.ts`: telling whether a text on a screenshot is the
one that was asked for; and in
`packages/core/src/formats`: the marks of Xcode texts, the apostrophes of
Compose, reading zip archives, the parts of a workbook, the plural rules of PO
files, and where each format keeps its languages. `packages/react`, which is
under the MIT licence, and the window that edits a text of a web page
(`apps/web/src/components/on-page`) follow the React package of LocoDeck and its
editing on the page. `apps/status` follows its status page: what is checked, when an
outage begins and ends, and the script that renews the figures. Selling plans
(`apps/web/src/server/billing`) follows its rules for counting words and keeping in
step with Polar.

```text
MIT License

Copyright (c) 2026 Dan Tran

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

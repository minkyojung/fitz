# The demo book

What `scripts/demo-book.ts` makes the demo book from: a small book that can be shown, recorded and kept in the
repository, so that the book the translator is working on never is (docs/demo.md). Nothing here comes from that book.

    node scripts/demo-book.ts <dir>            # <dir>/book.db
    node scripts/demo-book.ts <dir> --pages    # and the scanned pages, from archive.org, into <dir>/pages/

Open it with `FITZ_DB=<dir>/book.db`. Running it again makes the book anew in place of the demo book there (never of
another book) and keeps the pages already fetched. It refuses any place in a `dev-data` folder or `~/.fitz`.

## The book, and that it is free to use

Ida M. Tarbell, *The History of the Standard Oil Company*, volume I (New York: McClure, Phillips & Co., 1904). Tarbell
died in 1944: the book is in the public domain in the United States (published 1904) and in Korea (the author dead for
more than 70 years).

- **Text**: Project Gutenberg eBook #60692 (<https://www.gutenberg.org/ebooks/60692>), its HTML edition, checked
  paragraph by paragraph against its plain-text edition. Only the public-domain text is used, none of Project
  Gutenberg's own material.
- **Scan**: archive.org item `historyofstandar00tarbuoft` (<https://archive.org/details/historyofstandar00tarbuoft>),
  University of Toronto's copy, marked `NOT_IN_COPYRIGHT`. The pictures are fetched when the script is run with
  `--pages`, from archive.org's image service, and are not kept in the repository.

## What was taken

- **Chapter One**, "The Birth of an Industry", whole: pp. 3–37.
- **Chapter Two**, "The Rise of the Standard Oil Company", its first part: pp. 38–54, up to the paragraph that begins
  "In the fall of 1871" (the South Improvement Company, which runs on to p. 69 with a table of stockholders, a pledge
  of secrecy and testimony in questions and answers).
- Each chapter begins with its title (a heading) and the book's summary of it, as the book prints them.
- The plates (portraits, the Drake well, the Kier label, a map, a directory page) and their captions are left out.
- The author's footnotes of those pages: 1–4 (Chapter One) and 5–8 (Chapter Two). Their words are the Gutenberg
  edition's (it prints them at the book's end).

## The files

### `book.json`

The book's title and author; `scan`, the leaf (file number) of the archive.org scan each printed page is on; and the
chapters, each with its `paragraphs` and the author's `notes`.

A paragraph:

- `kind`, and `pages`: the printed pages it begins and ends on.
- `text`: as the book prints it. Gutenberg's line breaks and hyphenation are already resolved; the spelling is the
  book's (Pittsburg, organised, to-day). Two marks are not part of the text: `_…_` is italic (the book holds it as an
  italic mark), and `[n]` is where the book has footnote *n*'s marker (the book holds no marker; the note is placed on
  the words just before it).
- `ko`: the translator's draft, in the book as a translation (status draft).
- `typedInVideo`: the Korean typed in the video. Kept here only: in the book the paragraph is not translated.
- `memos`: translation memos, put on the book through the app's own `addMemo` (and `setMemo` for done). `words` are
  words of the source or of `ko` (by `side`), there exactly once.

A note: `n`, its number in the book; `words`, the words just before its marker (the script checks they are);
`page`, the page it is printed on; `body`, the footnote. The one note with `ko` (its translation) and `placedAt`
(words of its paragraph's `ko`, there exactly once) is placed in the translation through the app's `setNote`.

The pages come from the scan, not from Gutenberg's page numbers, which are moved to the start of a paragraph where a
plate interrupts it. Each paragraph's first and last words were found in archive.org's OCR of the scan, and each
leaf's page number read from its foot (`[9]`).

### `glossary.json`

Ten terms with their agreed Korean forms. Each occurs in the source; the first eight in Chapter One's opening, the last
two in Chapter Two.

## As staged for the video (docs/demo.md §3)

- Chapter One's heading, summary and first nine paragraphs are translated (¶1–¶11 of the book; draft).
- The paragraph after them, "There was no doubt of the meaning of the Drake well…" (¶12), is the one translated live
  in the video; its Korean is `typedInVideo`. It has footnote 2, on "a spring pole.", which the video places.
- Footnote 1, on Silliman's report ("the most simple of all chemical processes.”", ¶8), is placed and translated. The
  other notes are neither.
- Three memos: a wording one on ¶6's translation ("약장수 광고 투", for the editor, done), a meaning one on ¶7's source
  (for the editor, to do), a fact one on ¶10's source (Drake's age, for the translator alone, to do).

The Korean drafts, the memos and the glossary's forms were written for this demo; the translator reads them before the
video is made (docs/demo.md §6).

# The video

The product video of docs/demo.md §3, made in code with Remotion out of the app's own components and stylesheet, on the
demo book (demo/). For now each scene is a still: the camera at one place, the moment the scene is about. Its motion
comes later as the same props interpolated over the scene's frames.

    pnpm --dir video stills [folder] [id …]      # every still, and the contact sheet, into /tmp/fitz-video-stills
    pnpm --dir video exec remotion still src/index.ts Scene3 /tmp/scene-3.png
    pnpm --dir video studio                      # look at them in Remotion's studio
    pnpm --dir video typecheck

## How it is drawn

- **The app's own.** `remotion.config.ts` points `@` and `@shared` where the app has them, and adds Tailwind's webpack
  loader (the app's Tailwind, 4.3.5) to Remotion's rule for stylesheets; `src/style.css` imports `app/src/index.css` as
  it is, fonts and all. Every still is held until its fonts are in (`fonts.ts`).
- **The window** (`app-window.tsx`): the app's sidebar, header and middle, with Claude's panel beside it when a scene
  has it (`claude-panel.tsx`). A chapter's paragraphs are the app's own rows (`book-rows.tsx`); a paragraph being typed
  into is drawn from that row's parts, as the editor's text and caret cannot be given from outside.
- **The camera** (`camera.tsx`) films the window from a point, a distance and an angle. What a scene frames — words,
  a card, a button — is measured where it is drawn (`measure.ts`), so a still stays right when the book's words change.
- **What a hand does** — words chosen, a button pressed, a memo typed — is done to the app's components as a hand
  would do it, or drawn as it looks (`measure.ts`'s `press`); the bar over chosen words is drawn where the app's
  would stand (`selection-bar.tsx`), holding the app's own buttons and memo form.
- **Colours**: black and white, the notes' blue and the memos' yellow — the app's own. Words chosen are grey, as with
  macOS's Graphite accent; the window's buttons are grey, as for a window not in front.
- **Scenes 6 and 7** are pictures, not screens, in two ways each to choose from (`scenes/egress.tsx`,
  `scenes/layers.tsx`). Scene 5 has its two moments.

`timing.ts` is the scene table: each scene's length and copy. `demo-book.ts` makes the book's paragraphs, notes, memos
and glossary from demo/ as `scripts/demo-book.ts` makes them in a book.

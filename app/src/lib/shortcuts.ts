// The keys that do things in fitz, as the settings list them (docs/settings.md §1). Each is heard where it is named
// beside it: a key changed there is changed here too. Keys a field or a menu has of its own (⌘C, ⌘V, ⌘Q, ⌘R…) are
// the Mac's and Electron's, and not listed.

/** A key as it is shown: each part one keycap ("⌘", "B"); alternatives, each its own list. */
export interface Shortcut {
  what: string
  keys: string[][]
}

export const SHORTCUTS: { group: string; shortcuts: Shortcut[] }[] = [
  {
    group: "Window",
    shortcuts: [
      { what: "Settings", keys: [["⌘", ","]] }, // App.tsx
      { what: "Show or hide the sidebar", keys: [["⌘", "B"]] }, // components/ui/sidebar.tsx
      { what: "Show or hide Claude", keys: [["⌘", "L"]] }, // App.tsx
      { what: "Back, forward", keys: [["⌘", "["], ["⌘", "]"]] }, // App.tsx
      { what: "Undo, redo a change to the book", keys: [["⌘", "Z"], ["⇧", "⌘", "Z"]] }, // hooks/use-book-undo.ts
    ],
  },
  {
    group: "Review",
    shortcuts: [
      { what: "Next, previous paragraph", keys: [["↓"], ["J"], ["↑"], ["K"]] }, // components/review-view.tsx
      { what: "Mark the paragraph checked, or not", keys: [["Space"]] }, // components/review-view.tsx
      { what: "Edit the paragraph", keys: [["↩"]] }, // components/review-view.tsx
      { what: "Show or hide the scan", keys: [["⌘", "I"]] }, // components/review-view.tsx
    ],
  },
  {
    group: "Editing a paragraph",
    shortcuts: [
      { what: "Save, and edit the next or previous", keys: [["Tab"], ["⇧", "Tab"]] }, // components/segment-editor.tsx
      { what: "Save a translation as reviewed, and edit the next", keys: [["⌘", "↩"]] }, // components/segment-editor.tsx
      { what: "Save a source", keys: [["↩"]] }, // components/segment-editor.tsx
      { what: "Stop, letting what was typed go", keys: [["Esc"]] }, // components/segment-editor.tsx
      { what: "Save a note, or the principles", keys: [["⌘", "↩"]] }, // note-list.tsx, note-actions.tsx, settings-dialog.tsx
    ],
  },
  {
    group: "Claude",
    shortcuts: [
      { what: "Send", keys: [["↩"]] }, // components/agent/prompt-input.tsx
      { what: "New line", keys: [["⇧", "↩"]] }, // components/agent/prompt-input.tsx
      { what: "Choose a model", keys: [["⌃", "⌘", "1–9"]] }, // lib/model-keys.ts
      { what: "Next effort", keys: [["⇧", "⌘", "/"]] }, // lib/model-keys.ts
    ],
  },
]

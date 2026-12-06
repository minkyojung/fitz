// What a chapter's view shows, asked for once and kept (chapter-cache.test.ts): so that going to a chapter can wait for
// it before the window changes — the chapter left stays until the one gone to is there — and the chapter view begins
// with it, never with a placeholder. Kept as the book was when it was asked for (`changes`, the count of its changes):
// once the book has changed, what was kept is not shown again.

export interface Cache<T> {
  /** What `key` holds as the book is at `changes`: asked for once, whoever asks meanwhile given the same answer. A
   *  failure is not kept: the next ask asks again. */
  get(key: number, changes: number): Promise<T>
  /** What `key` holds as the book is at `changes`, if it has come; else nothing (and nothing is asked). */
  peek(key: number, changes: number): T | undefined
}

export function cacheOf<T>(load: (key: number) => Promise<T>): Cache<T> {
  const kept = new Map<number, { changes: number; asked: Promise<T>; data?: T }>()
  return {
    get(key, changes) {
      const was = kept.get(key)
      if (was && was.changes === changes) return was.asked
      // as the book is now: what was kept as it was before goes, for every chapter
      for (const [k, entry] of kept) if (entry.changes !== changes) kept.delete(k)
      const entry: { changes: number; asked: Promise<T>; data?: T } = { changes, asked: Promise.resolve() as Promise<T> }
      entry.asked = load(key).then(
        (data) => {
          entry.data = data
          return data
        },
        (error: unknown) => {
          if (kept.get(key) === entry) kept.delete(key)
          throw error
        },
      )
      kept.set(key, entry)
      return entry.asked
    },
    peek(key, changes) {
      const entry = kept.get(key)
      return entry && entry.changes === changes ? entry.data : undefined
    },
  }
}

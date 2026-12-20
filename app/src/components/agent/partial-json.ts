// What can be read of a tool's input while Claude is still writing it: JSON cut off anywhere, for the line that says
// what the call does ("Writing ¶5"). Tested in partial-json.test.ts.

type Read = { value: unknown; whole: boolean } | null

/** The input as far as it has come, never a guess: the values already whole, and a string cut short as far as it got.
 *  A number, true, false or null is read only once something after it shows it ended — 5 may yet be 57. A name with no
 *  value yet is left out. {} when nothing can be read yet. */
export function partialJson(text: string): unknown {
  const read = new Reader(text).value()
  return read?.value ?? {}
}

class Reader {
  private at = 0
  private readonly text: string
  constructor(text: string) {
    this.text = text
  }

  private space() {
    while (this.at < this.text.length && /\s/.test(this.text[this.at]!)) this.at++
  }

  /** The value at this point: null when nothing of it has come, or it cannot be known yet. */
  value(): Read {
    this.space()
    const c = this.text[this.at]
    if (c === undefined) return null
    if (c === "{") return this.object()
    if (c === "[") return this.array()
    if (c === '"') return this.string()
    return this.bare()
  }

  private object(): Read {
    this.at++ // {
    const object: Record<string, unknown> = {}
    for (;;) {
      this.space()
      if (this.text[this.at] === "}") {
        this.at++
        return { value: object, whole: true }
      }
      const name = this.string()
      if (!name?.whole) return { value: object, whole: false }
      this.space()
      if (this.text[this.at] !== ":") return { value: object, whole: false }
      this.at++
      const value = this.value()
      if (value === null) return { value: object, whole: false }
      object[name.value as string] = value.value
      if (!value.whole) return { value: object, whole: false }
      this.space()
      if (this.text[this.at] === ",") this.at++
      else if (this.text[this.at] !== "}") return { value: object, whole: false }
    }
  }

  private array(): Read {
    this.at++ // [
    const array: unknown[] = []
    for (;;) {
      this.space()
      if (this.text[this.at] === "]") {
        this.at++
        return { value: array, whole: true }
      }
      const value = this.value()
      if (value === null) return { value: array, whole: false }
      array.push(value.value)
      if (!value.whole) return { value: array, whole: false }
      this.space()
      if (this.text[this.at] === ",") this.at++
      else if (this.text[this.at] !== "]") return { value: array, whole: false }
    }
  }

  /** A string, or as much of one as has come — without an escape cut in half. */
  private string(): Read {
    if (this.text[this.at] !== '"') return null
    const start = ++this.at
    for (; this.at < this.text.length; this.at++) {
      const c = this.text[this.at]
      if (c === "\\") this.at++
      else if (c === '"') return { value: JSON.parse(this.text.slice(start - 1, ++this.at)), whole: true }
    }
    // cut short: drop an escape not yet whole (a lone \, or \u with fewer than four digits)
    const raw = this.text.slice(start).replace(/\\(u[0-9a-fA-F]{0,3})?$/, "")
    return { value: JSON.parse(`"${raw}"`), whole: false }
  }

  /** A number, true, false or null: only once what follows shows it ended. */
  private bare(): Read {
    const match = /^[^,}\]\s]+/.exec(this.text.slice(this.at))
    if (!match || this.at + match[0].length >= this.text.length) return null
    this.at += match[0].length
    try {
      return { value: JSON.parse(match[0]), whole: true }
    } catch {
      return null
    }
  }
}

// The numbers a text says, in figures or, in English, in words: what a fact's number is looked for in its evidence by,
// so that "11일" is found in "eleven days", "19세기" in "the nineteenth century", "400만 달러" in "$4 million" and
// "7월 4일" in "July 4". Pure.

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const SCALES: Record<string, number> = { hundred: 100, thousand: 1000, million: 1_000_000, billion: 1_000_000_000 }
/** Ordinals whose cardinal is not the word less its ending. */
const ORDINALS: Record<string, string> = { first: "one", second: "two", third: "three", fifth: "five", eighth: "eight", ninth: "nine", twelfth: "twelve" }

/** A number word's cardinal form (eleventh → eleven, twentieth → twenty), or null for a word that is not one. */
function cardinal(word: string): string | null {
  if (word in UNITS || word in SCALES) return word
  if (word in ORDINALS) return ORDINALS[word]!
  const base = word.endsWith("ieth") ? `${word.slice(0, -4)}y` : word.endsWith("th") ? word.slice(0, -2) : null
  return base !== null && (base in UNITS || base in SCALES) ? base : null
}

/** The value of a run of number words (twenty seven, two hundred and five, a thousand). */
function valueOf(words: string[]): number {
  let total = 0
  let current = 0
  for (const word of words) {
    if (word in SCALES) {
      const scale = SCALES[word]!
      if (scale === 100) current = (current || 1) * 100
      else {
        total += (current || 1) * scale
        current = 0
      }
    } else current += UNITS[word]!
  }
  return total + current
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
const figure = (text: string) => Number(text.replace(/,/g, ""))

/** The text with numbers said in more than one piece made one figure: Korean's grouping by 백, 천, 만 and 억
 *  (3만 1,755 → 31755, 1억 2천만 → 120000000), a figure and a scale (4 million → 4000000), and a month before a figure (July 4 → 7 4). */
function joined(text: string): string {
  return text
    .replace(/(\d[\d,]*)\s*([천백])/g, (_, n: string, unit: string) => String(figure(n) * (unit === "천" ? 1000 : 100)))
    .replace(/\d[\d,]*\s*[억만](?:\s*\d[\d,]*\s*[억만])*(?:\s*\d[\d,]*(?![\d,]*\s*[억만]))?/g, (said) => {
      let value = 0
      const rest = said.replace(/(\d[\d,]*)\s*([억만])/g, (_, n: string, unit: string) => {
        value += figure(n) * (unit === "억" ? 100_000_000 : 10_000)
        return ""
      })
      return String(value + (rest.trim() ? figure(rest.trim()) : 0))
    })
    .replace(/(\d[\d,]*(?:\.\d+)?)\s+(hundred|thousand|million|billion)\b/gi, (_, n: string, scale: string) => String(Math.round(figure(n) * SCALES[scale.toLowerCase()]!)))
    .replace(new RegExp(`\\b(${MONTHS.join("|")})\\s+(?=\\d)`, "gi"), (month: string) => `${MONTHS.indexOf(month.trim().toLowerCase()) + 1} `)
}

/** Every number the text says, as figures without separators ("1,500" and "fifteen hundred" are both 1500), in the
 *  order said. A run of words is one number: spaces and hyphens keep it going, "and" after a scale too (two hundred and
 *  five), and "a" or "an" just before a scale is one (a hundred). */
export function numbersIn(text: string): string[] {
  const found: string[] = []
  // the number being read, in cardinal words; and an "and" or "a" just read, which joins it only if a number word follows
  let run: string[] = []
  let pending: "and" | "a" | null = null
  const end = () => {
    if (run.length) found.push(String(valueOf(run)))
    run = []
    pending = null
  }
  for (const [, gap, token] of joined(text).toLowerCase().matchAll(/([^a-z\d]*)([a-z]+|\d[\d,]*(?:\.\d+)?)/g)) {
    // anything but spaces and hyphens between two words ends the number
    if (!/^[\s-]*$/.test(gap!)) end()
    const word = cardinal(token!)
    if (word !== null) {
      if (pending === "a" && word in SCALES) run = ["one"]
      pending = null
      run.push(word)
      // an ordinal is a number's last word: "the first six" is two
      if (word !== token) end()
    } else if (token === "and" && pending === null && run.length && run.at(-1)! in SCALES) {
      pending = "and"
    } else {
      end()
      if (token === "a" || token === "an") pending = "a"
      else if (/^\d/.test(token!)) found.push(token!.replace(/,/g, "").replace(/\.0+$/, ""))
    }
  }
  end()
  return found
}

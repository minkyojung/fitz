// The source has a glossary term, and the translation has none of its agreed forms.
import { acceptedForms, missingForms, termPattern } from "../glossary-rule.ts"
import type { Rule } from "./rule.ts"

export const term: Rule<"term"> = {
  kind: "term",
  level: "fix",
  check({ segmentId, source, before, after }, { glossary }) {
    const inSource = glossary.filter((entry) => termPattern(entry.term).test(source))
    const missingBefore = new Set(missingForms(inSource, before).map((entry) => entry.term))
    return missingForms(inSource, after)
      .filter((entry) => !missingBefore.has(entry.term))
      .map((entry) => ({ segmentId, kind: "term", term: entry.term, forms: acceptedForms(entry) }))
  },
  tell(f) {
    const [agreed, ...also] = f.forms
    return `- ¶${f.segmentId}: the source has “${f.term}”; the glossary's agreed form is “${agreed}”${also.length ? ` (also accepted: ${also.join(", ")}), and the translation has none of them.` : ", and the translation does not have it."}`
  },
}

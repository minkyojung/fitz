// Every rule on a translation. A new rule is a file beside these, a kind of failure in shared/checks.ts and a line here.
import type { Failure } from "../checks.ts"
import { notePlace } from "./note-place.ts"
import type { Change, CheckView, Rule } from "./rule.ts"
import { term } from "./term.ts"

export type { Change, CheckView, Level, Rule } from "./rule.ts"

/** The rules by the kind of failure each finds: a kind with no rule does not compile. Their failures are given in this
 *  order. */
export const RULES: { [K in Failure["kind"]]: Rule<K> } = { term, note: notePlace }

/** What the rules find in the changes, change by change; [] when nothing is. An empty translation is not judged. */
export const runChecks = (changes: Iterable<Change>, view: CheckView): Failure[] =>
  [...changes].flatMap((change) => (change.after.trim() ? Object.values(RULES).flatMap((rule): Failure[] => rule.check(change, view)) : []))

/** A failure as Claude is told it, by the rule that found it. (The rule is the failure's own: TypeScript cannot follow
 *  that the kind looked up is the kind passed.) */
export const tell = (failure: Failure): string => RULES[failure.kind].tell(failure as never)

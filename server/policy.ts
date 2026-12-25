// What the book lets Claude do (docs/proposals.md §3): its AI rules, by what Claude would touch. Kept in `meta.ai_rules`,
// changed only by a command, unlike the translator's principles, which are overwritten unlogged: the record of what was
// let when (docs/proposals.md §6) is read from its changes. How the translator has a say in what is let is the
// conversation's mode, not kept in the book.
import { isDeepStrictEqual } from "node:util"

import { AiRules, NO_RULES } from "../shared/protocol.ts"
import { RequestError, readAiRules } from "./book.ts"
import { type Command, sent } from "./command-kit.ts"

const SetAiRules = AiRules.partial()

export const POLICY: Record<string, Command> = {
  /** Set some of the rules; what is not given stays. Logged whole, as they then are, with what they were as its inverse. */
  setAiRules(db, params) {
    const p = sent(SetAiRules, "setAiRules", params)
    if (!Object.keys(p).length) throw new RequestError(400, "setAiRules: nothing to set")
    const was = readAiRules(db)
    const now: AiRules = { ...was, ...p }
    if (isDeepStrictEqual(now, was)) return { result: now, unchanged: true }
    // only what is set to other than where it is while none is set is kept: taking back the first change leaves `meta`
    // as it was before it
    const set = Object.fromEntries(Object.entries(now).filter(([rule, value]) => value !== NO_RULES[rule as keyof AiRules]))
    if (Object.keys(set).length) db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('ai_rules', ?)").run(JSON.stringify(set))
    else db.prepare("DELETE FROM meta WHERE key = 'ai_rules'").run()
    return { result: now, forward: now, inverse: { name: "setAiRules", params: was }, segmentIds: [] }
  },
}

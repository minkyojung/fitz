// How Claude's answers are read as markdown (react-markdown, with remark-gfm and remark-breaks): apart from how they
// are drawn, so that it can be tested on Node (markdown-options.test.ts). docs/agent-messages.md has why each is so.
import type { Options } from "react-markdown"
import remarkBreaks from "remark-breaks"
import remarkGfm from "remark-gfm"

/** GitHub's markdown (tables, ~~struck~~, task lists, footnotes, bare links) — but not a single tilde as a strike: in
 *  Korean it is a range (¶3~5, 1~3장), and two of them in a paragraph would strike out what lies between. A line
 *  ending is kept as one: Claude puts a bold line over its text with one, as GitHub's comments keep it. */
export const remarkPlugins: NonNullable<Options["remarkPlugins"]> = [[remarkGfm, { singleTilde: false }], remarkBreaks]

/** Ids a footnote makes, apart for each answer: many answers are on the page at once. */
export const remarkRehypeOptions = (answer: string) => ({ clobberPrefix: `${answer}-` })

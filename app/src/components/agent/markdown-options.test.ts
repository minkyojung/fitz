// Claude's answers read as markdown, as the panel reads them: what Korean prose needs, and what is never let through.
import assert from "node:assert/strict"
import { test } from "node:test"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import Markdown from "react-markdown"

import { remarkPlugins, remarkRehypeOptions } from "./markdown-options.ts"

const drawn = (markdown: string) => renderToStaticMarkup(createElement(Markdown, { remarkPlugins, remarkRehypeOptions: remarkRehypeOptions("a1") }, markdown))

test("what Claude's answers use is drawn: bold, quotes, lists", () => {
  assert.equal(drawn("**¶5**"), "<p><strong>¶5</strong></p>")
  assert.equal(drawn("> 검사관이 찾아왔다."), "<blockquote>\n<p>검사관이 찾아왔다.</p>\n</blockquote>")
  assert.equal(drawn("- 하나\n- 둘"), "<ul>\n<li>하나</li>\n<li>둘</li>\n</ul>")
  assert.equal(drawn("~~지운 말~~"), "<p><del>지운 말</del></p>")
})

test("a tilde is a range in Korean, and nothing between two of them is struck out", () => {
  // remark-gfm's default would draw ¶3<del>5와 ¶8</del>9
  assert.equal(drawn("¶3~5와 ¶8~9를 고쳤습니다."), "<p>¶3~5와 ¶8~9를 고쳤습니다.</p>")
  assert.equal(drawn("1~3장과 5~7장"), "<p>1~3장과 5~7장</p>")
  assert.equal(drawn('제안은 "~다"이고 "~니" 대신 끊었습니다.'), "<p>제안은 &quot;~다&quot;이고 &quot;~니&quot; 대신 끊었습니다.</p>")
})

test("one line ending is kept: a bold line over its text stays over it", () => {
  assert.equal(drawn("**문체에 대해**\n아직 정하지 못했습니다."), "<p><strong>문체에 대해</strong><br/>\n아직 정하지 못했습니다.</p>")
})

test("HTML in an answer is shown as text, never made", () => {
  assert.equal(drawn("<b>x</b> <img src=x onerror=alert(1)>"), "<p>&lt;b&gt;x&lt;/b&gt; &lt;img src=x onerror=alert(1)&gt;</p>")
})

test("a link that would run script goes nowhere; one to the web is kept", () => {
  assert.equal(drawn("[a](javascript:alert(1)) [b](https://claude.ai)"), '<p><a href="">a</a> <a href="https://claude.ai">b</a></p>')
})

test("a footnote's ids are the answer's own", () => {
  const html = drawn("A[^1]\n\n[^1]: note")
  assert.match(html, /id="a1-fn-1"/)
  assert.doesNotMatch(html, /user-content-/)
})

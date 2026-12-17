import assert from "node:assert/strict"
import { test } from "node:test"

import { webRefusal } from "./web.ts"

test("a search, and a page on the web, may go", () => {
  assert.equal(webRefusal("WebSearch", { query: "Arthur Conan Doyle" }), null)
  assert.equal(webRefusal("WebFetch", { url: "https://en.wikipedia.org/wiki/Arthur_Conan_Doyle", prompt: "born" }), null)
  assert.equal(webRefusal("WebFetch", { url: "http://example.com/a?b=c", prompt: "x" }), null)
  // a public address given as numbers
  assert.equal(webRefusal("WebFetch", { url: "https://8.8.8.8/", prompt: "x" }), null)
})

test("a page on this computer or its local network is not read, in whatever form its address is written", () => {
  for (const url of [
    "http://127.0.0.1:5173/@fs/book.pdf",
    "https://127.1/",
    "http://2130706433/",
    "http://0x7f000001/",
    "http://0.0.0.0:8080/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[fe80::1]/",
    "http://[fd12::1]/",
    "http://10.0.0.5/",
    "http://172.20.1.1/",
    "http://192.168.0.10/",
    "http://169.254.169.254/latest/meta-data/",
    "http://100.100.1.1/",
    "http://localhost:3000/",
    "http://LOCALHOST/",
    "http://app.localhost/",
    "http://my-mac.local/",
  ])
    assert.equal(webRefusal("WebFetch", { url, prompt: "x" }), "Pages on this computer or its local network cannot be read.", url)
})

test("what is not a web page is not read", () => {
  assert.equal(webRefusal("WebFetch", { url: "file:///Users/x/book.pdf", prompt: "x" }), "Only http and https pages can be read.")
  assert.equal(webRefusal("WebFetch", { url: "ftp://example.com/", prompt: "x" }), "Only http and https pages can be read.")
  assert.equal(webRefusal("WebFetch", { url: "not a url", prompt: "x" }), "That is not a web address.")
  assert.equal(webRefusal("WebFetch", { prompt: "x" }), "That is not a web address.")
})

import { useEffect, useState } from "react"
import { continueRender, delayRender } from "remotion"

/** Once the fonts of what is drawn are in: the frame is laid out (twice over, so that every face its text needs has
 *  been asked for — Noto Serif KR comes in a hundred pieces, each loaded only once a character of it is drawn), and
 *  every face asked for has come. */
async function fontsIn(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
  await document.fonts.ready
  while (document.fonts.status === "loading") await document.fonts.ready
}

/** Holds the frame until its fonts are in, so that no still is taken in a fallback face or before its lines have
 *  settled; true from then on. What is measured then (measure.ts) is drawn in the same go, before anything is painted:
 *  the frame is let go once that is painted. */
export function useFontsIn(): boolean {
  const [handle] = useState(() => delayRender("The fonts of the frame"))
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let gone = false
    void fontsIn().then(() => !gone && setReady(true))
    return () => {
      gone = true
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => continueRender(handle))
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, handle])
  return ready
}

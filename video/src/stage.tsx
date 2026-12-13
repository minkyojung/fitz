import { cn } from "cn"
import type { ReactNode } from "react"
import { AbsoluteFill } from "remotion"

import "./style.css"

/** The frame every scene is drawn in: 1920 × 1080, on the app's own ground, in its type — light, as the app opens, or
 *  dark (the app's dark theme: its colours are the same names, made dark). */
export function Stage({ dark = false, children }: { dark?: boolean; children: ReactNode }) {
  return (
    <AbsoluteFill lang="en" className={cn("bg-background font-sans text-foreground antialiased", dark && "dark")}>
      {children}
    </AbsoluteFill>
  )
}

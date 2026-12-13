import { cn } from "cn"
import type { ReactNode } from "react"

/** A scene's copy: one line, large, in the app's own face (Inter), set tight, as a title is — or the name itself,
 *  larger (`name`). `quiet` is a line under it, smaller and greyer. */
export function Caption({ children, quiet, name = false, className }: { children: ReactNode; quiet?: ReactNode; name?: boolean; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center text-center", name ? "gap-4" : "gap-6", className)}>
      <h1 className={cn("leading-none font-semibold", name ? "text-[176px] tracking-[-0.06em]" : "text-[96px] tracking-[-0.045em]")}>{children}</h1>
      {quiet && <p className="text-[48px] leading-tight tracking-[-0.03em] text-muted-foreground">{quiet}</p>}
    </div>
  )
}

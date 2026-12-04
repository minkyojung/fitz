import type * as React from "react"

import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"

/** The data-* attributes the page's tests find a line by. */
export type DataAttributes = { [name: `data-${string}`]: string | boolean | undefined }

/** One line of what Claude did, as shadcn's trace pattern draws it: a still line when there is nothing more to show,
 *  one that opens on what there is otherwise. */
export function ActivityRow({
  status,
  icon,
  title,
  description,
  children,
  ...data
}: DataAttributes & {
  status?: "running" | "error"
  icon: React.ReactNode
  title: React.ReactNode
  /** Said after the title, quieter. */
  description?: React.ReactNode
  /** What the line opens on. */
  children?: React.ReactNode
}) {
  const line = (more: DataAttributes) => (
    <TraceLine status={status} {...more}>
      <TraceIcon>{icon}</TraceIcon>
      <TraceTitle>{title}</TraceTitle>
      {description && <TraceDescription>{description}</TraceDescription>}
    </TraceLine>
  )
  if (!children) return line(data)
  return (
    <TraceCollapsible {...data}>
      <TraceCollapsibleTrigger>{line({})}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{children}</TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

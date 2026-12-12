import { cn } from "cn"

import { buttonVariants } from "@/components/ui/button"
import { COLUMN } from "@site/components/section"

/** How to reach whoever made it: a mail address, or any link. */
export type Contact = { label: string; href: string }

/** The page's last word, and how to reach its maker: until that is chosen (docs/demo.md §6), a line that says so. */
export function Footer({ contact }: { contact: Contact | null }) {
  return (
    <footer className="border-t">
      <div className={cn(COLUMN, "flex flex-col gap-8 py-16 md:flex-row md:items-end md:justify-between md:py-20")}>
        <p className="max-w-xl text-2xl font-semibold tracking-tight text-balance md:text-3xl">
          fitz — built by a translator, while translating a book.
        </p>
        {contact ? (
          <a href={contact.href} className={cn(buttonVariants({ variant: "outline" }), "self-start md:self-auto")}>
            {contact.label}
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">Contact to come.</p>
        )}
      </div>
    </footer>
  )
}

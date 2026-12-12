import { cn } from "cn"

import { buttonVariants } from "@/components/ui/button"
import { COLUMN, SECTIONS } from "@site/components/section"
import { ThemeToggle } from "@site/components/theme-toggle"

/** The bar over the page as it scrolls: the name, the sections (on a screen with room for them), and the theme. */
export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md">
      <div className={cn(COLUMN, "flex h-14 items-center gap-4")}>
        <a href="#top" className="rounded-md text-lg font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/30">
          fitz
        </a>
        <nav aria-label="Sections" className="ml-auto hidden md:block">
          <ul className="flex items-center">
            {Object.entries(SECTIONS).map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-muted-foreground")}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto md:ml-0">
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}

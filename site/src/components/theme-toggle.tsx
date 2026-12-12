import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useSyncExternalStore } from "react"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"

const DARK = "(prefers-color-scheme: dark)"

const onSystemChange = (changed: () => void) => {
  const query = window.matchMedia(DARK)
  query.addEventListener("change", changed)
  return () => query.removeEventListener("change", changed)
}
const systemIsDark = () => window.matchMedia(DARK).matches

/** Light or dark: the system's until it is pressed, then the other of what is shown, for as long as the page is open
 *  (the app's theme provider keeps nothing). */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const systemDark = useSyncExternalStore(onSystemChange, systemIsDark)
  const dark = theme === "dark" || (theme === "system" && systemDark)
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground"
      aria-label="Dark theme"
      aria-pressed={dark}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      <HugeiconsIcon icon={dark ? Moon02Icon : Sun03Icon} strokeWidth={2} />
    </Button>
  )
}

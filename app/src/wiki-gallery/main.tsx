import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "../index.css"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { TooltipProvider } from "@/components/ui/tooltip.tsx"
import { WikiGallery } from "@/wiki-gallery/wiki-gallery.tsx"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        <WikiGallery />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>
)

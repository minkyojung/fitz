import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { Boundary } from "@/components/boundary.tsx"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { Toaster } from "@/components/ui/sonner.tsx"
import { TooltipProvider } from "@/components/ui/tooltip.tsx"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        {/* the last of them: whatever broke outside the window's parts; drawn again, the book is asked for anew */}
        <Boundary name="window" what="fitz could not show the book">
          <App />
        </Boundary>
        <Toaster />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>
)

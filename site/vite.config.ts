import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // the app's own components and styles, used where they are: `@` is what it is in the app, so what they import
      // themselves resolves as it does there
      "@": resolve(import.meta.dirname, "../app/src"),
      "@site": resolve(import.meta.dirname, "./src"),
    },
  },
})

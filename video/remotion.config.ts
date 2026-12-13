import { createRequire } from "node:module"
import path from "node:path"
import { Config } from "@remotion/cli/config"

// Remotion runs this file from the video's own folder (its root): what is found from here is the video's.
const root = process.cwd()
const own = createRequire(path.join(root, "package.json"))

// The video is drawn with the app's own components and stylesheet, found where the app has them: `@` and `@shared` are
// what they are in the app (app/vite.config.ts), so what those components import themselves resolves as it does there.
const app = path.resolve(root, "../app/src")
const shared = path.resolve(root, "../shared")

Config.setVideoImageFormat("png")
Config.overrideBundlerConfig((config) => ({
  ...config,
  resolve: { ...config.resolve, alias: { ...config.resolve?.alias, "@": app, "@shared": shared } },
  module: {
    ...config.module,
    // Remotion's own rule for stylesheets (style-loader, css-loader), with Tailwind's loader last, as
    // @remotion/tailwind-v4's enableTailwind adds it — but the app's Tailwind (4.3.5), where that package pins 4.2.0:
    // the same classes as the app, made by the same compiler
    rules: config.module?.rules?.map((rule) =>
      rule && typeof rule === "object" && rule.test instanceof RegExp && rule.test.test("a.css") && Array.isArray(rule.use)
        ? { ...rule, use: [...rule.use, { loader: own.resolve("@tailwindcss/webpack"), options: { base: root } }] }
        : rule,
    ),
  },
}))

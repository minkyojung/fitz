// Build what an installed app runs: the shell and the server, each as one file in dist/ (docs/stack.md §2).
// Development and the tests run the .ts files as they are; this is only for the app that is packaged.
//
//   node scripts/build.ts        dist/shell.mjs, dist/server.mjs   (the page is built apart: pnpm --dir app build)
//
// Left outside the files, to be found in node_modules as they run: Electron itself, and the Agent SDK — the Claude Code
// binary is looked for beside it (server/agent/session.ts), so it must stay a package.
import { rmSync } from "node:fs"
import { join, resolve } from "node:path"

import { build, type Plugin } from "esbuild"

const ROOT = resolve(import.meta.dirname, "..")
const OUT = join(ROOT, "dist")

/** The stand-in for Claude Code that replays a recording is the tests' (server/agent/stub-session.ts): it and its
 *  recordings are not in an installed app. A server told to use one says so and ends. */
const noRecordings: Plugin = {
  name: "no-recordings",
  setup(b) {
    b.onResolve({ filter: /\/stub-session\.ts$/ }, () => ({ path: "stub-session", namespace: "left-out" }))
    b.onLoad({ filter: /.*/, namespace: "left-out" }, () => ({
      contents: `throw new Error("recordings in place of Claude Code are for the tests: they are not in this build")`,
      loader: "js",
    }))
  },
}

rmSync(OUT, { recursive: true, force: true })
const result = await build({
  absWorkingDir: ROOT,
  entryPoints: { shell: "electron/main.ts", server: "server/main.ts" },
  outdir: OUT,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  // Electron 45's Node (docs/stack.md §2)
  target: "node24",
  external: ["electron", "@anthropic-ai/claude-agent-sdk", "bufferutil", "utf-8-validate"],
  plugins: [noRecordings],
  // ws is CommonJS: what it requires of Node is asked of a require made here, as an ES module has none of its own
  banner: { js: `import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);` },
  sourcemap: "linked",
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
})
for (const [file, { bytes }] of Object.entries(result.metafile.outputs)) if (file.endsWith(".mjs")) console.log(`${file}  ${(bytes / 1024).toFixed(0)} KB`)
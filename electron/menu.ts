// The menu bar: the menus Electron makes for an app that sets none, by their roles — so ⌘Z, ⌘C, ⌘V, ⌘Q and the rest
// do what they did — with fitz's own items: under File and View (written out, as a role's menu takes no items of ours:
// on a Mac File's role held Close Window alone; View is its role's items, in its order, with Appearance before Toggle
// Full Screen) and in place of Electron's links under Help.
import { Menu, shell } from "electron"

import { THEMES, type Theme } from "../shared/protocol.ts"

const THEME_NAMES: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" }

export function appMenu({ logFile, onRestore, theme }: {
  logFile: string
  onRestore: () => void
  /** The theme chosen, and choosing another. */
  theme: { now: Theme; choose: (theme: Theme) => void }
}): Menu {
  return Menu.buildFromTemplate([
    { role: "appMenu" },
    { label: "File", submenu: [{ label: "Restore from a Backup…", click: onRestore }, { type: "separator" }, { role: "close" }] },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { label: "Appearance", submenu: THEMES.map((t) => ({ label: THEME_NAMES[t], type: "radio" as const, checked: t === theme.now, click: () => theme.choose(t) })) },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Show Logs", click: () => shell.showItemInFolder(logFile) }] },
  ])
}

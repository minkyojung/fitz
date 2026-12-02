// The menu bar: the menus Electron makes for an app that sets none, by their roles — so ⌘Z, ⌘C, ⌘V, ⌘Q and the rest
// do what they did — with fitz's own items in place of Electron's links under Help.
import { Menu, shell } from "electron"

export function appMenu({ logFile }: { logFile: string }): Menu {
  return Menu.buildFromTemplate([
    { role: "appMenu" },
    { role: "fileMenu" },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Show Logs", click: () => shell.showItemInFolder(logFile) }] },
  ])
}

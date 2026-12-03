// The menu bar: the menus Electron makes for an app that sets none, by their roles — so ⌘Z, ⌘C, ⌘V, ⌘Q and the rest
// do what they did — with fitz's own items: under File (written out, as a role's menu takes no items of ours: on a Mac
// its role held Close Window alone) and in place of Electron's links under Help.
import { Menu, shell } from "electron"

export function appMenu({ logFile, onRestore }: { logFile: string; onRestore: () => void }): Menu {
  return Menu.buildFromTemplate([
    { role: "appMenu" },
    { label: "File", submenu: [{ label: "Restore from a Backup…", click: onRestore }, { type: "separator" }, { role: "close" }] },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Show Logs", click: () => shell.showItemInFolder(logFile) }] },
  ])
}

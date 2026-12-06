import type { Settings } from "@shared/protocol.ts"

/** Sends some settings to be kept; `keepalive`: on a request the browser finishes after the page is gone. */
export type SendSettings = (some: Partial<Settings>, keepalive: boolean) => Promise<unknown>

/** The settings given to be kept, sent one save at a time: what is given while a save is on its way waits, merged with
 *  what else is given, and goes once that one is answered — so a later value never lands before an earlier one, and a
 *  run of changes is one save. A save that fails is told to `onError`, and the next still goes. */
export function settingsSaver(send: SendSettings, onError: (e: unknown) => void) {
  let waiting: Partial<Settings> = {}
  let sending = false
  const next = () => {
    if (sending || Object.keys(waiting).length === 0) return
    const some = waiting
    waiting = {}
    sending = true
    send(some, false)
      .catch(onError)
      .finally(() => {
        sending = false
        next()
      })
  }
  return {
    save(some: Partial<Settings>): void {
      waiting = { ...waiting, ...some }
      next()
    },
    /** The page is going: what waits is sent now, not after the save on its way, which would never be answered. */
    flush(): void {
      if (Object.keys(waiting).length === 0) return
      const some = waiting
      waiting = {}
      send(some, true).catch(() => {})
    },
  }
}

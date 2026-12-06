// A select's list, as the browser tests look at it once it is open.
import type { Page } from "@playwright/test"

import { expect } from "./server.ts"

/** The open list's items stand off its edge by its group's padding (shadcn's SelectGroup, p-1.5: 6 px) on every side —
 *  never against it. Measured once the list has slid into place. */
export async function expectItemsInset(page: Page) {
  const list = page.locator("[data-slot=select-content]")
  await expect(list).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  const box = (await list.boundingBox())!
  const items = list.locator("[data-slot=select-item]")
  const first = (await items.first().boundingBox())!
  const last = (await items.last().boundingBox())!
  const gaps = { top: first.y - box.y, left: first.x - box.x, right: box.x + box.width - (first.x + first.width), bottom: box.y + box.height - (last.y + last.height) }
  for (const gap of Object.values(gaps)) expect(gap, JSON.stringify(gaps)).toBeCloseTo(6, 0)
}

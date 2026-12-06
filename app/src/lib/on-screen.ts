/** The first and the last paragraph on screen in `scroller` (the rows marked data-segment-id, in their order), by id;
 *  null when none is. Measured when asked: the place a scroller is at stays as the keys go elsewhere. */
export function onScreen(scroller: HTMLElement | null): [number, number] | null {
  if (!scroller) return null
  const view = scroller.getBoundingClientRect()
  const shown = [...scroller.querySelectorAll<HTMLElement>("[data-segment-id]")].filter((row) => {
    const r = row.getBoundingClientRect()
    return r.bottom > view.top && r.top < view.bottom
  })
  const ids = [shown[0], shown.at(-1)].map((row) => Number(row?.dataset.segmentId))
  return Number.isInteger(ids[0]) && Number.isInteger(ids[1]) ? [ids[0]!, ids[1]!] : null
}

/** The paragraph at the top of `scroller`, by id: the first more than a pixel of which is on screen — one scrolled past
 *  but for a part of a pixel is not where the reader is. null when none is. */
export function atTop(scroller: HTMLElement | null): number | null {
  if (!scroller) return null
  const top = scroller.getBoundingClientRect().top + 1
  const row = [...scroller.querySelectorAll<HTMLElement>("[data-segment-id]")].find((r) => r.getBoundingClientRect().bottom > top)
  const id = Number(row?.dataset.segmentId)
  return Number.isInteger(id) ? id : null
}

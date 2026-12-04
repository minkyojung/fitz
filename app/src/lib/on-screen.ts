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

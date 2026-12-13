/** The pointer, as macOS draws it: the arrow (black, edged in white), or the I-beam over text. `x`, `y` are where it
 *  points — the arrow's tip, the I-beam's middle — in the pixels of what it is drawn over: inside the Camera, it moves
 *  and grows with the world, as a pointer on a screen filmed would. */
export function Cursor({ x, y, kind = "arrow" }: { x: number; y: number; kind?: "arrow" | "text" }) {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute z-50 overflow-visible drop-shadow-[0_1px_1.5px_rgb(0_0_0/0.35)]"
      style={{ left: x, top: y, width: 1, height: 1 }}
    >
      {kind === "arrow" ? (
        <path d="M0 0V16.6L3.9 12.9L6.5 19.1L8.9 18.1L6.3 12H11.6Z" fill="black" stroke="white" strokeWidth={1.4} strokeLinejoin="round" paintOrder="stroke" />
      ) : (
        <g fill="none" strokeLinecap="round">
          <path d="M-3 -8.5Q0 -8.5 0 -6V6Q0 8.5 3 8.5M3 -8.5Q0 -8.5 0 -6M0 6Q0 8.5 -3 8.5" stroke="white" strokeWidth={3.2} />
          <path d="M-3 -8.5Q0 -8.5 0 -6V6Q0 8.5 3 8.5M3 -8.5Q0 -8.5 0 -6M0 6Q0 8.5 -3 8.5" stroke="black" strokeWidth={1.2} />
        </g>
      )}
    </svg>
  )
}

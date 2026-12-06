import { cn } from "cn"

/** How full something is, said by the usage button's own mark: hugeicons' DashboardSpeed02Icon drawn again — its arc,
 *  its hub and its needle — the needle turned about the hub from the arc's left end (none) to its right (all). With
 *  `arc`, what is used of the arc is drawn too. Amber from 80 %, red from 95 %: the token's own colours. The needle
 *  turns by a transform alone. */
export function UsageGauge({ percent, arc = false, className }: { percent: number; arc?: boolean; className?: string }) {
  const used = Math.min(100, Math.max(0, percent))
  // from the left end of the arc (−90°) to its right (90°), about the hub
  const turn = -90 + (used / 100) * 180
  // the arc's used part: from its left end round to the angle the needle points at
  const theta = Math.PI - (used / 100) * Math.PI
  const end = { x: 12 + 10 * Math.cos(theta), y: 13 - 10 * Math.sin(theta) }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden
      className={cn("size-4 shrink-0", used >= 95 ? "text-destructive" : used >= 80 ? "text-amber-500" : undefined, className)}
    >
      <path d="M22 13C22 7.47715 17.5228 3 12 3C6.47715 3 2 7.47715 2 13" className={arc ? "opacity-30" : undefined} />
      {arc && used > 0 && <path d={`M2 13A10 10 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`} />}
      <circle cx="12" cy="18" r="3" />
      <path d="M12 15V10" style={{ transform: `rotate(${turn}deg)`, transformOrigin: "12px 18px" }} className="transition-transform duration-300 motion-reduce:transition-none" />
    </svg>
  )
}

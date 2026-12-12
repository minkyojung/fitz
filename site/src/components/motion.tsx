import { animate, AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useTransform, type Variants } from "motion/react"
import { useEffect, useRef, type ReactNode } from "react"
import { cn } from "cn"

// The page's motion, all of it: what arrives, arrives once, a little way up, one thing after another (docs/demo.md
// §5). With reduced motion asked for, each of these draws its children as they end, and nothing moves.

const EASE = [0.22, 1, 0.36, 1] as const

const ITEM: Variants = {
  hidden: { opacity: 0, y: 12 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
}

/** A block whose items (RevealItem, however deep in it) arrive one after another as it scrolls into view, once.
 *  `amount` is how much of it is seen first: some of it by default, as a tall block may never be seen whole. */
export function Reveal({ children, className, stagger = 0.08, amount = "some" }: {
  children: ReactNode
  className?: string
  stagger?: number
  amount?: number | "some" | "all"
}) {
  const reduced = useReducedMotion()
  if (reduced) return <div className={className}>{children}</div>
  return (
    <motion.div
      className={className}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, amount, margin: "0px 0px -10% 0px" }}
      variants={{ hidden: {}, shown: { transition: { staggerChildren: stagger } } }}
    >
      {children}
    </motion.div>
  )
}

/** One of a Reveal's items: it fades in, rising into its place. Not put inside another. */
export function RevealItem({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion()
  if (reduced) return <div className={className}>{children}</div>
  return (
    <motion.div className={className} variants={ITEM}>
      {children}
    </motion.div>
  )
}

/** One child at a time in the same place, the one going fading as the one coming does: `id` says which it is. */
export function CrossFade({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const reduced = useReducedMotion()
  if (reduced) return <div className={className}>{children}</div>
  return (
    <div className={cn("grid", className)}>
      <AnimatePresence initial={false}>
        <motion.div
          key={id}
          className="[grid-area:1/1]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: "easeInOut" }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

const format = (n: number) => Math.round(n).toLocaleString("en-US")

/** A number that counts up from nothing the first time it is seen whole, after `delay` seconds. Heard as the number
 *  it ends at, never as the ones it passes. */
export function CountUp({ value, delay = 0, className }: { value: number; delay?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion()
  const seen = useInView(ref, { once: true, amount: "all" })
  const count = useMotionValue(reduced ? value : 0)
  const shown = useTransform(count, format)

  useEffect(() => {
    if (reduced) {
      count.jump(value)
      return
    }
    if (!seen) return
    const counting = animate(count, value, { duration: 1.2, delay, ease: EASE })
    return () => counting.stop()
  }, [count, delay, reduced, seen, value])

  return (
    <span className={className}>
      <motion.span ref={ref} aria-hidden>
        {shown}
      </motion.span>
      <span className="sr-only">{format(value)}</span>
    </span>
  )
}

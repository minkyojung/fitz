import { PauseIcon, PlayIcon, VolumeHighIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useReducedMotion } from "motion/react"
import { useRef, useState } from "react"
import { cn } from "cn"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

type Props = {
  /** The file; none yet, and the frame says what will be in it. */
  src?: string
  poster?: string
  /** What it shows: said to those who do not see it, and written in the frame while there is no file. */
  label: string
  /** A button to watch it from the start with its sound: the full video's. The short ones have no sound. */
  withSound?: boolean
}

/** A video in a 16:9 frame. It plays muted and over again as soon as it is shown — unless reduced motion is asked for,
 *  when it waits to be played — with a button to stop it, and for the full video a button to watch it from the start
 *  with its sound, after which it has the browser's own controls. */
export function Video({ src, poster, label, withSound = false, className }: Props & { className?: string }) {
  return (
    <div className={cn("relative aspect-video w-full overflow-hidden rounded-3xl border bg-muted", className)}>
      {src ? <Playing src={src} poster={poster} label={label} withSound={withSound} /> : <Placeholder label={label} />}
    </div>
  )
}

function Placeholder({ label }: { label: string }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Badge variant="outline" className="border-dashed">
        Video to come
      </Badge>
      <p className="max-w-md text-sm text-balance text-muted-foreground">{label}</p>
    </div>
  )
}

function Playing({ src, poster, label, withSound }: Props & { src: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const reduced = useReducedMotion()
  const [paused, setPaused] = useState(true)
  const [sound, setSound] = useState(false)

  // a play the browser refuses (or one a pause cut short) leaves it paused, and the button says Play again
  const play = (video: HTMLVideoElement) => void video.play().catch(() => setPaused(video.paused))

  const watchWithSound = () => {
    const video = ref.current
    if (!video) return
    video.currentTime = 0
    video.muted = false
    video.loop = false
    play(video)
    setSound(true)
    // its own controls take the place of the button that was pressed
    video.focus()
  }

  const playOrPause = () => {
    const video = ref.current
    if (!video) return
    if (video.paused) play(video)
    else video.pause()
  }

  return (
    <>
      <video
        ref={ref}
        src={src}
        poster={poster}
        aria-label={label}
        tabIndex={-1}
        className="size-full object-cover"
        muted={!sound}
        loop={!sound}
        autoPlay={!reduced}
        playsInline
        preload="metadata"
        controls={sound}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
      />
      {!sound && (
        <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-2 p-3 md:p-4">
          <Button variant="secondary" size="icon-sm" aria-label={paused ? "Play" : "Pause"} onClick={playOrPause}>
            <HugeiconsIcon icon={paused ? PlayIcon : PauseIcon} strokeWidth={2} />
          </Button>
          {withSound && (
            <Button variant="secondary" size="sm" onClick={watchWithSound}>
              <HugeiconsIcon icon={VolumeHighIcon} strokeWidth={2} data-icon="inline-start" />
              Watch from the start, with sound
            </Button>
          )}
        </div>
      )}
    </>
  )
}

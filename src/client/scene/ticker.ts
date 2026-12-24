/** One animation loop for the whole page. It runs only while something is animating. */
type Frame = (now: number, dt: number) => boolean | void

const frames = new Set<Frame>()
let handle = 0, last = 0

function run(now: number) {
  // A long gap means the tab was hidden or the loop had stopped, so motion resumes instead of jumping.
  const dt = Math.min(.05, last ? (now - last) / 1000 : 1 / 60)
  last = now
  for (const frame of frames) if (frame(now, dt) === false) frames.delete(frame)
  if (frames.size) handle = requestAnimationFrame(run)
  else { handle = 0; last = 0 }
}

/** Calls `frame` every animation frame until it returns false. Adding it twice has no effect. */
export function animate(frame: Frame) {
  frames.add(frame)
  if (!handle) handle = requestAnimationFrame(run)
  return () => { frames.delete(frame) }
}

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const easeOut = (t: number) => 1 - (1 - t) ** 3
export const easeInOut = (t: number) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
/** Overshoots once and settles. */
export const spring = (t: number) => 1 - Math.exp(-6.5 * t) * Math.cos(9 * t)

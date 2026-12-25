const calm = matchMedia('(prefers-reduced-motion: reduce)')

/** The frames of a move and how long it takes, in ms. `side` is -1 or 1, and `much` is how strong it is this time, around 1. */
type Make = (side: number, much: number) => [frames: Keyframe[], ms: number]
/** A frame: how wide and high, how far up as a share of the height, and how far around in degrees. */
const at = (wide: number, high: number, up = 0, turn = 0, offset?: number, easing?: string): Keyframe =>
  ({ transform: `translateY(${(-up * 100).toFixed(1)}%) rotate(${turn.toFixed(1)}deg) scale(${wide.toFixed(3)},${high.toFixed(3)})`, ...(offset === undefined ? {} : { offset }), ...(easing ? { easing } : {}) })
const HOME = { transform: 'none' }

/** How a character is squashed. It stays on its feet. */
const SQUASHES: Make[] = [
  (_, m) => [[at(1.24 * m, .66), at(.88, 1.16, 0, 0, .36), at(1.08, .92, 0, 0, .62), at(.98, 1.03, 0, 0, .82), HOME], 460],
  (_, m) => [[at(1.2 * m, .72), at(.94, 1.08, 0, 0, .24), at(1.26 * m, .62, 0, 0, .46), at(.9, 1.13, 0, 0, .7), at(1.03, .97, 0, 0, .87), HOME], 580],
  (s, m) => [[at(1.24, .68, 0, s * 9 * m), at(.92, 1.12, 0, s * -7 * m, .36), at(1.09, .91, 0, s * 4, .62), at(.98, 1.02, 0, s * -2, .82), HOME], 520],
  (_, m) => [[at(1.18, .74), at(.76, 1.3 * m, 0, 0, .34), at(1.16, .82, 0, 0, .58), at(.95, 1.06, 0, 0, .8), HOME], 540],
  (s, m) => [[HOME, at(1.36 * m, .3, 0, 0, .22, 'ease-out'), at(1.36 * m, .32, 0, 0, .44), at(.84, 1.22, 0, s * 3, .66), at(1.06, .94, 0, 0, .84), HOME], 640],
]

/** How a button springs back when it is let go. `lean` is how far it was tipped, in degrees. */
const BUTTON: ((lean: number, side: number, much: number) => [Keyframe[], number])[] = [
  (l, _, m) => [[at(.93, .88, 0, l), at(1 + .05 * m, 1 + .09 * m, 0, -l * .6, .32), at(.98, .96, 0, l * .25, .62), HOME], 360],
  (l, s, m) => [[at(.93, .88, 0, l), at(1.02, 1.03, 0, s * 2.6 * m, .28), at(1, 1, 0, s * -1.9 * m, .52), at(1, 1, 0, s * .9, .76), HOME], 420],
  (l, _, m) => [[at(.93, .88, 0, l), at(.96, 1.13 * m, .04, 0, .3), at(1.05, .92, 0, 0, .58), at(.99, 1.02, 0, 0, .8), HOME], 380],
  (l, _, m) => [[at(.93, .88, 0, l), at(1.09 * m, .95, 0, -l * .4, .3), at(.97, 1.04, 0, 0, .6), HOME], 340],
]

const pick = (many: number, last: number) => { const next = Math.floor(Math.random() * (many - (last < 0 ? 0 : 1))); return last >= 0 && next >= last ? next + 1 : next }
const side = () => (Math.random() < .5 ? -1 : 1), much = () => .85 + Math.random() * .3
const running = new WeakMap<Element, Animation>()
function run(element: Element, [frames, duration]: [Keyframe[], number]) {
  if (calm.matches) return
  running.get(element)?.cancel()
  running.set(element, element.animate(frames, { duration: duration * (.92 + Math.random() * .16), easing: 'ease-out' }))
}

/** Squashes a character, in another way than last time. What it does on its own waits until it is done. */
let last = -1
export function squash(element: Element) {
  last = pick(SQUASHES.length, last)
  const [frames, duration] = SQUASHES[last](side(), much())
  run(element, [frames, duration])
  const idling = element.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation && animation.playState === 'running')
  for (const animation of idling) animation.pause()
  setTimeout(() => { for (const animation of idling) animation.play() }, duration)
}

let lastSpring = -1
export function spring(button: Element, lean: number) {
  lastSpring = pick(BUTTON.length, lastSpring)
  run(button, BUTTON[lastSpring](lean, side(), much()))
}

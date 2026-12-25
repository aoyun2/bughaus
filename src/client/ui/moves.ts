const calm = matchMedia('(prefers-reduced-motion: reduce)')

/** The frames of a move and how long it takes, in ms. `side` is -1 or 1, and `much` is how strong it is this time, around 1. */
type Make = (side: number, much: number) => [frames: Keyframe[], ms: number]
/** A frame: how wide and high, how far up as a share of the height, and how far around in degrees. */
const at = (wide: number, high: number, up = 0, turn = 0, offset?: number, easing?: string): Keyframe =>
  ({ transform: `translateY(${(-up * 100).toFixed(1)}%) rotate(${turn.toFixed(1)}deg) scale(${wide.toFixed(3)},${high.toFixed(3)})`, ...(offset === undefined ? {} : { offset }), ...(easing ? { easing } : {}) })
const HOME = { transform: 'none' }

/** What a character does. */
const CHARACTER = {
  jump: (s, m) => [[at(1.18, .72), at(.9, 1.14, .26 * m, s * 11 * m, .34, 'ease-in'), at(1.16, .8, 0, 0, .68), at(.96, 1.05, 0, 0, .84), HOME], 520],
  twirl: (s, m) => [[HOME, at(.12, 1.08, .08 * m, s * 5, .22), at(1.06, .98, .12 * m, s * -6, .44), at(.12, 1.06, .06, s * 4, .64), at(1.08, .94, 0, 0, .84), HOME], 560],
  tumble: (s, m) => [[at(1.14, .78), at(.94, 1.08, .3 * m, s * 170, .4), at(1, 1, .1, s * 330, .72), at(1.18, .78, 0, s * 360, .84), at(.97, 1.04, 0, s * 360, .93), at(1, 1, 0, s * 360)], 680],
  chomp: (s, m) => [[HOME, at(.94, 1.12 * m, 0, s * 3, .16), at(1.12, .84, 0, s * -2, .34), at(.95, 1.1, 0, s * -4, .54), at(1.1, .86, 0, s * 2, .74), HOME], 480],
  sneeze: (s, m) => [[HOME, at(.97, 1.04, 0, s * -12 * m, .3), at(.97, 1.05, 0, s * -15 * m, .46), at(1.16, .8, 0, s * 17 * m, .58, 'ease-out'), at(.98, 1.03, 0, s * -4, .8), HOME], 640],
  peer: (s, m) => [[HOME, at(1.2 * m, 1.2 * m, 0, s * 7, .28), at(1.2 * m, 1.2 * m, 0, s * -6, .58), at(.96, .97, 0, 0, .84), HOME], 620],
  land: (s, m) => [[at(.88, 1.16, .9 * m, s * 9), at(.92, 1.12, 0, s * 3, .42, 'ease-out'), at(1.24, .68, 0, 0, .54), at(.95, 1.08, .05, 0, .76), HOME], 460],
  wobble: (s, m) => [[HOME, at(1, 1, 0, s * 15 * m, .2), at(1, 1, 0, s * -12 * m, .42), at(1, 1, 0, s * 7, .64), at(1, 1, 0, s * -3, .84), HOME], 620],
  flatten: (s, m) => [[HOME, at(1.36 * m, .3, 0, 0, .22, 'ease-out'), at(1.36 * m, .32, 0, 0, .44), at(.82, 1.26, .1, s * 4, .66), at(1.06, .94, 0, 0, .84), HOME], 640],
  hop: (s, m) => [[at(1.1, .84), at(.96, 1.06, .16 * m, s * -8, .24), at(1.1, .86, 0, 0, .46), at(.96, 1.06, .11 * m, s * 8, .68), at(1.07, .92, 0, 0, .88), HOME], 580],
} satisfies Record<string, Make>
export type Act = keyof typeof CHARACTER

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

/** Makes a character do one of these, and not what any character did last if there is a choice. */
let lastAct = ''
export function act(element: Element, ...acts: Act[]) {
  const choices = acts.length > 1 ? acts.filter(name => name !== lastAct) : acts, name = choices[Math.floor(Math.random() * choices.length)]
  lastAct = name
  run(element, CHARACTER[name](side(), much()))
}

let lastSpring = -1
export function spring(button: Element, lean: number) {
  lastSpring = pick(BUTTON.length, lastSpring)
  run(button, BUTTON[lastSpring](lean, side(), much()))
}

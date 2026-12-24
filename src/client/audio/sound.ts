import { effect } from '@preact/signals'
import { settings } from '../settings'
import index from './sprite.json'

/**
 * Moves use recordings of a chess piece on a wooden board. Checks, results, calls and messages use notes from a recorded
 * marimba. The notes all belong to one major chord, so two that overlap are in tune.
 */
type Sample = keyof typeof index
interface Layer { gain: number; rate?: number; lowpass?: number; space?: number; delay?: number; /** Plays at exactly this pitch, as notes must. */ exact?: boolean }
type Recipe = [Sample, Layer][]

/** The recorded notes, in semitones from C5. */
const NOTES: [Sample, number][] = [['B3', -13], ['C5', 0], ['G5', 7], ['B5', 11], ['F6', 17]]

/** A note some semitones from C5, played from the nearest recording. */
function note(semitones: number, gain: number, delay = 0): Recipe[number] {
  const [sample, pitch] = NOTES.reduce((best, other) => (Math.abs(other[1] - semitones) < Math.abs(best[1] - semitones) ? other : best))
  return [sample, { gain, delay, rate: 2 ** ((semitones - pitch) / 12), space: .22, lowpass: 5200, exact: true }]
}

const RECIPES = {
  lift: [['knock', { gain: .1, rate: 1.7, lowpass: 3200 }]],
  move: [['knock', { gain: .8, space: .03 }]],
  capture: [['take', { gain: .95, space: .04 }]],
  drop: [['take', { gain: .5, rate: 1.12, space: .04 }], ['knock', { gain: .6, rate: .9 }]],
  receive: [['knock', { gain: .22, rate: 1.4 }]],
  check: [note(7, .3), note(12, .3, .07)],
  mate: [['take', { gain: .9, rate: .85, space: .1 }], note(-12, .5), note(-5, .4, .02)],
  /** The king hits the board, and bounces twice. */
  topple: [['take', { gain: 1, rate: .78, space: .14 }], ['knock', { gain: .5, rate: .85, delay: .26 }], ['knock', { gain: .25, rate: .95, delay: .41 }]],
  win: [note(0, .32), note(4, .32, .1), note(7, .32, .2), note(12, .42, .3), note(0, .25, .3)],
  lose: [note(4, .3), note(0, .3, .16), note(-5, .36, .32)],
  draw: [note(7, .3), note(0, .3, .16)],
  great: [['knock', { gain: .4 }]],
  brilliant: [['take', { gain: 1, rate: .9, space: .08 }], note(-12, .4)],
  tick: [note(0, .26)],
  start: [note(12, .36), note(0, .24)],
  lowTime: [note(16, .3), note(16, .3, .13)],
  premove: [['knock', { gain: .1, rate: 1.9, lowpass: 3000 }]],
  refuse: [['knock', { gain: .3, rate: .62, lowpass: 900 }], ['knock', { gain: .25, rate: .56, lowpass: 900, delay: .09 }]],
  message: [note(16, .13)],
  emote: [note(12, .12), note(16, .12, .06)],
  call: [note(7, .26), note(16, .28, .09)],
  press: [['knock', { gain: .09, rate: 2, lowpass: 4200 }]],
  confirm: [['knock', { gain: .3, rate: 1.3 }]],
  seat: [['knock', { gain: .5, rate: 1.05 }]],
} satisfies Record<string, Recipe>

export type Sound = keyof typeof RECIPES

let context: AudioContext | null = null
let bus: { dry: AudioNode; space: AudioNode; out: GainNode } | null = null
let sprite: AudioBuffer | null = null
const LEVEL = 1.6

/** Browsers allow sound only after a touch or key press, so the first one starts everything. */
export function installSound() {
  const wake = () => {
    if (!context) begin()
    if (context && context.state !== 'running') void context.resume()
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, wake, { capture: true, passive: true })
  // iOS leaves the context interrupted after a call or a switch of app.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && context) void context.resume() })
  effect(() => { const { volume } = settings.value; if (bus && context) bus.out.gain.setTargetAtTime(volume * LEVEL, context.currentTime, .02) })
}

function begin() {
  if (!window.AudioContext) return
  // Mixes with the player's own music instead of stopping it.
  const session = (navigator as { audioSession?: { type: string } }).audioSession
  if (session) session.type = 'ambient'
  context = new AudioContext({ latencyHint: 'interactive' })
  bus = makeBus(context)
  void loadSprite(context)
}

async function loadSprite(ctx: AudioContext) {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}sound/sprite.flac`)
    sprite = await ctx.decodeAudioData(await response.arrayBuffer())
  } catch { /* The game runs without sound. */ }
}

/** `level` scales the whole sound, `pan` runs from -1 to 1 and `delay` is in seconds. */
interface Playing { level?: number; pan?: number; delay?: number }

export const play = (sound: Sound, playing?: Playing) => perform(RECIPES[sound], playing)

function perform(recipe: Recipe, { level = 1, pan = 0, delay = 0 }: Playing = {}) {
  if (!context || !bus || !sprite || context.state !== 'running' || !settings.value.volume) return
  const ctx = context, now = ctx.currentTime
  for (const [name, layer] of recipe) {
    const [offset, length] = index[name], source = ctx.createBufferSource(), gain = ctx.createGain(), panner = ctx.createStereoPanner()
    source.buffer = sprite
    // A small change of pitch and volume keeps repeated moves from sounding identical.
    const vary = layer.exact ? 0 : Math.random() - .5
    source.playbackRate.value = (layer.rate ?? 1) * (1 + vary * .08)
    gain.gain.value = layer.gain * level * (1 + vary * .2)
    panner.pan.value = pan
    let node: AudioNode = source
    if (layer.lowpass) {
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'; filter.frequency.value = layer.lowpass
      node = node.connect(filter)
    }
    node.connect(gain).connect(panner).connect(bus.dry)
    if (layer.space) {
      const send = ctx.createGain()
      send.gain.value = layer.space
      panner.connect(send).connect(bus.space)
    }
    source.start(now + delay + (layer.delay ?? 0), offset, length)
  }
}

/** Steps up a major chord. */
const CHORD = [0, 4, 7, 12, 16]

/** The sound of a highly rated move: the piece landing, then a higher note as the light gets to each target. */
export function playGrade(brilliant: boolean, arrivals: number[], { level = 1, pan = 0 }: Playing = {}) {
  play(brilliant ? 'brilliant' : 'great', { level, pan })
  let last = 0
  arrivals.slice(0, CHORD.length).forEach((at, i) => {
    // Targets reached together are still heard one after another.
    last = Math.max(at / 1000, i ? last + .085 : 0)
    perform([note(CHORD[i], brilliant ? .42 : .3)], { level, pan, delay: last })
  })
}

/** Stereo noise with early reflections and a tail in which high frequencies fade faster than low ones. */
function room(ctx: BaseAudioContext, seconds = .7) {
  const rate = ctx.sampleRate, length = Math.round(rate * seconds), impulse = ctx.createBuffer(2, length, rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    let dark = 0
    for (let i = Math.round(.01 * rate); i < length; i++) {
      const t = i / rate - .01, noise = Math.random() * 2 - 1
      const k = Math.exp(-2 * Math.PI * (7000 * Math.exp(-t * 3) + 400) / rate)
      dark = noise * (1 - k) + dark * k
      data[i] = (dark * .85 + noise * .15 * Math.exp(-t * 12)) * Math.exp(-t * 9) * (1 - Math.exp(-t * 400))
    }
    for (const [at, level] of [[.011, .5], [.019, .38], [.027, .3], [.041, .22]]) {
      const i = Math.round((.01 + at + channel * .0023) * rate)
      data[i] += level * (channel ? -1 : 1)
    }
  }
  return impulse
}

function makeBus(ctx: AudioContext) {
  const filter = (type: BiquadFilterType, frequency: number, gain = 0, q = .7) => {
    const f = ctx.createBiquadFilter()
    f.type = type; f.frequency.value = frequency; f.gain.value = gain; f.Q.value = q
    return f
  }
  const chain = (...nodes: AudioNode[]) => { for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]) }
  const compressor = (threshold: number, knee: number, ratio: number, attack: number, release: number) => {
    const c = ctx.createDynamicsCompressor()
    c.threshold.value = threshold; c.knee.value = knee; c.ratio.value = ratio; c.attack.value = attack; c.release.value = release
    return c
  }
  const glue = compressor(-20, 8, 3, .012, .28), limiter = compressor(-2, 0, 20, .002, .12), out = ctx.createGain()
  out.gain.value = settings.value.volume * LEVEL
  chain(glue, out, limiter, ctx.destination)

  const dry = ctx.createGain()
  chain(dry, filter('highpass', 45, 0, .6), glue)

  const space = ctx.createGain(), convolver = ctx.createConvolver(), level = ctx.createGain()
  convolver.buffer = room(ctx); level.gain.value = .5
  chain(space, filter('highpass', 220), convolver, filter('lowpass', 6500), level, glue)

  return { dry, space, out }
}

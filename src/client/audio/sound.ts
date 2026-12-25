import { effect } from '@preact/signals'
import type { Emote } from '../../shared/protocol'
import { settings } from '../settings'
import index from './sprite.json'

/**
 * Moves use recordings of a chess piece on a wooden board. Checks, results, calls and messages use notes from a recorded
 * marimba. The notes all belong to one major chord, so two that overlap are in tune.
 */
type Sample = keyof typeof index
interface Layer { gain: number; rate?: number; lowpass?: number; space?: number; delay?: number; /** A short low tone under a knock, as from the table below the board. */ body?: number; /** Plays at exactly this pitch, as notes must. */ exact?: boolean; /** How many semitones it slides, up or down, while it sounds. */ glide?: number }
type Recipe = [Sample, Layer][]

/** The recorded notes, in semitones from C5. */
const NOTES: [Sample, number][] = [['B3', -13], ['C5', 0], ['G5', 7], ['B5', 11], ['F6', 17]]

/** A note some semitones from C5, played from the nearest recording. */
function note(semitones: number, gain: number, delay = 0): Recipe[number] {
  const [sample, pitch] = NOTES.reduce((best, other) => (Math.abs(other[1] - semitones) < Math.abs(best[1] - semitones) ? other : best))
  return [sample, { gain, delay, rate: 2 ** ((semitones - pitch) / 12), space: .22, lowpass: 3000, exact: true }]
}

/** A note that slides. */
const slide = (semitones: number, glide: number, gain: number, delay = 0): Recipe[number] => { const [sample, layer] = note(semitones, gain, delay); return [sample, { ...layer, glide }] }

/*
 * A phone's speaker plays little below about 400 Hz. So every sound that has to be heard has part of itself above that, and the low
 * parts only add weight where there is a speaker for them.
 */
const RECIPES = {
  lift: [['knock', { gain: .12, rate: 1.15, lowpass: 1500 }]],
  move: [['knock', { gain: .95, rate: .8, lowpass: 2600, space: .05, body: .5 }]],
  capture: [['take', { gain: .85, rate: .8, lowpass: 2900, space: .07, body: .85 }], ['knock', { gain: .5, rate: .66, lowpass: 1600, delay: .028 }]],
  drop: [['knock', { gain: .85, rate: .7, lowpass: 2200, space: .06, body: .8 }], ['take', { gain: .22, rate: .9, lowpass: 2400, space: .05 }]],
  receive: [['knock', { gain: .26, rate: .95, lowpass: 1700, body: .15 }]],
  check: [note(0, .3), note(7, .3, .085)],
  mate: [['take', { gain: .9, rate: .72, lowpass: 2600, space: .12, body: 1 }], note(-12, .55), note(-5, .4, .03)],
  /** The king hits the board, and bounces twice. */
  topple: [['take', { gain: 1, rate: .66, lowpass: 2400, space: .16, body: 1 }], ['knock', { gain: .5, rate: .72, lowpass: 1800, delay: .26, body: .35 }], ['knock', { gain: .25, rate: .8, lowpass: 1600, delay: .41 }]],
  win: [note(0, .4), note(4, .4, .1), note(7, .42, .2), note(12, .5, .3), note(0, .3, .3)],
  lose: [note(7, .36), note(4, .36, .17), note(0, .42, .34), note(-12, .3, .34)],
  draw: [note(4, .38), note(0, .38, .17)],
  great: [['knock', { gain: .5, rate: .8, lowpass: 2400, body: .4 }]],
  brilliant: [['take', { gain: .95, rate: .76, lowpass: 2700, space: .1, body: 1 }], note(-12, .45)],
  /** The countdown climbs a chord, and the start completes it. */
  three: [note(0, .5), ['knock', { gain: .5, rate: .8, lowpass: 2200, body: .4 }]],
  two: [note(4, .5), ['knock', { gain: .5, rate: .84, lowpass: 2200, body: .4 }]],
  one: [note(7, .52), ['knock', { gain: .55, rate: .88, lowpass: 2200, body: .45 }]],
  start: [note(12, .6), note(7, .42, .015), note(0, .4, .03), ['take', { gain: .8, rate: .78, lowpass: 2700, space: .1, body: .9 }]],
  lowTime: [note(4, .32), note(4, .32, .15)],
  premove: [['knock', { gain: .13, rate: 1.25, lowpass: 1500 }]],
  refuse: [['knock', { gain: .4, rate: .55, lowpass: 700, body: .25 }], ['knock', { gain: .32, rate: .5, lowpass: 700, delay: .1 }]],
  message: [note(7, .26)],
  sent: [['knock', { gain: .2, rate: 1.1, lowpass: 2000 }]],
  call: [note(0, .34), note(7, .38, .1)],
  press: [['knock', { gain: .11, rate: .98, lowpass: 1500, body: .1 }]],
  confirm: [['knock', { gain: .27, rate: .82, lowpass: 1900, body: .25 }]],
  seat: [['knock', { gain: .6, rate: .75, lowpass: 2000, space: .05, body: .4 }]],
} satisfies Record<string, Recipe>

/** What each emote sounds like, for everyone at the table. */
const EMOTES: Record<Emote, Recipe> = {
  // Down a step at a time, and then it gives up.
  son: [note(4, .42), note(3, .42, .17), note(2, .42, .34), slide(1, -3, .52, .51)],
  // A question.
  who: [note(0, .4), slide(4, 4, .5, .17)],
  sixseven: [note(9, .4), note(11, .4, .17), note(9, .4, .34), note(11, .42, .51)],
  sideeye: [slide(7, -6, .5)],
  // He, he, he, haw.
  haw: [note(12, .36), note(12, .36, .12), note(12, .36, .24), slide(5, -4, .56, .4)],
  // It shakes faster and faster, and a little gets out.
  holding: [...[0, .1, .19, .27, .34, .4].map((delay, i): Recipe[number] => ['knock', { gain: .3 + i * .05, rate: 1.05 + i * .05, lowpass: 1500, delay }]), slide(12, 3, .36, .48)],
  happy: [0, 4, 7, 12, 16].map((semitones, i) => note(semitones, .36, i * .06)),
  // Bubbles.
  cooked: [0, .1, .17, .29, .36, .47].map((delay, i): Recipe[number] => ['knock', { gain: .62, rate: .62 + i % 3 * .13, lowpass: 1700, glide: 11, delay, space: .1 }]),
  // The sunglasses fall, land, and that is that.
  ez: [slide(16, -12, .34), ['take', { gain: .5, rate: 1, lowpass: 2600, delay: .3 }], note(7, .34, .42), note(12, .42, .52)],
  // Two taps, and the game is over.
  gg: [['knock', { gain: .7, rate: .85, lowpass: 2400, body: .4 }], ['knock', { gain: .75, rate: .95, lowpass: 2400, body: .4, delay: .13 }], note(0, .36, .28), note(7, .4, .28)],
}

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
export const playEmote = (emote: Emote, playing?: Playing) => perform(EMOTES[emote] ?? RECIPES.message, playing)

function perform(recipe: Recipe, { level = 1, pan = 0, delay = 0 }: Playing = {}) {
  if (!context || !bus || !sprite || context.state !== 'running' || !settings.value.volume) return
  const ctx = context, now = ctx.currentTime
  for (const [name, layer] of recipe) {
    const [offset, length] = index[name], source = ctx.createBufferSource(), gain = ctx.createGain(), panner = ctx.createStereoPanner()
    source.buffer = sprite
    // A small change of pitch and volume keeps repeated moves from sounding identical.
    const vary = layer.exact ? 0 : Math.random() - .5
    const at = now + delay + (layer.delay ?? 0), rate = (layer.rate ?? 1) * (1 + vary * .08)
    source.playbackRate.setValueAtTime(rate, at)
    if (layer.glide) source.playbackRate.exponentialRampToValueAtTime(rate * 2 ** (layer.glide / 12), at + (layer.exact ? .32 : .09))
    const loud = layer.gain * level * (1 + vary * .2)
    // It swells for a few milliseconds, which takes the click off its start.
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(loud, at + ATTACK)
    panner.pan.value = pan
    let node: AudioNode = source
    if (layer.lowpass) {
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'; filter.frequency.value = layer.lowpass; filter.Q.value = .5
      node = node.connect(filter)
    }
    node.connect(gain).connect(panner).connect(bus.dry)
    if (layer.space) {
      const send = ctx.createGain()
      send.gain.value = layer.space
      panner.connect(send).connect(bus.space)
    }
    source.start(at, offset, length)
    if (layer.body) thump(ctx, at, layer.body * level, panner)
  }
}

/** How long a sound takes to reach its volume, in seconds. */
const ATTACK = .004

/** A low tone that falls and fades within a tenth of a second. */
function thump(ctx: AudioContext, at: number, level: number, to: AudioNode) {
  const tone = ctx.createOscillator(), gain = ctx.createGain()
  tone.frequency.setValueAtTime(168, at); tone.frequency.exponentialRampToValueAtTime(78, at + .07)
  gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(level * .34, at + .006); gain.gain.exponentialRampToValueAtTime(.0008, at + .13)
  tone.connect(gain).connect(to)
  tone.start(at); tone.stop(at + .14)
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
  // Warm: a little more below, and less of the brightness that makes wood sound like glass.
  chain(dry, filter('highpass', 45, 0, .6), filter('lowshelf', 190, 2.5), filter('highshelf', 3200, -7), glue)

  const space = ctx.createGain(), convolver = ctx.createConvolver(), level = ctx.createGain()
  convolver.buffer = room(ctx); level.gain.value = .5
  chain(space, filter('highpass', 220), convolver, filter('lowpass', 3200), level, glue)

  return { dry, space, out }
}

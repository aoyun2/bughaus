import { effect } from '@preact/signals'
import { settings } from '../settings'
import index from './sprite.json'

/**
 * Sounds are layers of recorded wood, chips, glass and bells (Kenney, CC0) played through one bus:
 * one tone curve, one room and one compressor, so separate recordings sound like one table.
 */
type Sample = keyof typeof index
interface Layer { gain: number; rate?: number; lowpass?: number; space?: number; body?: number; delay?: number }
type Recipe = [Sample, Layer][]

const RECIPES = {
  lift: [['woodLight', { gain: .16, rate: 1.5, lowpass: 5200 }]],
  move: [['woodMedium', { gain: .62, body: .35, space: .1 }], ['woodLight', { gain: .38, rate: .95, space: .06 }]],
  capture: [['woodHeavy', { gain: .7, body: .55, space: .12 }], ['woodLight', { gain: .6, rate: 1.12, space: .1 }], ['chip', { gain: .1, rate: .8, delay: .012 }]],
  drop: [['woodHeavy', { gain: .75, rate: .92, body: .7, space: .16 }], ['woodMedium', { gain: .55, rate: 1.1 }], ['soft', { gain: .35 }]],
  receive: [['chip', { gain: .2, rate: .9, space: .14 }], ['woodLight', { gain: .22, rate: 1.3, delay: .008 }]],
  check: [['glass', { gain: .34, rate: 1.1, space: .35 }], ['glassLight', { gain: .16, rate: .8, space: .3, delay: .05 }]],
  mate: [['softHeavy', { gain: .8, body: .8, space: .5 }], ['bell', { gain: .5, rate: .84, space: .7 }], ['woodHeavy', { gain: .7, space: .3 }]],
  win: [['confirm', { gain: .3, space: .6 }], ['bell', { gain: .3, rate: 1.5, space: .6, delay: .16 }], ['shimmer', { gain: .14, space: .7, delay: .2 }]],
  lose: [['bell', { gain: .34, rate: .67, lowpass: 1400, space: .6 }], ['soft', { gain: .4, delay: .02 }]],
  draw: [['bell', { gain: .28, rate: 1, lowpass: 2600, space: .5 }]],
  raise: [['shimmer', { gain: .12, rate: .8, space: .5 }]],
  great: [['woodMedium', { gain: .4, rate: 1.1, body: .3, space: .2 }]],
  brilliant: [['boom', { gain: .4, rate: 1.35, body: .8, space: .4 }], ['woodHeavy', { gain: .75, rate: .8, body: .8 }]],
  /** A ring crossing one square, and a square that stays lit. */
  ring: [['woodLight', { gain: .3, space: .3 }], ['glassLight', { gain: .05, rate: 1.2, space: .5 }]],
  reach: [['bell', { gain: .34, rate: 1.32, space: .6 }], ['woodMedium', { gain: .5, rate: 1.1, body: .4, space: .15 }]],
  tick: [['click', { gain: .2, rate: .8, space: .08 }]],
  lowTime: [['drop', { gain: .3, rate: 1.1, space: .15 }], ['drop', { gain: .3, rate: 1.1, space: .15, delay: .13 }]],
  start: [['bell', { gain: .3, rate: 1.7, space: .4 }], ['woodMedium', { gain: .5, body: .4 }]],
  premove: [['woodLight', { gain: .12, rate: 1.9, lowpass: 3600 }]],
  refuse: [['refuse', { gain: .14, lowpass: 1800 }]],
  message: [['drop', { gain: .16, rate: 1.35, space: .12 }]],
  emote: [['pluck', { gain: .1, rate: 1.1, lowpass: 5000, space: .2 }], ['soft', { gain: .2 }]],
  call: [['drop', { gain: .3, rate: 1.7, space: .2 }], ['drop', { gain: .26, rate: 2.1, space: .2, delay: .07 }]],
  press: [['click', { gain: .1, rate: 1.1 }], ['woodLight', { gain: .1, rate: 1.7, lowpass: 3600 }]],
  confirm: [['woodLight', { gain: .3, rate: 1.2 }], ['confirm', { gain: .1, rate: 1.4, space: .3, delay: .02 }]],
  seat: [['woodMedium', { gain: .4, rate: 1.05, body: .3 }], ['chip', { gain: .06, rate: .8 }]],
} satisfies Record<string, Recipe>

export type Sound = keyof typeof RECIPES

let context: AudioContext | null = null
let bus: { dry: AudioNode; space: AudioNode; body: AudioNode; out: GainNode } | null = null
let sprite: AudioBuffer | null = null
const turns = new Map<Sample, number>()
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
  } catch { /* The game stays silent. */ }
}

/** `level` scales the whole sound, `pan` runs from -1 to 1, `delay` is in seconds and `rate` changes the pitch. */
interface Playing { level?: number; pan?: number; delay?: number; rate?: number }

export function play(sound: Sound, { level = 1, pan = 0, delay = 0, rate = 1 }: Playing = {}) {
  if (!context || !bus || !sprite || context.state !== 'running' || !settings.value.volume) return
  const ctx = context, now = ctx.currentTime
  for (const [name, layer] of RECIPES[sound] as Recipe) {
    const takes = index[name], turn = turns.get(name) ?? Math.floor(Math.random() * takes.length)
    // The recordings take turns, with a small change of pitch, so repeated moves do not sound stamped.
    turns.set(name, (turn + 1) % takes.length)
    const [offset, length] = takes[turn]
    const source = ctx.createBufferSource()
    source.buffer = sprite
    source.playbackRate.value = (layer.rate ?? 1) * rate * (1 + (Math.random() - .5) * .05)
    const gain = ctx.createGain(), panner = ctx.createStereoPanner()
    gain.gain.value = layer.gain * level
    panner.pan.value = pan
    let node: AudioNode = source
    if (layer.lowpass) {
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'; filter.frequency.value = layer.lowpass
      node = node.connect(filter)
    }
    node.connect(gain).connect(panner).connect(bus.dry)
    for (const [target, amount] of [[bus.space, layer.space], [bus.body, layer.body]] as const) {
      if (!amount) continue
      const send = ctx.createGain()
      send.gain.value = amount
      panner.connect(send).connect(target)
    }
    source.start(now + delay + (layer.delay ?? 0), offset, length)
  }
}

/** Steps of a major chord, for the squares that a ripple leaves lit. */
const CHORD = [1, 1.26, 1.5, 2]

/** The sound of a ripple: the landing, a run of knocks that rises and dies away with the ring, and a bell as each kept square is reached. A ring takes `cross` ms per square. */
export function playRipple(brilliant: boolean, cross: number, arrivals: number[], { level = 1, pan = 0 }: Playing = {}) {
  play(brilliant ? 'brilliant' : 'great', { level, pan })
  const steps = brilliant ? 7 : 3
  for (let i = 1; i <= steps; i++) play('ring', { level: level * (1 - i / (steps + 1)) ** 1.2, pan, delay: i * cross / 1000, rate: 1 + i * .09 })
  // Squares reached together ring as a chord; only the first few are heard.
  arrivals.slice(0, CHORD.length).forEach((at, i) => play('reach', { level: level * (i ? .75 : 1), pan, delay: at / 1000 + i * .07, rate: CHORD[i] }))
}

/** Stereo noise with early reflections and a tail whose highs die faster than its lows. */
function room(ctx: BaseAudioContext, seconds = 1.5) {
  const rate = ctx.sampleRate, length = Math.round(rate * seconds), impulse = ctx.createBuffer(2, length, rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    let dark = 0
    for (let i = Math.round(.01 * rate); i < length; i++) {
      const t = i / rate - .01, noise = Math.random() * 2 - 1
      const k = Math.exp(-2 * Math.PI * (7000 * Math.exp(-t * 3) + 400) / rate)
      dark = noise * (1 - k) + dark * k
      data[i] = (dark * .85 + noise * .15 * Math.exp(-t * 12)) * Math.exp(-t * 4.6) * (1 - Math.exp(-t * 400))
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
  chain(dry, filter('highpass', 38, 0, .6), filter('lowshelf', 110, 2.5), filter('peaking', 3200, -2.5, .9), filter('highshelf', 9000, -3), glue)

  const space = ctx.createGain(), convolver = ctx.createConvolver(), level = ctx.createGain()
  convolver.buffer = room(ctx); level.gain.value = .5
  chain(space, filter('highpass', 220), convolver, filter('lowpass', 6500), level, glue)

  // Low end driven into harmonics, so a phone speaker still carries the weight of a hit.
  const body = ctx.createGain(), shaper = ctx.createWaveShaper(), bodyLevel = ctx.createGain()
  shaper.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 1023 * 2 - 1) * 2.6) / Math.tanh(2.6))
  bodyLevel.gain.value = .5
  chain(body, filter('lowpass', 150, 0, .8), shaper, filter('lowpass', 420), bodyLevel, glue)
  return { dry, space, body, out }
}

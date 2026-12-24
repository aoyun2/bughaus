import { effect, signal } from '@preact/signals'

export const BOARDS = ['ink', 'brown', 'blue', 'green', 'purple', 'grey', 'wood', 'maple', 'marble'] as const
export const PIECE_SETS = ['ink', 'cburnett', 'merida', 'chessnut', 'mpchess', 'fantasy', 'rhosgfx'] as const
export type BoardTheme = (typeof BOARDS)[number]
export type PieceSet = (typeof PIECE_SETS)[number]
export const SPEEDS = [0, 80, 130, 220] as const
export type EffectsLevel = 'full' | 'subtle' | 'off'

/** This device's own preferences. Nothing here affects other players. */
export interface Settings {
  board: BoardTheme
  pieces: PieceSet
  /** Flashes, particles and motion when something good happens. */
  effects: EffectsLevel
  /** Rate good moves with the engine on this device. */
  grades: boolean
  volume: number
  moveBy: 'both' | 'drag' | 'tap'
  /** Piece animation in ms. */
  speed: 0 | 80 | 130 | 220
  dests: boolean
  lastMove: boolean
  coordinates: boolean
  premove: boolean
  autoQueen: boolean
  confirmResign: boolean
  /** Enlarge a dragged piece under a finger. */
  magnify: boolean
  /** Lean the scene with the pointer. */
  sway: boolean
  haptics: boolean
  /** Show other players' emotes and chat over the boards. */
  bubbles: boolean
  lowTime: boolean
}

const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

export const DEFAULTS: Settings = {
  board: 'ink', pieces: 'ink', effects: calm ? 'subtle' : 'full', grades: true, volume: .8, moveBy: 'both', speed: 130,
  dests: true, lastMove: true, coordinates: true, premove: true, autoQueen: false, confirmResign: true,
  magnify: true, sway: !calm, haptics: true, bubbles: true, lowTime: true,
}

const KEY = 'bughaus.settings', LOOK = 'bughaus.look'

/** Storage can be missing or refuse writes, as in private windows. The app then runs on defaults. */
export function readStored<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
}
export function writeStored(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* Not kept on this device. */ }
}

function restore(): Settings {
  const stored = readStored<Partial<Settings>>(KEY) ?? {}, settings = { ...DEFAULTS }
  for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    if (typeof stored[key] === typeof DEFAULTS[key]) Object.assign(settings, { [key]: stored[key] })
  }
  if (!BOARDS.includes(settings.board)) settings.board = DEFAULTS.board
  // Before there were ink pieces, everyone had these two. Whoever still has them gets the new ones, once.
  if (readStored<string>(LOOK) !== 'ink') {
    writeStored(LOOK, 'ink')
    if (settings.board === 'brown') settings.board = 'ink'
    if (settings.pieces === 'cburnett') settings.pieces = 'ink'
  }
  if (!SPEEDS.includes(settings.speed)) settings.speed = DEFAULTS.speed
  if (!PIECE_SETS.includes(settings.pieces)) settings.pieces = DEFAULTS.pieces
  return settings
}

export const settings = signal<Settings>(restore())
effect(() => writeStored(KEY, settings.value))

export const change = (patch: Partial<Settings>) => { settings.value = { ...settings.value, ...patch } }

export const buzz = (pattern: number | number[]) => { if (settings.value.haptics) navigator.vibrate?.(pattern) }

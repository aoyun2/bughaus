import type { BoardCount, Seat } from './seats'

/** Everything the host chooses for a room. Personal display settings live in the client. */
export interface MatchConfig {
  /** Two boards for two teams of two, or three boards for two teams of three. */
  boards: BoardCount
  /** Starting time in seconds. */
  time: number
  /** Seconds added after each move. */
  increment: number
  /** Seconds that pass before the clock starts running on each move. */
  delay: number
  /** Share of the starting time each seat receives, for handicaps. */
  odds: number[]
  /** `chess960` shuffles the back rank, the same on every board. */
  start: 'standard' | 'chess960'
  /** `first`: one finished board ends the match. `both`: every board is played out and scored. */
  ends: 'first' | 'both'
  /** `wait`: a check that a dropped piece could block is not mate. `now`: mate is judged on the reserve in hand. */
  mate: 'wait' | 'now'
  /** `free`: promote to any piece. `partner`: take the piece from your partner's board, as in Tandemschach. Only with two boards. */
  promotion: 'free' | 'partner'
  /** A captured promoted piece reaches the reserve as a pawn. */
  demote: boolean
  dropCheck: boolean
  dropMate: boolean
  /** Highest rank a pawn may be dropped on, counted from its owner's side. */
  pawnRank: 4 | 5 | 6 | 7
  repetition: boolean
  /** Who may talk during play. */
  talk: 'all' | 'team' | 'off'
  /** Show when the engine rates a move highly. */
  grading: boolean
  /** Match wins needed to take the series. 0 is unlimited. */
  firstTo: number
  /** Swap colours between games. */
  rotate: boolean
  /** How people in line get to play: `even` gives everyone the same number of games, `winners` replaces the losing pair. */
  turns: 'even' | 'winners' | 'off'
}

export const DEFAULT_CONFIG: MatchConfig = {
  boards: 2, time: 180, increment: 0, delay: 0, odds: [1, 1, 1, 1, 1, 1],
  start: 'standard', ends: 'first', mate: 'wait', promotion: 'free',
  demote: true, dropCheck: true, dropMate: true, pawnRank: 7, repetition: true,
  talk: 'all', grading: true, firstTo: 0, rotate: true, turns: 'even',
}

/** Lichess's names, from the time a side needs for 40 moves. */
export function speedName({ time, increment, delay }: Pick<MatchConfig, 'time' | 'increment' | 'delay'>) {
  const expected = time + 40 * (increment + delay)
  return expected < 180 ? 'Bullet' : expected < 480 ? 'Blitz' : expected < 1500 ? 'Rapid' : 'Classical'
}

export const TIME_STEPS = [30, 60, 90, 120, 180, 240, 300, 420, 600, 900, 1200, 1800]
export const ODDS_STEPS = [1, 0.75, 0.5, 0.25]

/** Whether anything but the clock and the size of the teams differs from the usual rules. */
export const isCustom = (config: MatchConfig) =>
  (Object.keys(DEFAULT_CONFIG) as (keyof MatchConfig)[]).some(key => !['time', 'increment', 'boards'].includes(key) && String(config[key]) !== String(DEFAULT_CONFIG[key]))

type Check = (value: unknown) => boolean
const oneOf = (...options: unknown[]): Check => value => options.includes(value)
const integer = (min: number, max: number): Check => value => Number.isInteger(value) && (value as number) >= min && (value as number) <= max
const flag: Check = value => typeof value === 'boolean'

const CHECKS: { [K in keyof MatchConfig]: Check } = {
  boards: oneOf(2, 3),
  time: integer(15, 3600), increment: integer(0, 30), delay: integer(0, 30),
  odds: value => Array.isArray(value) && value.length === 6 && value.every(v => ODDS_STEPS.includes(v)),
  start: oneOf('standard', 'chess960'), ends: oneOf('first', 'both'), mate: oneOf('wait', 'now'), promotion: oneOf('free', 'partner'),
  demote: flag, dropCheck: flag, dropMate: flag, pawnRank: oneOf(4, 5, 6, 7), repetition: flag,
  talk: oneOf('all', 'team', 'off'), grading: flag, firstTo: integer(0, 10), rotate: flag, turns: oneOf('even', 'winners', 'off'),
}

/** Applies the valid entries of an untrusted patch and ignores the rest. */
export function patchConfig(config: MatchConfig, patch: unknown): MatchConfig {
  if (typeof patch !== 'object' || patch === null) return config
  const next = { ...config }
  for (const key of Object.keys(CHECKS) as (keyof MatchConfig)[]) {
    const value = (patch as Record<string, unknown>)[key]
    if (value !== undefined && CHECKS[key](value)) Object.assign(next, { [key]: value })
  }
  // The middle player has two boards beside theirs, so it would not be clear which one a piece came from.
  if (next.boards === 3) next.promotion = 'free'
  return next
}

export const startingClock = (config: MatchConfig, seat: Seat) => Math.round(config.time * 1000 * (config.odds[seat] ?? 1))

/** "3+0" in minutes and seconds; "3 d2" when a delay is used instead of an increment. */
export function clockLabel(config: Pick<MatchConfig, 'time' | 'increment' | 'delay'>) {
  const minutes = config.time / 60
  const base = config.time === 30 ? '½' : config.time === 90 ? '1½' : Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1)
  return config.delay && !config.increment ? `${base} d${config.delay}` : `${base}+${config.increment}${config.delay ? ` d${config.delay}` : ''}`
}

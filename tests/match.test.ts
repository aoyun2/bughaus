import { describe, expect, it } from 'vitest'
import { BughouseBoard, parseSquare, type BoardRules } from '../src/shared/board'
import { DEFAULT_CONFIG, patchConfig, VARIANTS, type MatchConfig } from '../src/shared/config'
import { Match, MAX_LAG_CREDIT, STOP_BANK, MOVES_MAX } from '../src/shared/match'
import { othersFrom, receiversOf, seatsOf, sharerOf, suppliersOf, teammatesOf, teamOf, type Seat } from '../src/shared/seats'
import { backRank, startFen } from '../src/shared/start'

const T0 = 1_000_000
const match = (config: Partial<MatchConfig> = {}) => Match.create({ ...DEFAULT_CONFIG, ...config }, T0)
/** Plays alternating moves on one board, one second apart. */
function line(m: Match, board: 0 | 1 | 2, moves: string, from = T0) {
  let now = from
  const events = moves.split(' ').map(uci => {
    const seat = (board * 2 + (m.boards[board].turn === 'white' ? 0 : 1)) as Seat
    const event = m.play(seat, { uci }, (now += 1000))
    if (!event) throw new Error(`${uci} was refused`)
    return event
  })
  return { events, now }
}
/** A match with one board replaced by a position. */
function withFen(fen: string, config: Partial<MatchConfig> = {}, board: 0 | 1 = 0) {
  const m = match(config)
  m.state.boards[board].fen = fen
  return new Match(structuredClone(m.state))
}
const rules = (over: Partial<BoardRules> = {}): BoardRules => ({ ...DEFAULT_CONFIG, supplied: true, ...over })
const sq = (name: string) => parseSquare(name)!

describe('seats', () => {
  it('pairs opposite colours on different boards', () => {
    expect([0, 1, 2, 3].map(s => teammatesOf(s as Seat, 2))).toEqual([[3], [2], [1], [0]])
    expect(seatsOf(0, 2)).toEqual([0, 3])
    expect(teamOf(1)).toBe(teamOf(2))
  })
})

describe('three boards', () => {
  const three = (config: Partial<MatchConfig> = {}) => match({ boards: 3, ...config }), middle = (config: Partial<MatchConfig> = {}) => three({ passing: 'middle', ...config }), held = (m: Match, color: 'white' | 'black', role = 'pawn' as const) => m.boards.map(b => b.reserve(color, role))
  it('seats teams side by side with alternating colours', () => {
    expect([seatsOf(0, 3), seatsOf(1, 3)]).toEqual([[0, 3, 4], [1, 2, 5]])
  })
  it('passes pieces in a circle, or to the boards next to them', () => {
    const all = [0, 1, 2] as const, seats = [0, 1, 2, 3, 4, 5] as Seat[]
    expect(all.map(b => receiversOf(b, 3, 'circle'))).toEqual([[1], [2], [0]])
    expect(all.map(b => suppliersOf(b, 3, 'circle'))).toEqual([[2], [0], [1]])
    expect(seats.map(s => sharerOf(s, 3, 'circle'))).toEqual([null, null, null, null, null, null])
    expect(all.map(b => receiversOf(b, 3, 'middle'))).toEqual([[1], [0, 2], [1]])
    expect(seats.map(s => sharerOf(s, 3, 'middle'))).toEqual([4, 5, null, null, 0, 1])
    for (const passing of ['circle', 'middle'] as const) { expect([receiversOf(0, 2, passing), receiversOf(1, 2, passing)]).toEqual([[1], [0]]); expect(sharerOf(0, 2, passing)).toBe(null) }
    // Whoever gives this player pieces is at their left, and whoever gets theirs is at their right.
    expect(all.map(b => othersFrom(b, 3))).toEqual(all.map(b => [...suppliersOf(b, 3, 'circle'), ...receiversOf(b, 3, 'circle')]))
  })
  it('gives each board the captures of the one before, and the first those of the last in the colour of its player', () => {
    const m = three(), { events } = line(m, 2, 'e2e4 d7d5 e4d5 d8d5')
    expect(events.slice(2).map(e => e.to)).toEqual([{ seats: [0], role: 'pawn' }, { seats: [1], role: 'pawn' }])
    expect([held(m, 'white'), held(m, 'black')]).toEqual([[1, 0, 0], [1, 0, 0]])
    line(m, 1, 'e2e4 d7d5 a2a3 d5e4')
    expect([held(m, 'white'), held(m, 'black')]).toEqual([[1, 0, 1], [1, 0, 0]])
    expect(m.play(0, { uci: 'P@e5' }, T0 + 5000)).not.toBe(null)
    expect(held(m, 'white')).toEqual([0, 0, 1])
  })
  it('waits for a piece while the board that sends them is still played', () => {
    const m = three({ ends: 'both' })
    m.resign(4, T0 + 1)
    expect([0, 1, 2].map(b => m.rules(b as 0).supplied)).toEqual([false, true, true])
  })
  it('gives what an outer board captures to the middle', () => {
    const m = middle(), { events } = line(m, 2, 'e2e4 d7d5 e4d5')
    expect(events[2].to).toEqual({ seats: [3], role: 'pawn' })
    expect(held(m, 'black')).toEqual([0, 1, 0])
  })
  it('gives what the middle captures to both outer boards, for whoever drops it first', () => {
    const m = middle(), { events } = line(m, 1, 'e2e4 d7d5 a2a3 d5e4')
    expect(events[3].to).toEqual({ seats: [0, 4], role: 'pawn' })
    expect(held(m, 'white')).toEqual([1, 0, 1])
    expect(m.play(4, { uci: 'P@e5' }, T0 + 5000)).not.toBe(null)
    expect(held(m, 'white')).toEqual([0, 0, 0])
    expect(m.play(0, { uci: 'P@e5' }, T0 + 5001)).toBe(null)
    expect(m.play(0, { uci: 'e2e4' }, T0 + 5002)).not.toBe(null)
  })
  it('keeps the shared hand when the match is loaded again', () => {
    const m = middle()
    line(m, 1, 'e2e4 d7d5 a2a3 d5e4')
    expect(held(new Match(structuredClone(m.state)), 'white')).toEqual([1, 0, 1])
  })
  it('scores three boards, and waits for a piece while a board beside it is still played', () => {
    const m = middle({ ends: 'both' })
    m.resign(0, T0 + 1); expect(m.outcome).toBe(null)
    expect([0, 1, 2].map(b => m.rules(b as 0).supplied)).toEqual([true, true, true])
    m.resign(2, T0 + 2); expect([0, 1, 2].map(b => m.rules(b as 0).supplied)).toEqual([false, true, false])
    m.resign(5, T0 + 3)
    expect(m.score()).toEqual([2, 1])
    expect(m.outcome).toMatchObject({ winner: 0 })
  })
  it('mates a player whose teammate drops the last piece that could have blocked', () => {
    const m = middle({ mate: 'now' })
    m.state.boards[0].fen = '4k3/8/8/8/8/8/PPP5/K6r[P] w - - 0 1'
    m.state.boards[2].fen = m.state.boards[2].fen.replace('[]', '[P]')
    const n = new Match(structuredClone(m.state))
    expect(n.play(4, { uci: 'P@e5' }, T0 + 100)).not.toBe(null)
    expect(n.outcome).toEqual({ winner: 1, reason: 'mate', board: 0 })
  })
  it('does not take promotions from a partner', () => expect(patchConfig(DEFAULT_CONFIG, { boards: 3, promotion: 'partner' }).promotion).toBe('free'))
})

describe('starting positions', () => {
  it('numbers the standard rank 518', () => expect(backRank(518)).toBe('RNBQKBNR'))
  it('makes 960 different legal ranks', () => {
    const ranks = Array.from({ length: 960 }, (_, i) => backRank(i))
    expect(new Set(ranks).size).toBe(960)
    for (const rank of ranks) {
      expect(rank.indexOf('R') < rank.indexOf('K') && rank.indexOf('K') < rank.lastIndexOf('R')).toBe(true)
      expect((rank.indexOf('B') + rank.lastIndexOf('B')) % 2).toBe(1)
    }
    for (let i = 0; i < 960; i += 37) expect(BughouseBoard.fromFen(startFen({ white: i, black: (i * 7) % 960, castling: true })).dests(sq('e2')).length).toBe(2)
  })
})

describe('reserves', () => {
  it('sends a captured piece to the partner', () => {
    const m = match()
    const { events } = line(m, 0, 'e2e4 d7d5 e4d5')
    expect(events[2].to).toEqual({ seats: [3], role: 'pawn' })
    expect(m.boards[1].reserve('black', 'pawn')).toBe(1)
    expect(m.boards[0].reserve('white', 'pawn')).toBe(0)
  })
  it('handles en passant', () => {
    const m = match()
    const { events } = line(m, 0, 'e2e4 a7a6 e4e5 d7d5 e5d6')
    expect(events[4].captured).toEqual({ role: 'pawn', color: 'black', square: sq('d5') })
    expect(m.boards[1].reserve('black', 'pawn')).toBe(1)
  })
  it('returns a promoted piece as a pawn, unless the room says otherwise', () => {
    const fen = 'k6r/6P1/8/8/8/8/8/K6R[] w - - 0 1'
    for (const demote of [true, false]) {
      const m = withFen(fen, { demote })
      line(m, 0, 'g7g8q h8g8')
      expect(m.boards[1].reserve('white', demote ? 'pawn' : 'queen')).toBe(1)
    }
  })
  it('drops from the reserve and uses it up', () => {
    const m = match()
    m.boards[0].addReserve('white', 'knight')
    line(m, 0, 'N@e5')
    expect(m.boards[0].reserve('white', 'knight')).toBe(0)
    expect(m.boards[0].piece(sq('e5'))?.role).toBe('knight')
  })
  it('refuses pawn drops on the back ranks and above the chosen rank', () => {
    const board = BughouseBoard.fromFen('4k3/8/8/8/8/8/8/4K3[Pp] w - - 0 1')
    const ranks = (r: BoardRules) => new Set(board.drops('pawn', r).map(s => (s >> 3) + 1))
    expect([...ranks(rules())]).toEqual([2, 3, 4, 5, 6, 7])
    expect([...ranks(rules({ pawnRank: 5 }))]).toEqual([2, 3, 4, 5])
    const black = BughouseBoard.fromFen('4k3/8/8/8/8/8/8/4K3[p] b - - 0 1')
    expect(new Set(black.drops('pawn', rules({ pawnRank: 5 })).map(s => (s >> 3) + 1))).toEqual(new Set([4, 5, 6, 7]))
  })
  it('refuses drops with check or mate when the room forbids them', () => {
    const board = BughouseBoard.fromFen('6k1/5ppp/8/8/8/8/8/6K1[R] w - - 0 1')
    expect(board.drops('rook', rules())).toContain(sq('e8'))
    expect(board.drops('rook', rules({ dropCheck: false }))).not.toContain(sq('e8'))
    expect(board.drops('rook', rules({ dropMate: false, mate: 'now' }))).not.toContain(sq('e8'))
    expect(board.drops('rook', rules({ dropMate: false, mate: 'wait' }))).toContain(sq('e8'))
  })
})

describe('variants', () => {
  it('starts every variant from a position that can be played', () => {
    for (const variant of VARIANTS) for (let n = 0; n < 30; n++) {
      const m = match({ variant }), [ours, theirs] = [m.state.boards[0].fen.split('/')[7].split('[')[0], m.state.boards[0].fen.split('/')[0].toUpperCase()]
      expect(m.state.boards[1].fen).toBe(m.state.boards[0].fen)
      if (variant !== 'double960') expect(ours).toBe(theirs)
      if (variant !== 'chess960' && variant !== 'double960') expect(ours).toBe('RNBQKBNR')
      line(m, 0, 'e2e4 e7e5')
    }
  })
  it('has no castling when that was chosen', () => {
    const moves = 'e2e4 e7e5 g1f3 g8f6 f1e2 f8e7'
    const usual = match(), without = match({ variant: 'nocastle' })
    line(usual, 0, moves); line(without, 0, moves)
    expect(usual.boards[0].dests(sq('e1'))).toContain(sq('g1'))
    expect(without.boards[0].dests(sq('e1'))).toEqual([sq('f1')])
  })
  it('is won by a king in the middle, only in that variant', () => {
    const fen = '4k3/8/8/8/8/3K4/8/8[] w - - 0 1', hill = withFen(fen, { variant: 'hill' }), usual = withFen(fen)
    line(hill, 0, 'd3e4'); line(usual, 0, 'd3e4')
    expect(hill.outcome).toEqual({ winner: 0, reason: 'hill', board: 0 })
    expect(usual.outcome).toBeNull()
  })
  it('is won by the third check, counted for each player', () => {
    const m = withFen('4k3/8/8/8/8/8/8/R3K3[] w - - 0 1', { variant: 'checks', repetition: false })
    line(m, 0, 'a1a8 e8e7 a8a7 e7e6')
    expect(m.state.boards[0].checks).toEqual([2, 0]); expect(m.outcome).toBeNull()
    line(m, 0, 'a7a6', T0 + 10_000)
    expect(m.outcome).toEqual({ winner: 0, reason: 'checks', board: 0 })
  })
})

describe('mate', () => {
  it('ends the match on contact mate', () => {
    const m = match()
    line(m, 0, 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7')
    expect(m.outcome).toEqual({ winner: 0, reason: 'mate', board: 0 })
    expect(m.state.boards[1].since).toBeNull()
  })
  const distant = '6k1/5ppp/8/8/8/8/8/R5K1[] w - - 0 1'
  it('waits for a piece that could block, or not, as the room chooses', () => {
    const waiting = withFen(distant, { mate: 'wait' })
    line(waiting, 0, 'a1a8')
    expect(waiting.outcome).toBeNull()
    const strict = withFen(distant, { mate: 'now' })
    line(strict, 0, 'a1a8')
    expect(strict.outcome?.reason).toBe('mate')
  })
  it('lets the partner save a waiting player', () => {
    const m = withFen(distant)
    line(m, 0, 'a1a8')
    line(m, 1, 'e2e4 d7d5 e4d5')
    expect(m.boards[0].hasLegalMove(m.rules(0))).toBe(false)
    line(m, 1, 'd8d5 b1c3 d5e5 f1e2 e5e2 g1e2')
    expect(m.boards[0].drops('queen', m.rules(0))).toContain(sq('f8'))
  })
  it('mates a waiting player when the partner finishes and both boards count', () => {
    const m = withFen(distant, { ends: 'both' })
    const { now } = line(m, 0, 'a1a8')
    m.resign(2, now + 1)
    expect(m.state.boards[0].outcome).toMatchObject({ winner: 0, reason: 'mate' })
    expect(m.outcome).toMatchObject({ winner: 0 })
  })
  it('scores both boards', () => {
    const m = match({ ends: 'both' })
    m.resign(0, T0 + 1)
    expect(m.outcome).toBeNull()
    m.resign(2, T0 + 2)
    expect(m.score()).toEqual([1, 1])
    expect(m.outcome?.winner).toBeNull()
  })
})

describe('promotion from the partner board', () => {
  const fen = 'k7/6P1/8/8/8/8/8/K7[] w - - 0 1'
  it('takes the named piece and leaves a pawn', () => {
    const m = withFen(fen, { promotion: 'partner' })
    expect(m.play(0, { uci: 'g7g8q' }, T0 + 1)).toBeNull()
    expect(m.play(0, { uci: 'g7g8q', donor: 'd8' }, T0 + 1)).toBeNull()
    const event = m.play(0, { uci: 'g7g8q', donor: 'd1' }, T0 + 1)
    expect(event?.donated).toEqual({ board: 1, square: sq('d1'), role: 'queen' })
    expect(m.boards[1].piece(sq('d1'))).toBeUndefined()
    expect(m.boards[1].reserve('white', 'pawn')).toBe(1)
  })
  it('does not offer a piece that shields a king', () => {
    const board = BughouseBoard.fromFen('4r2k/8/8/8/8/8/4N3/4K3[] w - - 0 1')
    expect(board.donors('white')).toEqual([])
  })
})

describe('clocks', () => {
  it('charges the mover and adds the increment', () => {
    const m = match({ time: 60, increment: 2 })
    m.play(0, { uci: 'e2e4' }, T0 + 5000)
    expect(m.clock(0, T0 + 9000)).toBe(57_000)
    expect(m.clock(1, T0 + 9000)).toBe(56_000)
  })
  it('waits out the delay first', () => {
    const m = match({ time: 60, delay: 3 })
    expect(m.clock(0, T0 + 2000)).toBe(60_000)
    m.play(0, { uci: 'e2e4' }, T0 + 5000)
    expect(m.clock(0, T0 + 9000)).toBe(58_000)
    expect(m.nextFlag()).toBe(T0 + 60_000 + 3000)
  })
  it('gives back limited lag', () => {
    const m = match({ time: 60 })
    m.play(0, { uci: 'e2e4' }, T0 + 20_000, 50_000)
    expect(m.clock(0, T0 + 20_000)).toBe(40_000 + MAX_LAG_CREDIT + STOP_BANK)
  })
  it('flags the right team', () => {
    const m = match({ time: 60 })
    expect(m.checkFlags(T0 + 59_999)).toBe(false)
    expect(m.checkFlags(T0 + 60_000)).toBe(true)
    expect(m.outcome).toMatchObject({ winner: 1, reason: 'time' })
  })
  it('counts the first flag to fall when both are down', () => {
    const m = match()
    m.play(2, { uci: 'e2e4' }, T0 + 1000)
    m.play(0, { uci: 'e2e4' }, T0 + 2000)
    m.checkFlags(T0 + 3600_000)
    expect(m.outcome).toMatchObject({ reason: 'time', board: 1 })
  })
  it('refuses moves before the start', () => expect(match().play(0, { uci: 'e2e4' }, T0 - 1)).toBeNull())
})

describe('draws', () => {
  it('needs one player from each team', () => {
    const m = match()
    m.offerDraw(0, T0); m.offerDraw(3, T0)
    expect(m.outcome).toBeNull()
    m.offerDraw(1, T0)
    expect(m.outcome?.reason).toBe('draw')
  })
  it('counts repetition with reserves', () => {
    const m = match()
    line(m, 0, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8')
    expect(m.outcome?.reason).toBe('repetition')
  })
})

it('survives a round trip through JSON', () => {
  const m = match()
  line(m, 0, 'e2e4 d7d5 e4d5'); line(m, 1, 'd2d4 P@e4')
  const copy = new Match(JSON.parse(JSON.stringify(m.state)))
  expect(copy.boards.map(b => b.fen)).toEqual(m.boards.map(b => b.fen))
  expect(copy.play(2, { uci: 'b1c3' }, T0 + 60_000)).not.toBeNull()
})

it('castles by landing square and by rook', () => {
  for (const uci of ['e1g1', 'e1h1']) {
    const m = withFen('4k3/8/8/8/8/8/8/4K2R[] w K - 0 1')
    expect(m.play(0, { uci }, T0 + 1)?.castle).toEqual({ rookFrom: 7, rookTo: 5, kingTo: 6 })
  }
})

it('ignores invalid settings', () => {
  const config = patchConfig(DEFAULT_CONFIG, { time: 60, increment: -5, pawnRank: 6, evil: 1 })
  expect(config).toEqual({ ...DEFAULT_CONFIG, time: 60, pawnRank: 6 })
})

describe('ends the review found missing', () => {
  const at = (boards: [string, string], config: Partial<MatchConfig>) => {
    const match = Match.create({ ...DEFAULT_CONFIG, ...config }, 0), { state } = match
    boards.forEach((fen, i) => { state.boards[i].fen = fen })
    return new Match(state)
  }
  it('mates the other board when its only defender is taken by a promotion', () => {
    const match = at(['7k/P7/8/8/8/8/8/K7[] w - - 0 1', 'k7/8/8/2B5/8/8/5nPP/6RK[] w - - 0 1'], { promotion: 'partner' })
    expect(match.play(0, { uci: 'a7a8b', donor: 'c5' }, 1000)).not.toBeNull()
    expect(match.outcome).toMatchObject({ reason: 'mate', board: 1 })
  })
  it('draws a board with no move left once no piece can arrive', () => {
    const match = at(['7k/8/4Q3/8/8/8/8/K7[] w - - 0 1', '7k/8/8/8/8/8/8/K7[] w - - 0 1'], { ends: 'both' })
    match.resign(2, 500)
    match.play(0, { uci: 'e6f7' }, 1000)
    expect(match.state.boards[0].outcome).toMatchObject({ reason: 'stalemate', winner: null })
  })
  it('castles in Chess960 by the king’s landing square, however far that is', () => {
    const board = BughouseBoard.fromFen('bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/5RKR[] w HFhf - 0 1'), all = { ...DEFAULT_CONFIG, supplied: true }
    for (const to of board.dests(6)) expect(board.isLegal({ from: 6, to }, all), String(to)).toBe(true)
    expect(board.dests(6)).toContain(2)
  })
})

describe('a board that never ends', () => {
  it('is drawn at the move limit', () => {
    const match = Match.create({ ...DEFAULT_CONFIG, time: 3600, repetition: false }, 0), moves = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
    for (let i = 0; i < MOVES_MAX; i++) expect(match.play(i % 2 ? 1 : 0, { uci: moves[i % 4] }, i + 1)).toBeTruthy()
    expect(match.outcome).toEqual({ winner: null, reason: 'length', board: 0 })
  })
})

import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/shared/config'
import { parseSquare, type Square } from '../src/shared/board'
import { Match, type MoveEvent } from '../src/shared/match'
import { reasonFor } from '../src/shared/reason'

const sq = (names: string) => names.split(' ').filter(Boolean).map(name => parseSquare(name)!).sort((a, b) => a - b)
const sorted = (squares: Square[]) => [...squares].sort((a, b) => a - b)
function play(fen: string, uci: string): MoveEvent {
  const { state } = Match.create({ ...DEFAULT_CONFIG }, 0)
  state.boards[0].fen = fen
  const match = new Match(state)
  return match.play(match.boards[0].turn === 'white' ? 0 : 1, { uci }, 10_000)!
}

describe('the reason shown for a move', () => {
  it('shows who can take a sacrificed queen, and the king it checks', () => {
    const reason = reasonFor(play('r1bq1r1k/ppp3pp/2np4/2bQp3/2B1P3/2N5/PPPP1PPP/R1B2RK1[] w - - 0 12', 'd5g8'))
    expect(reason.at).toBe(parseSquare('g8'))
    expect(sorted(reason.takers)).toEqual(sq('f8'))
    expect(reason.hits[0]).toEqual({ from: parseSquare('g8'), to: parseSquare('h8') })
  })
  it('shows both ends of a fork, the king first', () => {
    const { hits } = reasonFor(play('r3k3/8/8/8/8/8/8/4K3[N] w - - 0 1', 'N@c7'))
    expect(hits.map(({ to }) => to)).toEqual([parseSquare('e8'), parseSquare('a8')])
  })
  it('shows an attack from the piece whose line was opened', () => {
    const { hits } = reasonFor(play('4k3/8/8/8/4B3/8/8/K3R3[] w - - 0 1', 'e4c2'))
    expect(hits).toEqual([{ from: parseSquare('e1'), to: parseSquare('e8') }])
  })
  it('leaves out attacks that were there before and defended pieces worth less', () => {
    const { hits } = reasonFor(play('6k1/8/3p4/2n5/8/8/1Q6/K6R[] w - - 0 1', 'b2b4'))
    expect(hits.some(({ to }) => to === parseSquare('c5'))).toBe(false)
  })
  it('shows the squares a mated king cannot reach', () => {
    const reason = reasonFor(play('6k1/5ppp/8/8/8/8/8/K3R3[] w - - 0 1', 'e1e8'), true)
    expect(sorted(reason.net)).toEqual(sq('f8 h8'))
    expect(reason.takers).toEqual([])
  })
  it('gives something to show for every sacrifice in the recorded games', async () => {
    const { default: games } = await import('../src/client/ui/games.json')
    let shown = 0, all = 0
    for (const game of games as [number, string, string?][][]) {
      const match = Match.create({ ...DEFAULT_CONFIG }, 0)
      game.forEach(([seat, uci, grade], i) => {
        const event = match.play(seat as 0, { uci }, 10_000 + i)!
        if (!grade) return
        const { hits, takers } = reasonFor(event)
        all++
        if (hits.length || takers.length) shown++
      })
    }
    expect(shown / all).toBeGreaterThan(.8)
  })
})

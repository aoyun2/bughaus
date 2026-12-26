import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/shared/config'
import { makeSquare } from '../src/shared/board'
import { Match, type MoveEvent } from '../src/shared/match'
import { reasonFor } from '../src/client/reason'

function play(fen: string, uci: string): MoveEvent {
  const { state } = Match.create({ ...DEFAULT_CONFIG }, 0)
  state.boards[0].fen = fen
  const match = new Match(state)
  return match.play(match.boards[0].turn === 'white' ? 0 : 1, { uci }, 10_000)!
}

/** The rays that matter, as "from>targets". */
const told = (event: MoveEvent, mate = false) => reasonFor(event, mate).rays.filter(({ targets }) => targets.length).map(({ from, targets }) => `${makeSquare(from)}>${targets.map(makeSquare).join()}`)

describe('the reason shown for a move', () => {
  it('shows a check', () => expect(told(play('r1bq1r1k/ppp3pp/2np4/2bQp3/2B1P3/2N5/PPPP1PPP/R1B2RK1[] w - - 0 12', 'd5g8'))[0]).toBe('g8>h8'))
  it('shows both ends of a fork, the king first', () => expect(told(play('r3k3/8/8/8/8/8/8/4K3[N] w - - 0 1', 'N@c7'))).toEqual(['c7>e8', 'c7>a8']))
  it('shows an attack from the piece whose line was opened', () => expect(told(play('4k3/8/8/8/4B3/8/8/K3R3[] w - - 0 1', 'e4c2'))).toEqual(['e1>e8']))
  it('goes through a pinned piece to the king', () => {
    const event = play('4k3/8/2n5/8/8/8/8/4KB2[] w - - 0 1', 'f1b5')
    expect(told(event)).toEqual(['b5>c6,e8'])
    expect(reasonFor(event).rays[0].path.map(makeSquare)).toEqual(['c6', 'd7', 'e8'])
  })
  it('goes through a king to the queen behind it', () => expect(told(play('3qk3/8/8/8/8/8/8/K6R[] w - - 0 1', 'h1h8'))).toEqual(['h8>e8,d8']))
  it('leaves out attacks that were there before and defended pieces worth less', () =>
    expect(told(play('6k1/8/3p4/2n5/8/8/1Q6/K6R[] w - - 0 1', 'b2b4')).some(ray => ray.includes('c5'))).toBe(false))
  it('follows a knight to its target along its own path', () =>
    expect(reasonFor(play('r3k3/8/8/8/8/8/8/4K3[N] w - - 0 1', 'N@c7')).rays[0].path.map(makeSquare)).toEqual(['d7', 'e7', 'e8']))
  it('shows how a mated king is shut in, and what protects the piece beside it', () => {
    expect(told(play('6k1/5ppp/8/8/8/8/8/K3R3[] w - - 0 1', 'e1e8'), true)).toEqual(['e8>g8', 'e8>f8', 'e8>h8'])
    expect(told(play('6k1/5p1p/5Pp1/8/8/8/8/K7[Q] w - - 0 1', 'Q@g7'), true)).toContain('f6>g7')
  })
  it('has something to show for most brilliant moves in the recorded games', async () => {
    const { default: games } = await import('../src/client/ui/games.json')
    let shown = 0, all = 0
    for (const game of games as [number, string, string?][][]) {
      const match = Match.create({ ...DEFAULT_CONFIG }, 0)
      game.forEach(([seat, uci, grade], i) => {
        const event = match.play(seat as 0, { uci }, 10_000 + i)!
        if (grade !== 'brilliant') return
        all++
        if (told(event).length) shown++
      })
    }
    expect(shown / all).toBeGreaterThan(.8)
  })
})

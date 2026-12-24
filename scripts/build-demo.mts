/** Plays one bughouse game between the engine and itself and saves the moves for the home page. Run with vite-node or esbuild. */
import { writeFileSync } from 'node:fs'
import create from '../public/engine/fairy.js'
import { DEFAULT_CONFIG } from '../src/shared/config'
import { Match } from '../src/shared/match'
import { boardOf, colorOf, SEATS } from '../src/shared/seats'

const engine = await create()
engine.ccall('engine_init', null, ['number'], [8])
let best: { seat: number; uci: string }[] = []
for (let game = 0; game < 24; game++) {
  const match = Match.create({ ...DEFAULT_CONFIG, time: 3600 }, 0), moves: typeof best = []
  let now = 0
  while (!match.outcome && moves.length < 110) {
    const ready = SEATS.filter(seat => match.boards[boardOf(seat)].turn === colorOf(seat) && match.boards[boardOf(seat)].hasLegalMove(match.rules(boardOf(seat))))
    if (!ready.length) break
    const seat = ready[Math.floor(Math.random() * ready.length)], lines = moves.length < 10 ? 5 : 1
    const text: string = engine.ccall('engine_search', 'string', ['string', 'number', 'number', 'number', 'number'], [match.boards[boardOf(seat)].fen, 0, 20000, lines, 0])
    const options = text.trim().split('\n').map(line => line.split(' ')[3]), uci = options[Math.floor(Math.random() * options.length)]
    if (!match.play(seat, { uci }, (now += 10))) break
    moves.push({ seat, uci })
  }
  if (match.outcome?.reason === 'mate' && moves.length > 44 && (!best.length || moves.length < best.length)) best = moves
}
writeFileSync(new URL('../src/client/ui/demo.json', import.meta.url), JSON.stringify(best.map(m => [m.seat, m.uci])) + '\n')
console.log(best.length, 'moves')

/**
 * Has the engine play bughouse games against itself and saves the best for the home page, which shows them when nobody
 * is playing in public. Run: npx esbuild scripts/record-games.mts --bundle --platform=node --format=esm --external:*fairy.js --outfile=scripts/record.tmp.mjs && node scripts/record.tmp.mjs
 */
import { writeFileSync } from 'node:fs'
import create from '../public/engine/fairy.js'
import { gradeMove, type Grade, type Line } from '../src/client/engine/grade'
import { DEFAULT_CONFIG } from '../src/shared/config'
import { Match } from '../src/shared/match'
import { boardOf, colorOf, seatsFor } from '../src/shared/seats'

const KEEP = 5, GAMES = Number(process.argv[2] ?? 14)
const engine = await create()
engine.ccall('engine_init', null, ['number'], [8])
const search = (fen: string, nodes: number, lines: number, fresh: boolean): Line[] =>
  (engine.ccall('engine_search', 'string', ['string', 'number', 'number', 'number', 'number'], [fen, 0, nodes, lines, Number(fresh)]) as string).trim().split('\n').map(line => {
    const [kind, value, , move] = line.split(' ')
    return { move, score: kind === 'mate' ? { mate: Number(value) } : { cp: Number(value) } }
  })

type Recorded = [seat: number, uci: string, grade?: Grade]
/** The home page shows the end of a game from its first brilliant move there, so the best games have several close to mate. */
const worth = (moves: Recorded[]) => { const marked = moves.slice(-45).flatMap((m, i) => (m[2] === 'brilliant' ? [i] : [])); return marked.length ? Math.min(3, marked.length) * 20 + marked[0] : -1 }

const games: Recorded[][] = []
for (let game = 0; game < GAMES; game++) {
  const match = Match.create({ ...DEFAULT_CONFIG, time: 3600 }, 0), moves: Recorded[] = [], last = [null, null] as (number | null)[]
  let now = 0
  while (!match.outcome && moves.length < 190) {
    const ready = seatsFor(2).filter(seat => match.boards[boardOf(seat)].turn === colorOf(seat) && match.boards[boardOf(seat)].hasLegalMove(match.rules(boardOf(seat))))
    if (!ready.length) break
    // Early moves vary, and later ones are now and then second best, so games differ and leave something to punish.
    const seat = ready[Math.floor(Math.random() * ready.length)], board = boardOf(seat), options = search(match.boards[board].fen, 12000, moves.length < 12 ? 5 : 2, false)
    const { move: uci } = moves.length < 12 ? options[Math.floor(Math.random() * options.length)] : options[Math.random() < .2 && options[1] ? 1 : 0]
    const event = match.play(seat, { uci }, (now += 10))
    if (!event) break
    const grade = gradeMove(event, search(event.fenBefore, 40000, 2, true), last[board])
    last[board] = event.move.to
    moves.push(grade ? [seat, uci, grade] : [seat, uci])
  }
  const great = moves.filter(m => m[2] === 'brilliant').length
  console.log(game, moves.length, match.outcome?.reason, 'brilliant', great)
  if (match.outcome?.reason === 'mate' && moves.length >= 40) games.push(moves)
  games.sort((a, b) => worth(b) - worth(a))
  if (games.length > KEEP) games.length = KEEP
  writeFileSync('src/client/ui/games.json', JSON.stringify(games) + '\n')
}

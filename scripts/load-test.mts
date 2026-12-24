/**
 * Fills a server with simulated games and measures how long moves take. Each table replays a recorded game.
 * Build: npx esbuild scripts/load-test.mts --bundle --platform=node --format=esm --packages=external --outfile=scripts/load-test.tmp.mjs
 * Run:   node scripts/load-test.tmp.mjs http://localhost:8787 [tables] [seconds] [people on the home page]
 */
import { WebSocket } from 'ws'
import games from '../src/client/ui/games.json'
import { hallOf, type ServerMessage } from '../src/shared/protocol'

const [site = 'http://localhost:8787', tables = '50', seconds = '60', visitors = '0'] = process.argv.slice(2)
/** Moves per second at one table, on both boards together. */
const PACE = 1
const trips: number[] = [], counts = { started: 0, finished: 0, moves: 0, refused: 0, closed: 0, received: 0, failed: 0 }, halls = new Map<number, number>()
const wait = (time: number) => new Promise(done => setTimeout(done, time))
const open = (path: string) => new WebSocket(`${site.replace('http', 'ws')}/api/${path}`, { headers: from() })
let ending = false
/** On a local server, each request seems to come from another network. Cloudflare replaces this header, so a live site limits the test. */
let asked = 0
const from = () => ({ 'cf-connecting-ip': `10.${asked >> 16 & 255}.${asked >> 8 & 255}.${asked++ & 255}` })

interface Player { socket: WebSocket; seat: number }

async function table(number: number) {
  const codes = new Set<string>(), players: Player[] = [], moves = games[number % games.length] as [number, string][]
  let at = 0, sent = 0, begun = false, timer: ReturnType<typeof setTimeout>
  const next = () => {
    const player = players.find(p => p.seat === moves[at]?.[0])
    if (!player || ending) return
    const board = moves[at][0] >> 1, ply = moves.slice(0, at).filter(([seat]) => seat >> 1 === board).length
    sent = performance.now()
    player.socket.send(JSON.stringify({ t: 'move', seat: player.seat, ply, lag: 0, move: { uci: moves[at][1] } }))
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(next, (.5 + Math.random()) * 1000 / PACE) }
  const { code } = await (await fetch(`${site}/api/rooms`, { method: 'POST', headers: from(), body: JSON.stringify({ listed: number % 2 === 0, config: { time: 1800 } }) })).json() as { code?: string }
  if (!code) { counts.failed++; return }
  codes.add(code)
  halls.set(hallOf(code), (halls.get(hallOf(code)) ?? 0) + 1)
  for (let i = 0; i < 4; i++) {
    const player: Player = { socket: open(`rooms/${code}`), seat: -1 }
    players.push(player)
    player.socket.on('open', () => player.socket.send(JSON.stringify({ t: 'hello', key: `load-test-${crypto.randomUUID()}`, name: `P${i}`, face: i })))
    player.socket.on('close', () => { if (!ending) counts.closed++ })
    player.socket.on('error', () => {})
    player.socket.on('message', data => {
      counts.received++
      const message = JSON.parse(String(data)) as ServerMessage
      if (message.t === 'hey') return player.socket.send('{"t":"here"}')
      if (message.t === 'move' && i === 0) { trips.push(performance.now() - sent); counts.moves++; at++; later() }
      if (message.t !== 'room') return
      if (message.refused !== undefined) counts.refused++
      const { room, you } = message
      player.seat = room.people.find(p => p.id === you)?.seat ?? -1
      if (i !== 0) return
      if (room.phase === 'lobby' && room.people.filter(p => p.seat !== null).length === 4) player.socket.send('{"t":"start"}')
      if (room.phase === 'playing' && !begun) { begun = true; counts.started++; at = 0; timer = setTimeout(next, 4000) }
      if (room.phase === 'over' && begun) { begun = false; counts.finished++; clearTimeout(timer); setTimeout(() => { if (!ending) player.socket.send('{"t":"start"}') }, 3000) }
    })
    await new Promise(done => { player.socket.once('open', done); player.socket.once('close', done) })
  }
}

let shown = 0
for (let i = 0; i < Number(visitors); i++) open('lobby').on('message', () => { shown++ }).on('error', () => {})
for (let i = 0; i < Number(tables); i++) { void table(i).catch(() => { counts.failed++ }); await wait(25) }
const share = (part: number) => { const sorted = trips.toSorted((a, b) => a - b); return `${sorted[Math.floor(sorted.length * part)]?.toFixed(0)} ms` }
for (let i = 0; i < Number(seconds); i += 15) {
  trips.length = 0
  await wait(15_000)
  console.log(`moves ${trips.length}  half within ${share(.5)}  99% within ${share(.99)}  slowest ${share(.99999)} `, JSON.stringify(counts), 'sent to home pages', shown)
}
console.log('tables per hall', Object.fromEntries(halls))
ending = true
process.exit()

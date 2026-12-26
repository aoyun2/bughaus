import { effect } from '@preact/signals'
import { CALLS, EMOTES, type Call, type Emote } from '../shared/protocol'
import { nextPlayers } from '../shared/line'
import { boardOf } from '../shared/seats'
import { Link } from './net/link'
import { choose } from './play'
import { Session } from './session'

/*
 * Players for trying things out alone. The address bugha.us/?test turns them on for this tab, and ?test=6 brings that many. They take the free
 * places in private rooms this person hosts, and go when the room is opened to others. Everything they do goes through the server like anyone else's.
 */

const pick = <T>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)]

/** Kept while the tab is open, so that after a reload the same players come back to their places. */
const seed = (() => {
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(15)), b => b.toString(16).padStart(2, '0')).join('')
  try { const kept = sessionStorage.getItem('testers') ?? fresh; sessionStorage.setItem('testers', kept); return kept } catch { return fresh }
})()

/** One player who comes in with whichever character the room gives them, plays and now and then sends an emote. `removed` is called when the host removes them, or already has. Returns a function that makes them leave. */
function tester(code: string, number: number, removed: () => void) {
  const session = new Session(), key = seed + number.toString(16).padStart(2, '0')
  session.connect(new Link(code, () => ({ t: 'hello', key, name: `Tester ${number}`, face: -1 }), {
    message: message => {
      // Nobody looks at what they see, so their moves are not rated.
      if (message.t === 'room') { message.room.config.grading = false; if (message.room.match) message.room.match.config.grading = false }
      session.receive(message)
    },
    status: status => { session.status.value = status },
  }))
  session.on('error', error => { if (error === 'kicked') removed() })
  let set = 0, due = 0, quiet = Date.now() + 6000 + Math.random() * 20_000, agree = 0
  session.on('over', () => { setTimeout(() => { if (Math.random() < .5) session.send({ t: 'emote', scope: 'all', emote: 'gg' }) }, 1500 + Math.random() * 2500) })
  const timer = setInterval(() => {
    const seat = session.seat.value, { match } = session, now = session.now()
    if (Date.now() > quiet) {
      quiet = Date.now() + 15_000 + Math.random() * 45_000
      if (seat !== null && match && !match.outcome && Math.random() < .5) session.send({ t: 'call', call: pick(CALLS) as Call })
      else session.send({ t: 'emote', scope: 'all', emote: pick(EMOTES) as Emote })
    }
    const room = session.room.value, next = room && room.phase !== 'playing' && !room.ready.includes(session.me.value) && nextPlayers(room).some(p => p?.id === session.me.value)
    if (!next) set = 0
    else { set ||= Date.now() + 900 + Math.random() * 2200; if (Date.now() > set) session.send({ t: 'ready', ready: true }) }
    if (seat === null || !match || match.outcome) return
    const { draws } = match.state
    if (draws.length && !draws.includes(seat)) { agree ||= Date.now() + 1500 + Math.random() * 2000; if (Date.now() > agree) { agree = 0; session.send({ t: 'draw' }) } } else agree = 0
    if (!match.canMove(seat, now)) { due = 0; return }
    // They think for a few seconds, less in the opening and when their time is short.
    const early = match.state.boards[boardOf(seat)].moves.length < 10, left = match.clock(seat, now)
    due ||= now + Math.min(left / 12, (early ? 900 : 1400) + Math.random() ** 2 * (early ? 2600 : 7000))
    if (now < due) return
    due = 0
    const uci = choose(session, seat)
    if (uci) session.play({ uci })
  }, 200)
  return () => { clearInterval(timer); session.close() }
}

/** Keeps the room as full as `many` says, or fills its free places. Returns a function that makes everybody leave. */
export function bringTesters(session: Session, code: string, many: number | null) {
  const here: { leave: () => void }[] = []
  let timer = 0, last = 0
  const wanted = () => {
    const room = session.room.value
    if (!room || !session.isHost.value || room.listed || room.auto) return room ? 0 : here.length
    return many ?? Math.max(0, room.config.boards * 2 - room.people.filter(p => !/^Tester \d+/.test(p.name)).length)
  }
  const bring = () => {
    // Someone who was removed cannot come back, so somebody else takes the place after a moment.
    const number = ++last, one = { leave: tester(code, number, () => { one.leave(); here.splice(here.indexOf(one), 1); clearTimeout(timer); timer = window.setTimeout(step, 2000) }) }
    here.push(one)
  }
  // They come one after another, as people do.
  const step = () => {
    timer = 0
    const goal = wanted()
    if (here.length > goal) { here.pop()!.leave(); last-- }
    else if (here.length < goal) bring()
    if (here.length !== goal) timer = window.setTimeout(step, 500)
  }
  const stop = effect(() => { if (wanted() !== here.length) timer ||= window.setTimeout(step, 700) })
  return () => { stop(); clearTimeout(timer); for (const { leave } of here.splice(0)) leave() }
}

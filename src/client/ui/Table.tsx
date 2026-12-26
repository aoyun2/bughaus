import { Fragment, type RefObject } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { clockLabel, speedName, VARIANT_NAMES, type MatchConfig } from '../../shared/config'
import { nextPlayers } from '../../shared/line'
import { randomFace, type Person, type RoomState } from '../../shared/protocol'
import { colorOf, seatsFor, seatsOf, teamOf, type Seat, type Team as TeamNumber } from '../../shared/seats'
import { go, roomLink, way } from '../route'
import type { Session } from '../session'
import { readStored, writeStored } from '../settings'
import { tell } from './App'
import { Part, Poke, Portrait } from './Critter'
import { EMOTE_FOR, type Sent } from './Emote'
import { Icon, Name, PieceIcon, Sheet, Tick } from './parts'
import { ruleSummary } from './Rules'
import { SettingsButton } from './Settings'
import { Talk } from './Talk'

async function copyLink(code: string) {
  try { await navigator.clipboard.writeText(roomLink(code)); tell('Link copied') } catch { tell(roomLink(code)) }
}

async function shareLink(code: string) {
  try { await navigator.share({ title: 'Bughaus', url: roomLink(code) }) } catch (error) { if ((error as Error).name !== 'AbortError') void copyLink(code) }
}

export const Invite = ({ code, as = 'button second' }: { code: string; as?: string }) => <button type="button" class={as} onClick={() => ('share' in navigator && matchMedia('(pointer:coarse)').matches ? shareLink(code) : copyLink(code))}><Icon name="copy" />Invite</button>

/** A room made by quick join, before its first game. Nobody there is in charge yet, and the game starts by itself. */
const isPairing = ({ auto, games }: RoomState) => auto && !games

/** The emote each person sent last, for as long as it is shown. What they write is in the chat, which is always in view here. */
function useEmotes(session: Session) {
  const [sent, send] = useState<Record<string, Sent | undefined>>({})
  useEffect(() => {
    const timers = new Set<number>()
    const stop = session.on('chat', ({ id, from, face, emote, other }) => {
      if (!emote) return
      send(now => ({ ...now, [from]: { key: id, emote, face, other } }))
      const timer = window.setTimeout(() => { timers.delete(timer); send(now => (now[from]?.key === id ? { ...now, [from]: undefined } : now)) }, EMOTE_FOR)
      timers.add(timer)
    })
    return () => { stop(); for (const timer of timers) clearTimeout(timer) }
  }, [session])
  return sent
}

/** A free place: the outlines of random pieces take turns there until somebody comes. */
function Someone() {
  const [face, next] = useState(randomFace)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Each place changes at its own pace, so that they never do it together.
    const timer = setInterval(() => { if (!document.hidden) next(randomFace()) }, 420 + Math.random() * 160)
    return () => clearInterval(timer)
  }, [])
  return <Portrait face={face} shadow />
}

/** What it takes to put a person on a seat, or undefined where that is not allowed. Whoever has the seat takes theirs. */
type Move = (person: Person, seat: Seat) => (() => void) | undefined

/** The colour that goes with a seat. */
const Colour = ({ seat }: { seat: Seat }) => <span class="colour" role="img" aria-label={colorOf(seat) === 'white' ? 'White' : 'Black'}><PieceIcon color={colorOf(seat)} role="king" /></span>

/** One team, standing side by side. Players are dragged from place to place. */
function Team({ session, team, sent, move, onPerson, onSelf }: { session: Session; team: TeamNumber; sent: Record<string, Sent | undefined>; move: Move; /** Opens what the host can do with a player. */ onPerson?: (person: Person, by: Element) => void; onSelf: () => void }) {
  const room = session.room.value!, me = session.me.value, seat = session.seat.value, own = seat !== null && teamOf(seat) === team, self = session.person(me)
  return <section class="team" aria-label={seat === null ? `Team ${team + 1}` : own ? 'Your team' : 'Other team'}>
    <ul>{seatsOf(team, room.config.boards).map(at => {
      const person = session.at(at)
      if (!person) {
        // Someone who is only watching takes a place by pressing it.
        const take = seat === null && self ? move(self, at) : undefined
        return <li key={`free${at}`} data-seat={at}><button type="button" class="free" data-link={seat === null} disabled={!take} onClick={take}><Someone /><span class="about"><b>{seat === null ? 'Play' : 'Empty'}</b><Colour seat={at} /></span></button></li>
      }
      const mine = person.id === me, open = mine ? onSelf : onPerson && ((by: Element) => onPerson(person, by)), moves = seatsFor(room.config.boards).some(to => move(person, to))
      return <li key={person.id} data-here data-person={person.id} data-spot={at} data-seat={at} data-moves={moves}>
        <span class="perch"><Poke face={person.face} name={mine ? 'Change your piece' : open ? `Options for ${person.name}` : person.name} onOpen={open} away={!person.online} sent={sent[person.id] ?? null} />{room.ready.includes(person.id) ? <Tick /> : person.id === room.host && !isPairing(room) && <Icon name="crown" />}</span>
        <span class="about"><span class="name"><Name>{person.name}</Name></span><Colour seat={at} /></span>
      </li>
    })}</ul>
  </section>
}

/** Whoever is not on a team: a small crowd under the page, like the one on the home page. Those who wait for a place stand in front, in order. */
function Watchers({ session, sent, onPerson }: { session: Session; sent: Record<string, Sent | undefined>; onPerson?: (person: Person, by: Element) => void }) {
  const room = session.room.value!, seat = session.seat.value, me = session.me.value, waiting = room.line.includes(me), full = seatsFor(room.config.boards).every(s => session.at(s)), [named, call] = useState<string | null>(null)
  const people = [...room.line.flatMap(id => session.person(id) ?? []), ...room.people.filter(p => p.seat === null && !room.line.includes(p.id) && p.online)], line = (join: boolean) => session.send({ t: 'line', join })
  useEffect(() => {
    if (!named) return
    const timer = setTimeout(() => call(null), 1800)
    return () => clearTimeout(timer)
  }, [named])
  return <section class="watchers-row" aria-label="Watching">
    <ul>{people.map(person => {
      const open = person.id === me ? undefined : onPerson && ((by: Element) => onPerson(person, by))
      return <li key={person.id} data-person={person.id} data-spot="watching"><Poke face={person.face} name={open ? `Options for ${person.name}` : person.name} onOpen={open ?? (() => call(person.id))} away={!person.online} sent={sent[person.id] ?? null} />
        {named === person.id && <span class="bubble name-tag">{person.name}</span>}</li>
    })}</ul>
    <div>{people.length > 0 && <p>{[room.line.length > 0 && `${room.line.length} next in line`, people.length > room.line.length && `${people.length - room.line.length} watching`].filter(Boolean).join(', ')}</p>}
      {seat !== null ? <button type="button" class="link" onClick={() => session.send({ t: 'seat', seat: null })}>Just watch</button>
        : waiting ? <button type="button" class="link" onClick={() => line(false)}>Just watch</button>
        : <button type="button" class="link" onClick={() => line(true)}>{full ? 'Play next' : 'Play'}</button>}</div>
  </section>
}

/** Ends what a drag did to the seats. */
const settle = (page: HTMLElement) => { for (const seat of page.querySelectorAll<HTMLElement>('[data-trade]')) { delete seat.dataset.trade; seat.style.removeProperty('--x'); seat.style.removeProperty('--y') } }

type Spots = Map<string, { spot: string; x: number; y: number; size: number; /** It was let go there by whoever dragged it. */ dropped?: true }>
/** How far above a finger a dragged piece is held, in px, so that it can be seen. */
const raised = (poke: HTMLElement, touch: boolean) => touch ? poke.offsetHeight * .72 : 0
/** Kept once this person has dragged a player, who then no longer needs to be told. */
const DRAGGED = 'bughaus.dragged'
/** How long a dragged piece takes to land, in ms. Whoever has to make room moves after that. */
const LANDS = 110
/** Has everyone who changes places hop from the old one to the new one, whichever team or crowd they are in. Returns where everybody was last. */
function useHops(page: RefObject<HTMLElement | null>) {
  const before = useRef<Spots>(new Map())
  useLayoutEffect(() => {
    const now: Spots = new Map(), after = [...before.current.values()].some(({ dropped }) => dropped) ? LANDS : 0
    for (const item of page.current!.querySelectorAll<HTMLElement>('[data-person]')) {
      const poke = item.querySelector<HTMLElement>('.poke')!, size = poke.offsetWidth, { person, spot } = item.dataset as { person: string; spot: string }
      // Where the feet are on the page, without what an animation adds.
      let x = size / 2, y = poke.offsetHeight
      for (let at: HTMLElement | null = poke; at && at !== page.current; at = at.offsetParent as HTMLElement | null) { x += at.offsetLeft; y += at.offsetTop }
      now.set(person, { spot, x, y, size })
      const old = before.current.get(person)
      if (!old || old.spot === spot) continue
      if (after) settle(page.current!)
      poke.style.translate = poke.style.scale = poke.style.rotate = ''
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.hypot(old.x - x, old.y - y) < 3) { item.dataset.moved = ''; continue }
      const [dx, dy, scale] = [old.x - x, old.y - y, old.size / size], step = (rest: number, up: number, wide = 1, high = 1) => `translate(${dx * rest}px,${dy * rest - up}px) scale(${(1 + (scale - 1) * rest) * wide},${(1 + (scale - 1) * rest) * high})`
      item.dataset.moving = item.dataset.moved = ''
      if (old.dropped) { poke.animate([{ transform: step(1, 0) }, { transform: step(0, 0), offset: .6 }, { transform: step(0, 0, 1.14, .84), offset: .8 }, { transform: 'none' }], { duration: LANDS * 1.6, easing: 'ease-out' }).finished.finally(() => { delete item.dataset.moving }).catch(() => {}); continue }
      poke.animate([{ transform: step(1, 0, 1.12, .84), easing: 'ease-out' }, { transform: step(.5, old.dropped || after ? 18 : 40, .95, 1.07), easing: 'ease-in' }, { transform: step(0, 0), offset: .76 }, { transform: step(0, 0, 1.16, .82), offset: .86 }, { transform: 'none' }], { duration: after ? 300 : 420, delay: after / 2, fill: 'backwards' }).finished.finally(() => { delete item.dataset.moving }).catch(() => {})
    }
    before.current = now
  })
  return before
}

/** How far a pointer moves before it drags, in px. */
const DRAGS = 8
/** Lets pieces be dragged from seat to seat. A piece let go over a seat it may have takes it, and otherwise it slides back. */
function useDrag(session: Session, page: RefObject<HTMLElement | null>, spots: RefObject<Spots>, move: Move) {
  const latest = useRef(move)
  latest.current = move
  useEffect(() => {
    const node = page.current!
    let held: { person: Person; item: HTMLElement; poke: HTMLElement; id: number; x: number; y: number; dragging: boolean; over: HTMLElement | null; /** Where it is, on its way to the pointer. */ at: { x: number; y: number; scale: number; tilt: number }; to: { x: number; y: number }; touch: boolean; /** The middle of the piece at rest, and how far that is below the top of its place. */ foot: { x: number; y: number }; high: number } | null = null, frame = 0, last = 0
    /** Moves the way a chess piece does on the board: close behind the pointer, a little larger, and leaning with its speed. */
    const follow = (now: number) => {
      if (!held?.dragging) return
      const { at, to, poke, touch } = held, dt = Math.min((now - last) / 1000, .05) || .016, close = (rate: number) => 1 - Math.exp(-rate * dt), before = at.x
      last = now
      at.x += (to.x - at.x) * close(52)
      at.y += (to.y - raised(poke, touch) - at.y) * close(52)
      at.scale += ((touch ? Math.max(1.14, Math.min(1.6, 90 / poke.offsetWidth)) : 1.14) - at.scale) * close(22)
      at.tilt += (Math.max(-13, Math.min(13, (at.x - before) / dt * .012)) - at.tilt) * close(11)
      poke.style.translate = `${at.x}px ${at.y}px`
      poke.style.scale = `${at.scale}`
      poke.style.rotate = `${at.tilt}deg`
      frame = requestAnimationFrame(follow)
    }
    /** Whoever has the seat that a piece is held over moves to the one it came from, with their name, and goes back when it is held somewhere else. */
    const trade = (seat: HTMLElement | null, item: HTMLElement, on: boolean) => {
      if (!seat) return
      const from = item.getBoundingClientRect(), to = seat.getBoundingClientRect()
      for (const [moved, way] of [[seat, 1], [item, -1]] as const) {
        moved.dataset.trade = ''
        moved.style.setProperty('--x', `${on ? (from.left - to.left) * way : 0}px`)
        moved.style.setProperty('--y', `${on ? (from.top - to.top) * way : 0}px`)
      }
    }
    const targets = () => [...node.querySelectorAll<HTMLElement>('[data-seat]')].filter(seat => held && seat !== held.item && latest.current(held.person, Number(seat.dataset.seat) as Seat))
    const down = (event: PointerEvent) => {
      const item = (event.target as Element).closest<HTMLElement>('[data-person]'), poke = item?.querySelector<HTMLElement>('.poke'), person = item && session.person(item.dataset.person!)
      if (held || event.button || !poke || !item || !person) return
      const at = item.getBoundingClientRect(), high = poke.offsetHeight / 2
      held = { person, item, poke, foot: { x: at.left + at.width / 2, y: at.top + high }, high, id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, over: null, at: { x: 0, y: 0, scale: 1, tilt: 0 }, to: { x: 0, y: 0 }, touch: event.pointerType !== 'mouse' }
      if (!targets().length) held = null
    }
    const go = (event: PointerEvent) => {
      if (event.pointerId !== held?.id) return
      const dx = event.clientX - held.x, dy = event.clientY - held.y
      if (!held.dragging) {
        if (Math.hypot(dx, dy) < DRAGS) return
        held.dragging = true
        held.item.dataset.dragging = ''
        // The squash of a tap ends here.
        for (const animation of held.poke.getAnimations()) animation.cancel()
        node.setPointerCapture(event.pointerId)
        last = performance.now()
        frame = requestAnimationFrame(follow)
      }
      held.to = { x: dx, y: dy }
      // It goes to the seat that it looks closest to, which under a finger is above the finger.
      const own = held.item.getBoundingClientRect(), x = held.foot.x + dx, y = held.foot.y + dy - raised(held.poke, held.touch), far = ({ left, width, top }: DOMRect) => Math.hypot(left + width / 2 - x, top + held!.high - y)
      const near = targets().map(seat => ({ seat, away: far(seat.getBoundingClientRect()) - (seat === held!.over ? 14 : 0) })).sort((a, b) => a.away - b.away)[0], over = near && near.away < far(own) && near.away < own.width ? near.seat : null
      if (over === held.over) return
      trade(held.over, held.item, false)
      trade(over, held.item, true)
      held.over = over
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== held?.id) return
      const { person, item, poke, dragging, over, at } = held
      held = null
      cancelAnimationFrame(frame)
      if (!dragging) return
      // The press that ends a drag is not a tap.
      const swallow = (click: Event) => { click.stopPropagation(); click.preventDefault() }
      node.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => node.removeEventListener('click', swallow, { capture: true }), 0)
      delete item.dataset.dragging
      const back = () => { trade(over, item, false); setTimeout(() => { if (!held) settle(node) }, 200); if (!poke.style.translate) return; poke.animate({ translate: [poke.style.translate, '0px 0px'], scale: [poke.style.scale, '1'], rotate: [poke.style.rotate, '0deg'] }, { duration: 180, easing: 'ease-out' }); poke.style.translate = poke.style.scale = poke.style.rotate = '' }
      const act = event.type === 'pointerup' && over ? latest.current(person, Number(over.dataset.seat) as Seat) : undefined
      if (!act) return back()
      // From here it hops to its seat, once the server has said so.
      const spot = spots.current.get(person.id)
      if (spot) { spot.x += at.x; spot.y += at.y; spot.dropped = true }
      // Whoever made room is where they will be, or on the way there.
      const other = spots.current.get(over!.dataset.person ?? ''), [ox = 0, oy = 0] = over!.dataset.person ? getComputedStyle(over!.querySelector('.perch')!).translate.split(' ').map(n => parseFloat(n) || 0) : []
      if (other) { other.x += ox; other.y += oy }
      act()
      writeStored(DRAGGED, true)
      setTimeout(back, 900)
    }
    node.addEventListener('pointerdown', down); node.addEventListener('pointermove', go); node.addEventListener('pointerup', up); node.addEventListener('pointercancel', up)
    return () => { cancelAnimationFrame(frame); node.removeEventListener('pointerdown', down); node.removeEventListener('pointermove', go); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', up) }
  }, [session])
}

/** The seconds until something happens. */
function TimeLeft({ session, until }: { session: Session; until: number }) {
  const rest = () => Math.max(0, Math.ceil((until - session.now()) / 1000)), [seconds, set] = useState(rest)
  useEffect(() => { set(rest()); const timer = setInterval(() => set(rest()), 250); return () => clearInterval(timer) }, [until])
  return <small>{seconds} sec left</small>
}

/** Says that the player is ready for the next game, which starts with the last of them, and then how many are not. */
export function Ready({ session, label }: { session: Session; label: string }) {
  const room = session.room.value!, me = session.me.value, next = nextPlayers(room).filter(p => p !== null), late = next.filter(p => !room.ready.includes(p.id)), waiting = late.length === 1 ? `${late[0].name} isn’t ready` : `${late.length} players aren’t ready`
  if (!next.some(p => p.id === me)) return <p class="waiting">{waiting}</p>
  if (!room.ready.includes(me)) return <button type="button" class="button main" onClick={() => session.send({ t: 'ready', ready: true })}>{label}{room.readyBy !== undefined && <TimeLeft session={session} until={room.readyBy} />}</button>
  return <button type="button" class="button looking" onClick={() => session.send({ t: 'ready', ready: false })}><span>{waiting}</span><em>Cancel</em></button>
}

/** The picture of how fast a clock is. The slowest has none. */
const Speed = ({ config }: { config: MatchConfig }) => { const speed = speedName(config).toLowerCase(); return speed === 'classical' ? null : <svg viewBox="0 0 40 40" aria-hidden="true"><Part name={`mode-${speed}`} /></svg> }

/** The clock and the rules of the next game, and the way to all of them. Only the host can change them. */
export function SetupRules({ room: { config }, host, onOpen }: { room: RoomState; host: boolean; onOpen: () => void }) {
  const summary = ruleSummary(config)
  return <button type="button" class="setup-rules" onClick={onOpen}>
    <span><Speed config={config} /><b>{clockLabel(config)}</b></span>
    <span><svg viewBox="0 0 40 40" aria-hidden="true"><Part name={`variant-${config.variant}`} /></svg><b>{VARIANT_NAMES[config.variant]}</b></span>
    {summary && <small>{summary}</small>}<em>{host ? 'Edit' : 'Rules'}</em></button>
}

/** Before a game: who is on which team, who watches, the rules, and the button that starts it. */
export function Lobby({ session, side, onRules, onThrees, onPerson, onSelf, onCrowd }: { session: Session; /** Whether there is room for the chat beside the page. */ side: boolean; onRules: () => void; onThrees: () => void; onPerson?: (person: Person, by: Element) => void; onSelf: () => void; onCrowd: () => void }) {
  const room = session.room.value!, { config, code, listed } = room, host = session.isHost.value, pairing = isPairing(room), missing = seatsFor(config.boards).filter(s => !session.at(s)?.online).length, /** The host of a private room still needs players. */ inviting = host && !pairing && missing > 0, sent = useEmotes(session)
  const more = `${missing} ${missing === 1 ? 'player' : 'players'}`
  const page = useRef<HTMLDivElement>(null)
  /** The host can put anyone anywhere. Everyone else can take a free seat, or change places with a partner. */
  const move: Move = (person, seat) => {
    if (person.seat === seat) return undefined
    if (host && !pairing) return () => session.place(person, seat, { t: 'place', id: person.id, seat })
    const partner = person.seat !== null && teamOf(person.seat) === teamOf(seat)
    return person.id === session.me.value && (partner || !session.at(seat)) ? () => session.place(person, seat, { t: 'seat', seat }) : undefined
  }
  useDrag(session, page, useHops(page), move)
  // When every seat is taken, the chat says how to change places.
  const seated = session.seat.value !== null, full = !missing && !pairing
  useEffect(() => {
    if (full && (host || seated) && !readStored(DRAGGED)) session.hint(host ? 'Drag players to swap seats' : config.boards === 3 ? 'Drag onto a teammate to swap places' : 'Drag onto your partner to swap colours')
  }, [full, host, seated])
  return <section class="lobby" data-way={way.last} data-boards={config.boards} aria-label="Lobby">
    <div class="lobby-main" ref={page}>
      <nav><button type="button" class="round named" onClick={() => go({ page: 'home' })}><Icon name="leave" />Leave</button>{(!inviting || listed) && <Invite code={code} as="round named" />}<SettingsButton /></nav>
      <header>{pairing ? <div><small><Speed config={config} />{clockLabel(config)} {speedName(config)}</small><h1>Finding {more}</h1></div>
        : <div><strong aria-label={`Room code ${[...code].join(' ')}`}>{code}</strong></div>}{inviting && !listed &&
        // The room goes on the public list, where anyone online can take a seat.
        <button type="button" class="link" onClick={() => session.send({ t: 'listed', listed: true })}>Let anyone online join</button>}</header>
      <div class="teams">{([0, 1] as TeamNumber[]).map(team => <Fragment key={team}>
        {team > 0 && <div class="versus"><span aria-hidden="true">vs</span>{host && !pairing && <button type="button" class="icon-button round" aria-label="Shuffle teams" title="Shuffle teams" onClick={() => session.send({ t: 'shuffle' })}><Icon name="shuffle" /></button>}</div>}
        <Team session={session} team={team} sent={sent} move={move} onPerson={onPerson} onSelf={onSelf} /></Fragment>)}</div>
      {!side && <div class="box table-talk"><Talk session={session} onCrowd={onCrowd} /></div>}
      {!pairing && <SetupRules room={room} host={host} onOpen={onRules} />}
      {pairing && config.boards === 3 && <button type="button" class="how" onClick={onThrees}>How 3v3 works</button>}
      {pairing ? null : !missing ? <Ready session={session} label="Ready" /> : !host ? <p class="waiting">Waiting for {more}</p>
        : listed ? <button type="button" class="button looking" onClick={() => session.send({ t: 'listed', listed: false })}>Finding {more}<em>Stop</em></button>
        : <Invite code={code} as="button main" />}
      {!pairing && <Watchers session={session} sent={sent} onPerson={onPerson} />}
    </div>
    {side && <div class="docked box"><Talk session={session} onCrowd={onCrowd} /></div>}
  </section>
}

/** Whether a media query holds. */
export function useMedia(query: string) {
  const [match, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const list = matchMedia(query), update = () => set(list.matches)
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return match
}

/** What the host can do with someone, in a small menu by their piece. */
export function PersonMenu({ session, person, by, onClose }: { session: Session; person: Person; /** What was pressed to open it. */ by: Element; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null), act = (run: () => void) => () => { run(); onClose() }
  useLayoutEffect(() => {
    const node = menu.current!, at = by.getBoundingClientRect(), { offsetWidth: width, offsetHeight: height } = node, above = at.top - height - 4 >= 8
    node.style.left = `${Math.max(12, Math.min(innerWidth - width - 12, at.left + at.width / 2 - width / 2))}px`
    node.style.top = `${above ? at.top - height - 4 : at.bottom + 4}px`
    node.focus()
    const away = (event: Event) => {
      if (node.contains(event.target as Node)) return
      // Pressing the same player again only closes it.
      if (by.contains(event.target as Node)) event.stopPropagation()
      onClose()
    }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    addEventListener('click', away, true); addEventListener('keydown', key, true); addEventListener('resize', onClose)
    return () => { removeEventListener('click', away, true); removeEventListener('keydown', key, true); removeEventListener('resize', onClose) }
  }, [by])
  return <div class="menu" role="group" aria-label={`Options for ${person.name}`} tabIndex={-1} ref={menu} data-solid>
    {person.online && <button type="button" onClick={act(() => session.send({ t: 'host', id: person.id }))}><Icon name="crown" />Make host</button>}
    <button type="button" onClick={act(() => session.send({ t: 'kick', id: person.id }))}><Icon name="close" />Remove</button>
  </div>
}

/** Everyone without a seat: first the queue, in order, and then those who only watch. */
export function CrowdSheet({ session, onClose }: { session: Session; onClose: () => void }) {
  const [menu, open] = useState<{ id: string; by: Element } | null>(null)
  const room = session.room.value!, me = session.me.value, queue = room.line.flatMap(id => session.person(id) ?? []), rest = room.people.filter(p => p.seat === null && p.online && !room.line.includes(p.id))
  const list = (people: Person[], numbered: boolean) => <ol class="crowd">{people.map((person, i) => <li key={person.id}>
    {numbered && <i>{i + 1}</i>}<Portrait face={person.face} /><span><Name>{person.name}</Name></span>{person.id === me && <small>You</small>}{person.id === room.host && <Icon name="crown" />}
    {session.isHost.value && person.id !== me && <button type="button" class="icon-button" aria-label={`Options for ${person.name}`} onClick={event => open({ id: person.id, by: event.currentTarget })}><Icon name="more" /></button>}
  </li>)}</ol>
  const picked = menu && session.person(menu.id)
  return <>{picked && <PersonMenu session={session} person={picked} by={menu.by} onClose={() => open(null)} />}<Sheet title="Spectators" onClose={onClose}>
    <div class="sheet-body">
      {queue.length > 0 && <><h3>Next in line</h3>{list(queue, true)}</>}
      {rest.length > 0 && <><h3>Watching</h3>{list(rest, false)}</>}
      {session.seat.value === null && (room.line.includes(me) ? <button type="button" class="button" onClick={() => session.send({ t: 'line', join: false })}>Just watch</button>
        : <button type="button" class="button main" onClick={() => session.send({ t: 'line', join: true })}>Play next</button>)}
    </div>
  </Sheet></>
}

import { Fragment, type RefObject } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { clockLabel, speedName, VARIANT_NAMES, type MatchConfig } from '../../shared/config'
import { nextPlayers } from '../../shared/line'
import { randomFace, type Person, type RoomState } from '../../shared/protocol'
import { colorOf, seatsFor, seatsOf, teamOf, type Seat, type Team as TeamNumber } from '../../shared/seats'
import { go, roomLink, way } from '../route'
import type { Session } from '../session'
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

export const Invite = ({ code, main }: { code: string; main?: boolean }) => <button type="button" class={`button ${main ? 'main' : 'second'}`} onClick={() => ('share' in navigator && matchMedia('(pointer:coarse)').matches ? shareLink(code) : copyLink(code))}><Icon name="copy" />Invite</button>

/** A room made by quick join, before its first game. Nobody there is in charge yet, and the game starts by itself. */
const isPairing = ({ auto, games }: RoomState) => auto && !games

/** The emote each person sent last, for as long as it is shown. What they write is in the chat, which is always in view here. */
function useEmotes(session: Session) {
  const [sent, send] = useState<Record<string, Sent | undefined>>({})
  useEffect(() => {
    const timers = new Set<number>()
    const stop = session.on('chat', ({ id, from, face, emote }) => {
      if (!emote) return
      send(now => ({ ...now, [from]: { key: id, emote, face } }))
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

/** What someone can do with the seats before a game: `move` puts a person on a seat, and is missing where that is not allowed. */
interface Moves { /** The person for whom the host is choosing a place. */ moving: string | null; stop: () => void; move: (person: Person, seat: Seat) => (() => void) | undefined }

/** The colour that goes with a seat. */
const Colour = ({ seat }: { seat: Seat }) => <span class="colour" role="img" aria-label={colorOf(seat) === 'white' ? 'White' : 'Black'}><PieceIcon color={colorOf(seat)} role="king" /></span>

/** One team, standing side by side. */
function Team({ session, team, sent, moves: { moving, stop, move }, onPerson, onSelf }: { session: Session; team: TeamNumber; sent: Record<string, Sent | undefined>; moves: Moves; /** Opens what the host can do with a player. */ onPerson?: (person: Person) => void; onSelf: () => void }) {
  const room = session.room.value!, me = session.me.value, seat = session.seat.value, own = seat !== null && teamOf(seat) === team, seats = seatsOf(team, room.config.boards), self = session.person(me), chosen = moving ? session.person(moving) : undefined
  /** Between two neighbours, who have different colours: the arrows with which they swap. */
  const trade = (i: number) => {
    const [left, right] = [seats[i], seats[i + 1]], one = right !== undefined && !chosen && session.at(left), other = right !== undefined && !chosen && session.at(right)
    const swap = (one && move(one, right)) || (other && move(other, left))
    return swap && <button type="button" class="trade" aria-label="Swap colours" title="Swap colours" onClick={swap}><svg viewBox="0 0 28 24" aria-hidden="true"><path d="M3.4 8.2C9.8 7 16.6 6.9 24 7.6M19.2 3.4C21 5 22.7 6.3 24.5 7.7 22.5 8.9 20.8 10.3 19.4 12M24.6 17.2C18.2 18.2 11.4 18.3 4 17.6M8.8 13.2C7 14.7 5.3 16 3.5 17.4 5.5 18.7 7.2 20.1 8.6 21.8" /></svg></button>
  }
  return <section class="team" aria-label={seat === null ? `Team ${team + 1}` : own ? 'Your team' : 'Other team'}>
    <ul>{seats.map((at, i) => {
      const person = session.at(at), here = chosen && person !== chosen ? move(chosen, at) : undefined
      if (!person) {
        const take = chosen ? here : self && move(self, at)
        return <li key={`free${at}`} data-seat={at}><button type="button" class="free" data-link={Boolean(chosen) || seat === null} disabled={!take} onClick={() => { take?.(); stop() }}><Someone /><span class="about"><b>{chosen ? 'Move here' : seat === null ? 'Play' : 'Empty'}</b><Colour seat={at} /></span></button>{trade(i)}</li>
      }
      const mine = person.id === me, open = mine ? onSelf : onPerson && (() => onPerson(person))
      return <li key={person.id} data-here data-person={person.id} data-spot={at} data-seat={at} data-chosen={person === chosen}>
        <span class="stand"><Poke face={person.face} name={mine ? 'Change your piece' : open ? `Options for ${person.name}` : person.name} onOpen={chosen ? here && (() => { here(); stop() }) : open} away={!person.online} sent={sent[person.id] ?? null} />{room.ready.includes(person.id) ? <Tick /> : person.id === room.host && !isPairing(room) && <Icon name="crown" />}</span>
        <span class="about"><span class="name"><Name>{person.name}</Name></span>
          {person === chosen ? <button type="button" class="colour" onClick={stop}>Cancel</button>
            : chosen ? <button type="button" class="colour" onClick={() => { here?.(); stop() }}>Swap</button>
            : <Colour seat={at} />}{trade(i)}</span>
      </li>
    })}</ul>
  </section>
}

/** Whoever is not on a team: a small crowd under the page, like the one on the home page. Those who wait for a place stand in front, in order. */
function Watchers({ session, sent, onPerson }: { session: Session; sent: Record<string, Sent | undefined>; onPerson?: (person: Person) => void }) {
  const room = session.room.value!, seat = session.seat.value, me = session.me.value, waiting = room.line.includes(me), full = seatsFor(room.config.boards).every(s => session.at(s)), [named, call] = useState<string | null>(null)
  const people = [...room.line.flatMap(id => session.person(id) ?? []), ...room.people.filter(p => p.seat === null && !room.line.includes(p.id) && p.online)], line = (join: boolean) => session.send({ t: 'line', join })
  useEffect(() => {
    if (!named) return
    const timer = setTimeout(() => call(null), 1800)
    return () => clearTimeout(timer)
  }, [named])
  return <section class="watchers-row" aria-label="Watching">
    <ul>{people.map(person => {
      const open = person.id === me ? undefined : onPerson && (() => onPerson(person))
      return <li key={person.id} data-person={person.id} data-spot="watching"><Poke face={person.face} name={open ? `Options for ${person.name}` : person.name} onOpen={open ?? (() => call(person.id))} away={!person.online} sent={sent[person.id] ?? null} />
        {named === person.id && <span class="bubble name-tag">{person.name}</span>}</li>
    })}</ul>
    <div>{people.length > 0 && <p>{[room.line.length > 0 && `${room.line.length} next in line`, people.length > room.line.length && `${people.length - room.line.length} watching`].filter(Boolean).join(', ')}</p>}
      {seat !== null ? <button type="button" class="link" onClick={() => session.send({ t: 'seat', seat: null })}>Just watch</button>
        : waiting ? <button type="button" class="link" onClick={() => line(false)}>Just watch</button>
        : <button type="button" class="link" onClick={() => line(true)}>{full ? 'Play next' : 'Play'}</button>}</div>
  </section>
}

type Spots = Map<string, { spot: string; x: number; y: number; size: number }>
/** Has everyone who changes places hop from the old one to the new one, whichever team or crowd they are in. Returns where everybody was last. */
function useHops(page: RefObject<HTMLElement | null>) {
  const before = useRef<Spots>(new Map())
  useLayoutEffect(() => {
    const now: Spots = new Map()
    for (const item of page.current!.querySelectorAll<HTMLElement>('[data-person]')) {
      const poke = item.querySelector<HTMLElement>('.poke')!, size = poke.offsetWidth, { person, spot } = item.dataset as { person: string; spot: string }
      // Where the feet are on the page, without what an animation adds.
      let x = size / 2, y = poke.offsetHeight
      for (let at: HTMLElement | null = poke; at && at !== page.current; at = at.offsetParent as HTMLElement | null) { x += at.offsetLeft; y += at.offsetTop }
      now.set(person, { spot, x, y, size })
      const old = before.current.get(person)
      if (!old || old.spot === spot) continue
      poke.style.translate = ''
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) continue
      const [dx, dy, scale] = [old.x - x, old.y - y, old.size / size], step = (rest: number, up: number, wide = 1, high = 1) => `translate(${dx * rest}px,${dy * rest - up}px) scale(${(1 + (scale - 1) * rest) * wide},${(1 + (scale - 1) * rest) * high})`
      item.dataset.moving = item.dataset.moved = ''
      poke.animate([{ transform: step(1, 0, 1.12, .84), easing: 'ease-out' }, { transform: step(.5, 44, .95, 1.07), easing: 'ease-in' }, { transform: step(0, 0), offset: .76 }, { transform: step(0, 0, 1.16, .82), offset: .86 }, { transform: 'none' }], 460).finished.finally(() => { delete item.dataset.moving }).catch(() => {})
    }
    before.current = now
  })
  return before
}

/** How far a pointer moves before it drags, in px. */
const DRAGS = 8
/** Lets pieces be dragged from seat to seat. A piece let go over a seat it may have takes it, and otherwise it slides back. */
function useDrag(session: Session, page: RefObject<HTMLElement | null>, spots: RefObject<Spots>, move: Moves['move']) {
  const latest = useRef(move)
  latest.current = move
  useEffect(() => {
    const node = page.current!
    let held: { person: Person; item: HTMLElement; poke: HTMLElement; id: number; x: number; y: number; dragging: boolean; over: HTMLElement | null } | null = null
    const targets = () => [...node.querySelectorAll<HTMLElement>('[data-seat]')].filter(seat => held && seat !== held.item && latest.current(held.person, Number(seat.dataset.seat) as Seat))
    const down = (event: PointerEvent) => {
      const poke = (event.target as Element).closest<HTMLElement>('.poke'), item = poke?.closest<HTMLElement>('[data-person]'), person = item && session.person(item.dataset.person!)
      if (held || event.button || !poke || !item || !person) return
      held = { person, item, poke, id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, over: null }
      if (!targets().length) held = null
    }
    const go = (event: PointerEvent) => {
      if (event.pointerId !== held?.id) return
      const dx = event.clientX - held.x, dy = event.clientY - held.y
      if (!held.dragging) {
        if (Math.hypot(dx, dy) < DRAGS) return
        held.dragging = true
        held.item.dataset.dragging = ''
        node.setPointerCapture(event.pointerId)
      }
      held.poke.style.translate = `${dx}px ${dy}px`
      const over = targets().find(seat => { const box = seat.getBoundingClientRect(); return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom }) ?? null
      if (over === held.over) return
      delete held.over?.dataset.over
      if (over) over.dataset.over = ''
      held.over = over
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== held?.id) return
      const { person, item, poke, dragging, over, x, y } = held
      held = null
      if (!dragging) return
      // The press that ends a drag is not a tap.
      const swallow = (click: Event) => { click.stopPropagation(); click.preventDefault() }
      node.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => node.removeEventListener('click', swallow, { capture: true }), 0)
      delete item.dataset.dragging
      delete over?.dataset.over
      const back = () => { if (!poke.style.translate) return; poke.animate({ translate: [poke.style.translate, '0px 0px'] }, { duration: 180, easing: 'ease-out' }); poke.style.translate = '' }
      const act = event.type === 'pointerup' && over ? latest.current(person, Number(over.dataset.seat) as Seat) : undefined
      if (!act) return back()
      // From here it hops to its seat, once the server has said so.
      const spot = spots.current.get(person.id)
      if (spot) { spot.x += event.clientX - x; spot.y += event.clientY - y }
      act()
      setTimeout(back, 900)
    }
    node.addEventListener('pointerdown', down); node.addEventListener('pointermove', go); node.addEventListener('pointerup', up); node.addEventListener('pointercancel', up)
    return () => { node.removeEventListener('pointerdown', down); node.removeEventListener('pointermove', go); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', up) }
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
export function Lobby({ session, side, moving, onMove, onRules, onThrees, onPerson, onSelf, onCrowd }: { session: Session; /** Whether there is room for the chat beside the page. */ side: boolean; /** The person for whom the host is choosing a place. */ moving: string | null; onMove: (id: string | null) => void; onRules: () => void; onThrees: () => void; onPerson?: (person: Person) => void; onSelf: () => void; onCrowd: () => void }) {
  const room = session.room.value!, { config, code, listed } = room, host = session.isHost.value, pairing = isPairing(room), missing = seatsFor(config.boards).filter(s => !session.at(s)?.online).length, /** The host of a private room still needs players. */ inviting = host && !pairing && missing > 0, sent = useEmotes(session)
  const more = `${missing} ${missing === 1 ? 'player' : 'players'}`
  const page = useRef<HTMLDivElement>(null)
  /** The host can put anyone anywhere. Everyone else can take a free seat, or change places with a partner. */
  const move: Moves['move'] = (person, seat) => {
    if (person.seat === seat) return undefined
    if (host && !pairing) return () => session.send({ t: 'place', id: person.id, seat })
    const partner = person.seat !== null && teamOf(person.seat) === teamOf(seat)
    return person.id === session.me.value && (partner || !session.at(seat)) ? () => session.send({ t: 'seat', seat }) : undefined
  }
  useDrag(session, page, useHops(page), move)
  const moves: Moves = { moving, stop: () => onMove(null), move }
  return <section class="lobby" data-way={way.last} data-boards={config.boards} aria-label="Lobby">
    <div class="lobby-main" ref={page}>
      <nav><button type="button" class="round leave" onClick={() => go({ page: 'home' })}><Icon name="leave" />Leave</button>{host && !pairing && <button type="button" class="icon-button round" aria-label="Shuffle teams" title="Shuffle teams" onClick={() => session.send({ t: 'shuffle' })}><Icon name="shuffle" /></button>}<SettingsButton /></nav>
      <header>{pairing ? <div><small><Speed config={config} />{clockLabel(config)} {speedName(config)}</small><h1>Finding {more}</h1></div>
        : <div><strong aria-label={`Room code ${[...code].join(' ')}`}>{code}</strong></div>}{inviting && !listed
        // The room goes on the public list, where anyone online can take a seat.
        ? <button type="button" class="link" onClick={() => session.send({ t: 'listed', listed: true })}>Let anyone online join</button>
        : <Invite code={code} />}</header>
      <div class="teams">{([0, 1] as TeamNumber[]).map(team => <Fragment key={team}>
        {team > 0 && <span class="versus" aria-hidden="true">vs</span>}
        <Team session={session} team={team} sent={sent} moves={moves} onPerson={onPerson} onSelf={onSelf} /></Fragment>)}</div>
      {!side && <div class="box table-talk"><Talk session={session} onCrowd={onCrowd} /></div>}
      {!pairing && <SetupRules room={room} host={host} onOpen={onRules} />}
      {pairing && config.boards === 3 && <button type="button" class="how" onClick={onThrees}>How 3v3 works</button>}
      {pairing ? null : !missing ? <Ready session={session} label="Ready" /> : !host ? <p class="waiting">Waiting for {more}</p>
        : listed ? <button type="button" class="button looking" onClick={() => session.send({ t: 'listed', listed: false })}>Finding {more}<em>Stop</em></button>
        : <Invite code={code} main />}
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

/** What the host can do with another player. */
export function PersonSheet({ session, person, onMove, onClose }: { session: Session; person: Person; onMove?: () => void; onClose: () => void }) {
  const { host, phase } = session.room.value!, act = (run: () => void) => () => { run(); onClose() }
  return <Sheet title={person.name} kind="sheet-person" onClose={onClose}>
    <div class="sheet-body"><div class="stack">
      {onMove && phase === 'lobby' && person.online && <button type="button" class="button" onClick={act(onMove)}><Icon name="shuffle" />Move to another seat</button>}
      {person.id !== host && person.online && <button type="button" class="button" onClick={act(() => session.send({ t: 'host', id: person.id }))}><Icon name="crown" />Make host</button>}
      {person.id !== host && <button type="button" class="button danger" onClick={act(() => session.send({ t: 'kick', id: person.id }))}><Icon name="close" />Remove from the room</button>}
    </div></div>
  </Sheet>
}

/** Everyone without a seat: first the queue, in order, and then those who only watch. */
export function CrowdSheet({ session, onPick, onClose }: { session: Session; onPick: (person: Person) => void; onClose: () => void }) {
  const room = session.room.value!, me = session.me.value, queue = room.line.flatMap(id => session.person(id) ?? []), rest = room.people.filter(p => p.seat === null && p.online && !room.line.includes(p.id))
  const list = (people: Person[], numbered: boolean) => <ol class="crowd">{people.map((person, i) => <li key={person.id}>
    {numbered && <i>{i + 1}</i>}<Portrait face={person.face} /><span><Name>{person.name}</Name></span>{person.id === me && <small>You</small>}{person.id === room.host && <Icon name="crown" />}
    {session.isHost.value && person.id !== me && <button type="button" class="icon-button" aria-label={`Options for ${person.name}`} onClick={() => onPick(person)}><Icon name="more" /></button>}
  </li>)}</ol>
  return <Sheet title="Spectators" onClose={onClose}>
    <div class="sheet-body">
      {queue.length > 0 && <><h3>Next in line</h3>{list(queue, true)}</>}
      {rest.length > 0 && <><h3>Watching</h3>{list(rest, false)}</>}
      {session.seat.value === null && (room.line.includes(me) ? <button type="button" class="button" onClick={() => session.send({ t: 'line', join: false })}>Just watch</button>
        : <button type="button" class="button main" onClick={() => session.send({ t: 'line', join: true })}>Play next</button>)}
    </div>
  </Sheet>
}

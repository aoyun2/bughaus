import { Fragment } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { clockLabel, ODDS_STEPS, speedName, startingClock } from '../../shared/config'
import type { ChatLine, Person, RoomState } from '../../shared/protocol'
import { seatsFor, seatsOf, teamOf, type Seat, type Team as TeamNumber } from '../../shared/seats'
import { go, roomLink, way } from '../route'
import type { Session } from '../session'
import { tell } from './App'
import { clockText } from './Clock'
import { Part, Poke, Portrait } from './Critter'
import { EmoteIcon } from './Emote'
import { Choices, Icon, Sheet } from './parts'
import { Row, ruleSummary } from './Rules'
import { SettingsButton } from './Settings'
import { EmotePicker, Talk } from './Talk'

async function copyLink(code: string) {
  try { await navigator.clipboard.writeText(roomLink(code)); tell('Link copied') } catch { tell(roomLink(code)) }
}

async function shareLink(code: string) {
  try { await navigator.share({ title: 'Bughaus', url: roomLink(code) }) } catch (error) { if ((error as Error).name !== 'AbortError') void copyLink(code) }
}

export const Invite = ({ code, main }: { code: string; main?: boolean }) => <button type="button" class={`button ${main ? 'main' : 'second'}`} onClick={() => ('share' in navigator && matchMedia('(pointer:coarse)').matches ? shareLink(code) : copyLink(code))}><Icon name="copy" />Invite</button>

/** A room made by quick pairing, before its first game. Nobody there is in charge yet, and the game starts by itself. */
const isPairing = ({ auto, games }: RoomState) => auto && !games

type Saying = { line: ChatLine; at: number }
/** What each person said last, for as long as it is shown over their head. */
function useSaying(session: Session) {
  const [said, say] = useState<Record<string, Saying | undefined>>({})
  useEffect(() => {
    const timers = new Set<number>()
    const stop = session.on('chat', line => {
      if (line.note) return
      say(now => ({ ...now, [line.from]: { line, at: line.id } }))
      const timer = window.setTimeout(() => { timers.delete(timer); say(now => (now[line.from]?.at === line.id ? { ...now, [line.from]: undefined } : now)) }, line.emote ? 2800 : 4200)
      timers.add(timer)
    })
    return () => { stop(); for (const timer of timers) clearTimeout(timer) }
  }, [session])
  return said
}

/** What someone just said, over their head. */
const Said = ({ line, at, face }: Saying & { face: number }) => line.emote ? <span class="bubble bubble-emote" key={at}><EmoteIcon emote={line.emote} face={face} /></span> : <span class="bubble" key={at}>{line.text}</span>

/** One team: everyone on it stands side by side, and the places that are left can be taken. */
function Team({ session, team, said, onPerson, onSelf }: { session: Session; team: TeamNumber; said: Record<string, Saying | undefined>; /** Opens what the host can do with a player. */ onPerson?: (person: Person) => void; onSelf: () => void }) {
  const room = session.room.value!, me = session.me.value, seat = session.seat.value, own = seat !== null && teamOf(seat) === team, seats = seatsOf(team, room.config.boards)
  return <section class="team" data-side={own ? 'us' : 'them'} aria-label={seat === null ? `Team ${team + 1}` : own ? 'Your team' : 'Other team'}>
    <ul>{seats.map(at => {
      const person = session.at(at)
      if (!person) return <li key={`free${at}`}><button type="button" class="free" aria-label={own ? 'Free place on your team' : 'Join this team'} disabled={own} onClick={() => session.send({ t: 'seat', seat: at })}><Portrait face={at * 7 + 1} shadow />{!own && <b>Join</b>}</button></li>
      const now = said[person.id], self = person.id === me, open = self ? onSelf : onPerson && (() => onPerson(person))
      return <li key={person.id} data-here>
        <Poke face={person.face} name={self ? 'Change your piece' : open ? `Options for ${person.name}` : person.name} onOpen={open} away={!person.online} />
        <span class="name">{person.id === room.host && !isPairing(room) && <Icon name="crown" />}<bdi>{person.name}</bdi></span>
        {now && <Said {...now} face={person.face} />}
      </li>
    })}</ul>
  </section>
}

/** Whoever is not on a team: a small crowd under the page, like the one on the home page. Those who wait for a place stand in front, in order. */
function Watchers({ session, said, onPerson }: { session: Session; said: Record<string, Saying | undefined>; onPerson?: (person: Person) => void }) {
  const room = session.room.value!, seat = session.seat.value, me = session.me.value, waiting = room.line.includes(me), full = seatsFor(room.config.boards).every(s => session.at(s)), [named, call] = useState<string | null>(null)
  const people = [...room.line.flatMap(id => session.person(id) ?? []), ...room.people.filter(p => p.seat === null && !room.line.includes(p.id) && p.online)], line = (join: boolean) => session.send({ t: 'line', join })
  useEffect(() => {
    if (!named) return
    const timer = setTimeout(() => call(null), 1800)
    return () => clearTimeout(timer)
  }, [named])
  return <section class="watchers-row" aria-label="Watching">
    {people.length > 0 && <ul>{people.map(person => {
      const now = said[person.id], open = person.id === me ? undefined : onPerson && (() => onPerson(person))
      return <li key={person.id}><Poke face={person.face} name={open ? `Options for ${person.name}` : person.name} onOpen={open ?? (() => call(person.id))} away={!person.online} />
        {now ? <Said {...now} face={person.face} /> : named === person.id && <span class="bubble">{person.name}</span>}</li>
    })}</ul>}
    <div>{people.length > 0 && <p>{people.length} watching</p>}
      {seat !== null ? <button type="button" class="link" onClick={() => session.send({ t: 'seat', seat: null })}>Watch</button>
        : waiting ? <button type="button" class="link" onClick={() => line(false)}>Just watch</button>
        : <button type="button" class="link" onClick={() => line(true)}>{full ? 'Wait for a place' : 'Play'}</button>}</div>
  </section>
}

/** Before a game: who is on which team, who watches, the rules, and the button that starts it. */
export function Lobby({ session, onChat, onRules, onThrees, onPerson, onSelf, onCrowd }: { session: Session; /** Opens the chat, where it is not in view already. */ onChat?: () => void; onRules: () => void; onThrees: () => void; onPerson?: (person: Person) => void; onSelf: () => void; onCrowd: () => void }) {
  const room = session.room.value!, { config, code, listed } = room, host = session.isHost.value, pairing = isPairing(room), missing = seatsFor(config.boards).filter(s => !session.at(s)?.online).length, said = useSaying(session)
  const speed = speedName(config).toLowerCase(), seat = session.seat.value, first: TeamNumber = seat === null ? 0 : teamOf(seat), more = `${missing} ${missing === 1 ? 'player' : 'players'}`
  return <section class="lobby" data-way={way.last} data-boards={config.boards} aria-label="Lobby">
    <div class="lobby-main">
      <nav><button type="button" class="round leave" onClick={() => go({ page: 'home' })}><Icon name="leave" />Leave</button>
        {onChat && <button type="button" class="icon-button round" aria-label="Chat" data-unread={session.unread.value > 0} onClick={onChat}><Icon name="chat" /></button>}<SettingsButton /></nav>
      <header>{pairing ? <div><small>{speed !== 'classical' && <svg viewBox="0 0 40 40" aria-hidden="true"><Part name={`mode-${speed}`} /></svg>}{clockLabel(config)} {speedName(config)}</small><h1>Finding {more}</h1></div>
        : <div><strong aria-label={`Room code ${[...code].join(' ')}`}>{code}</strong></div>}<Invite code={code} /></header>
      <div class="teams">{([first, 1 - first] as TeamNumber[]).map((team, i) => <Fragment key={team}>
        {i > 0 && <div class="versus"><span aria-hidden="true">vs</span>{host && !pairing && <button type="button" class="icon-button round" aria-label="Shuffle teams" title="Shuffle teams" onClick={() => session.send({ t: 'shuffle' })}><Icon name="shuffle" /></button>}</div>}
        <Team session={session} team={team} said={said} onPerson={onPerson} onSelf={onSelf} /></Fragment>)}</div>
      {onChat && <EmotePicker session={session} scope="all" />}
      {!pairing && <button type="button" class="setup-rules" onClick={onRules}><b>{clockLabel(config)}</b><small>{ruleSummary(config)}</small><em>{host ? 'Edit' : 'View'}</em></button>}
      {pairing && config.boards === 3 && <button type="button" class="how" onClick={onThrees}>How 3v3 works</button>}
      {pairing ? null : !host ? <p class="waiting">{missing ? `Waiting for ${more}` : `${session.person(room.host)?.name ?? 'The host'} starts the game`}</p>
        : !missing ? <button type="button" class="button main" onClick={() => session.send({ t: 'start' })}>Start game</button>
        // The room goes on the public list, where anyone online can join it.
        : listed ? <button type="button" class="button looking" onClick={() => session.send({ t: 'listed', listed: false })}>Finding {more}<em>Stop</em></button>
        : <button type="button" class="button main" onClick={() => session.send({ t: 'listed', listed: true })}>Find {more}</button>}
      {!pairing && <Watchers session={session} said={said} onPerson={onPerson} />}
    </div>
    {!onChat && <div class="docked box"><Talk session={session} onCrowd={onCrowd} /></div>}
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
export function PersonSheet({ session, person, onClose }: { session: Session; person: Person; onClose: () => void }) {
  const { config, host } = session.room.value!, { seat } = person, act = (run: () => void) => () => { run(); onClose() }
  const others = session.room.value!.phase !== 'lobby' ? [] : session.room.value!.people.filter(p => p.id !== person.id && p.online && (p.seat !== null || (seat !== null && session.room.value!.line.includes(p.id)))).sort((a, b) => (a.seat ?? 9) - (b.seat ?? 9)).slice(0, 6)
  const setOdds = (at: Seat, value: number) => session.send({ t: 'config', patch: { odds: config.odds.map((odds, i) => (i === at ? value : odds)) } })
  return <Sheet title={person.name} kind="sheet-person" onClose={onClose}>
    <div class="sheet-body">
      {seat !== null && <Row name="Starting time"><Choices label="Starting time" value={config.odds[seat]} onChange={value => setOdds(seat, value)}
        options={ODDS_STEPS.map(value => ({ value, label: clockText(startingClock({ ...config, odds: Array(6).fill(value) }, seat)).replace(/\.0$/, '') }))} /></Row>}
      {others.length > 0 && <div class="trade"><h3>Trade places with</h3>
        <div class="trades">{others.map(other => <button type="button" key={other.id} onClick={act(() => session.send({ t: 'trade', a: person.id, b: other.id }))}><Portrait face={other.face} /><bdi>{other.name}</bdi></button>)}</div></div>}
      {person.id !== host && <div class="stack">
        {person.online && <button type="button" class="button" onClick={act(() => session.send({ t: 'host', id: person.id }))}><Icon name="crown" />Make host</button>}
        <button type="button" class="button danger" onClick={act(() => session.send({ t: 'kick', id: person.id }))}><Icon name="close" />Remove</button>
      </div>}
    </div>
  </Sheet>
}

/** Everyone without a seat: first the queue, in order, and then those who only watch. */
export function CrowdSheet({ session, onPick, onClose }: { session: Session; onPick: (person: Person) => void; onClose: () => void }) {
  const room = session.room.value!, me = session.me.value, queue = room.line.flatMap(id => session.person(id) ?? []), rest = room.people.filter(p => p.seat === null && !room.line.includes(p.id))
  const list = (people: Person[], numbered: boolean) => <ol class="crowd">{people.map((person, i) => <li key={person.id}>
    {numbered && <i>{i + 1}</i>}<Portrait face={person.face} /><bdi>{person.name}</bdi>{person.id === me && <small>You</small>}{person.id === room.host && <Icon name="crown" />}
    {session.isHost.value && person.id !== me && <button type="button" class="icon-button" aria-label={`Options for ${person.name}`} onClick={() => onPick(person)}><Icon name="more" /></button>}
  </li>)}</ol>
  return <Sheet title="Spectators" onClose={onClose}>
    <div class="sheet-body">
      {queue.length > 0 && <><h3>Queue</h3>{list(queue, true)}</>}
      {rest.length > 0 && <><h3>Watching</h3>{list(rest, false)}</>}
      {session.seat.value === null && (room.line.includes(me) ? <button type="button" class="button" onClick={() => session.send({ t: 'line', join: false })}>Leave the queue</button>
        : <button type="button" class="button main" onClick={() => session.send({ t: 'line', join: true })}>Join the queue</button>)}
    </div>
  </Sheet>
}

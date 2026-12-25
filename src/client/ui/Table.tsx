import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { clockLabel, ODDS_STEPS, speedName, startingClock } from '../../shared/config'
import { randomFace, type Emote, type Person, type RoomState } from '../../shared/protocol'
import { seatsFor, type Seat } from '../../shared/seats'
import { go, roomLink } from '../route'
import type { Session } from '../session'
import { tell } from './App'
import { clockText } from './Clock'
import { Part, Poke, Portrait } from './Critter'
import { EmoteIcon } from './Emote'
import { Choices, Icon, Sheet } from './parts'
import { Row, ruleSummary, ThreesSheet } from './Rules'
import { EmotePicker } from './Talk'

async function copyLink(code: string) {
  try { await navigator.clipboard.writeText(roomLink(code)); tell('Link copied') } catch { tell(roomLink(code)) }
}

async function shareLink(code: string) {
  try { await navigator.share({ title: 'Bughaus', url: roomLink(code) }) } catch (error) { if ((error as Error).name !== 'AbortError') void copyLink(code) }
}

const Invite = ({ code, main }: { code: string; main?: boolean }) => <button type="button" class={`button ${main ? 'main' : 'second'}`} onClick={() => ('share' in navigator && matchMedia('(pointer:coarse)').matches ? shareLink(code) : copyLink(code))}><Icon name="copy" />Invite</button>

/** A room made by quick pairing, before its first game. Nobody there is in charge yet. */
export const isPairing = ({ auto, games, phase }: RoomState) => auto && !games && phase === 'lobby'

/** The players, each with their character. Until someone has come, outlines of random ones take turns in their place. */
function Cast({ session }: { session: Session }) {
  const seats = seatsFor(session.boards), [shadows, shuffle] = useState(() => seatsFor(3).map(() => randomFace())), people = seats.map(seat => session.at(seat)), ready = people.filter(p => p?.online).length
  useEffect(() => {
    if (ready === seats.length || matchMedia('(prefers-reduced-motion:reduce)').matches) return
    const timer = setInterval(() => shuffle(seatsFor(3).map(() => randomFace())), 420)
    return () => clearInterval(timer)
  }, [ready === seats.length])
  return <ul class="cast" data-many={seats.length} aria-label={`${ready} of ${seats.length} players`}>{people.map((person, seat) => <li key={person?.id ?? `free${seat}`} data-here={Boolean(person)}>
    <Portrait face={person?.face ?? shadows[seat]} shadow={!person?.online} /><bdi>{person?.name}</bdi>
  </li>)}</ul>
}

/** While quick pairing looks for players. The game then starts by itself, so all there is to do is to pull faces and send emotes. */
export function Pairing({ session }: { session: Session }) {
  const { config, code } = session.room.value!, people = seatsFor(config.boards).map(seat => session.at(seat)), here = people.filter(p => p?.online).length, speed = speedName(config).toLowerCase()
  const [said, say] = useState<Record<string, { emote: Emote; key: number }>>({}), [explained, explain] = useState(false)
  useEffect(() => session.on('chat', line => { if (line.emote) say(now => ({ ...now, [line.from]: { emote: line.emote!, key: line.id } })) }), [session])
  return <section class="pairing-page" data-boards={config.boards} aria-label={`Waiting for players, ${here} of ${people.length}`}>
    <header><p>{speed !== 'classical' && <svg viewBox="0 0 40 40" aria-hidden="true"><Part name={`mode-${speed}`} /></svg>}{clockLabel(config)} {speedName(config)}{config.boards === 3 && ', 3v3'}</p><h1>Waiting for players</h1></header>
    <ul>{people.map((person, seat) => <li key={person?.id ?? `free${seat}`} data-here={Boolean(person)}>
      {person ? <Poke face={person.face} name={person.name} /> : <Portrait face={seat} shadow />}
      <bdi>{person?.name ?? ''}</bdi>
      {person && said[person.id] && <span class="bubble bubble-emote" key={said[person.id].key}><EmoteIcon emote={said[person.id].emote} face={person.face} /></span>}
    </li>)}</ul>
    <EmotePicker session={session} scope="all" />
    {config.boards === 3 && <button type="button" class="how" onClick={() => explain(true)}>How 3v3 works</button>}
    <div class="pair"><Invite code={code} main /><button type="button" class="button" onClick={() => go({ page: 'home' })}>Cancel</button></div>
    {explained && <ThreesSheet onClose={() => explain(false)} />}
  </section>
}

/** What stands on the empty board before a game: the room's code, its rules, and the button that starts it. */
export function Setup({ session, onRules, onThrees }: { session: Session; onRules: () => void; onThrees: () => void }) {
  const room = session.room.value!, { config, code } = room, host = session.isHost.value, seats = seatsFor(config.boards), missing = seats.filter(s => !session.at(s)?.online).length
  const card = (children: ComponentChildren) => <section class="setup" data-solid aria-label="Room"><div>{children}</div></section>
  return card(<>
    <div class="setup-code"><div><small>Room code</small><strong aria-label={`Room code ${[...code].join(' ')}`}>{code}</strong></div><Invite code={code} /></div>
    <button type="button" class="setup-rules" onClick={onRules}><b>{clockLabel(config)}</b><small>{ruleSummary(config)}</small><em>{host ? 'Edit' : 'View'}</em></button>
    <Cast session={session} />
    {config.boards === 3 && <button type="button" class="how" onClick={onThrees}>How 3v3 works</button>}
    {host ? <button type="button" class="button main" disabled={missing > 0} onClick={() => session.send({ t: 'start' })}>{missing > 0 ? `Waiting for ${missing} more` : 'Start game'}</button>
      : <p class="waiting">{session.person(room.host)?.name ?? 'The host'} starts the game</p>}
  </>)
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

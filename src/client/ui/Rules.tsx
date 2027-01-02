import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { canGrade, clockLabel, DEFAULT_CONFIG, TIME_STEPS, VARIANT_NAMES, VARIANTS, type MatchConfig, type Variant } from '../../shared/config'
import type { RoomState } from '../../shared/protocol'
import type { Passing } from '../../shared/seats'
import { Part } from './Critter'
import { Choices, Help, Sheet, Slider, Switch } from './parts'

const PRESETS = [[60, 0], [120, 1], [180, 0], [180, 2], [300, 0], [300, 3], [600, 0], [600, 5]] as const
const SECONDS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30] as const

/** A setting: its name, an explanation behind a question mark if it needs one, and the control. */
export function Row({ name, help, children }: { name: string; help?: ComponentChildren; children: ComponentChildren }) {
  return <div class="rule"><div class="named"><b>{name}</b>{help && <Help name={name}>{help}</Help>}</div>{children}</div>
}

const seconds = (value: number) => `${value} sec`
const minutes = (value: number) => (value < 60 ? seconds(value) : value === 90 ? '1½ min' : `${value / 60} min`)
const series = (wins: number) => (wins ? `First to ${wins}` : 'Off')

/** Minutes and increment on sliders, with the usual clocks one tap away. */
export function ClockPicker({ clock, disabled, onChange }: { clock: Pick<MatchConfig, 'time' | 'increment' | 'delay'>; disabled?: boolean; onChange: (patch: Partial<MatchConfig>) => void }) {
  return <div class="clock-picker">
    <Slider label="Time" text={minutes} steps={TIME_STEPS} value={clock.time} disabled={disabled} onChange={time => onChange({ time })} />
    <Slider label="Increment" help="Time added to your clock after every move you make." text={seconds} steps={SECONDS} value={clock.increment} disabled={disabled} onChange={increment => onChange({ increment })} />
    <div class="presets">{PRESETS.map(([time, increment]) => <button type="button" key={`${time}+${increment}`} disabled={disabled}
      aria-pressed={clock.time === time && clock.increment === increment && !clock.delay} onClick={() => onChange({ time, increment, delay: 0 })}>{clockLabel({ time, increment, delay: 0 })}</button>)}</div>
  </div>
}

/** The rules that differ from the usual ones, besides the variant, in a few words. */
export function ruleSummary(config: MatchConfig): string {
  const usual = DEFAULT_CONFIG, all = config.boards === 2 ? 'Both boards' : 'All boards'
  const rules = [
    config.passing !== usual.passing && 'Pieces go to the middle', config.dropCheck ? !config.dropMate && 'No drop checkmates' : 'No drop checks', config.ends === 'both' && `${all} count`,
    config.pawnRank !== usual.pawnRank && `Pawns drop up to rank ${config.pawnRank}`, config.mate !== usual.mate && 'No waiting to block mate',
    config.promotion !== usual.promotion && 'Promote to your partner’s pieces', config.demote !== usual.demote && 'Promoted pieces stay promoted',
    !config.repetition && 'No repetition draws', config.delay > 0 && `${config.delay} sec delay`,
    config.talk === 'team' && 'Team chat only', config.talk === 'off' && 'No chat', config.firstTo > 0 && `First to ${config.firstTo}`, config.turns === 'winners' && 'Winners stay', !config.mix && !config.firstTo && config.turns !== 'winners' && 'Same teams each game',
  ].filter(rule => rule !== false)
  return rules.map((rule, i) => (i ? rule[0].toLowerCase() + rule.slice(1) : rule)).join(', ')
}

type Change = (patch: Partial<MatchConfig>) => void

/** Two or three on a team, with two or three boards. */
const Teams = ({ boards, disabled, over, onChange, onThrees }: { boards: MatchConfig['boards']; disabled?: boolean; /** A game has just ended, and its players still have their seats. */ over: boolean; onChange: Change; onThrees?: () => void }) => <Row name="Teams" help={<>3v3 has three boards. What you take goes to the teammate on your right. {onThrees && <button type="button" onClick={onThrees}>See how</button>}{over && !disabled && ' You can change this in the lobby.'}</>}>
  <Choices label="Teams" value={boards} disabled={disabled || over} onChange={value => onChange({ boards: value })} options={[{ value: 2, label: '2v2' }, { value: 3, label: '3v3' }]} />
</Row>

/** What is said under each picture of where pieces go with teams of three, and what the picture shows. */
const PICTURES: Record<Passing, [file: string, text: string, alt: string][]> = {
  circle: [
    ['team-1', 'Take a piece on the left board and it goes to the middle player.', 'On the left board, a white rook takes a black knight, which goes to the hand of the player in the middle.'],
    ['team-2', 'Take one on the middle board and it goes to the right player.', 'On the middle board, a black queen takes a white bishop, which goes to the hand of the player on the right.'],
    ['team-3', 'Take one on the right board and it goes back to the left player, in their colour.', 'On the right board, a white rook takes a black knight, which goes to the hand of the player on the left as a white knight.'],
  ],
  middle: [
    ['middle-1', 'Take a piece on an outer board and it goes to the middle player.', 'Two outer boards. On each, a white rook takes a black piece, which goes to the hand of the player in the middle.'],
    ['middle-2', 'Take one on the middle board and it goes to both outer players.', 'On the middle board, a black queen takes a white bishop, which appears in the hands of both outer players.'],
    ['middle-3', 'They share it, so once one of them drops it, it’s gone for the other.', 'An outer player drops the bishop on their board, and it leaves the other outer player’s hand.'],
  ],
}
export const ThreesSheet = ({ passing, onClose }: { passing: Passing; onClose: () => void }) => <Sheet title="How 3v3 works" onClose={onClose}><div class="sheet-body">
  <ol class="threes">{PICTURES[passing].map(([file, text, alt]) => <li key={file}><img src={`${import.meta.env.BASE_URL}${file}.webp`} alt={alt} width={1248} height={532} /><p>{text}</p></li>)}</ol>
</div></Sheet>

const ABOUT: Record<Variant, string> = {
  standard: '', chess960: 'The back rank is shuffled, same for both sides.', double960: 'The back rank is shuffled differently for each side.',
  nocastle: 'Kings can’t castle.', hill: 'Get your king to one of the 4 middle squares to win. Checkmate still works.', checks: 'Give 3 checks to win. Checkmate still works.',
}

const TABS = ['Clock', 'Variant', 'Pieces', 'Winning', 'Room'] as const
/** Who can get into the room, in the lobby and among the rules. */
export const Privacy = ({ listed, onChange }: { listed: boolean; onChange: (listed: boolean) => void }) => <Choices label="Who can join" value={listed} onChange={onChange} options={[{ value: false, label: 'Private' }, { value: true, label: 'Public' }]} />

/** Everything the host can set, a tab at a time, so that each fits on the screen. `onListed` is left out for those who only read. */
function RoomRules({ config, over, listed, disabled: off, onListed, onChange, onThrees }: { onThrees: () => void; config: MatchConfig; over: boolean; listed: boolean; disabled?: boolean; onListed?: (listed: boolean) => void; onChange: Change }) {
  const [tab, open] = useState<(typeof TABS)[number]>('Clock')
  const toggle = (key: 'demote' | 'dropCheck' | 'dropMate' | 'repetition' | 'grading' | 'rotate' | 'mix', name: string, help?: string, disabled = off) =>
    <Row name={name} help={help}><Switch label={name} value={config[key]} disabled={disabled} onChange={value => onChange({ [key]: value })} /></Row>
  return <>
    <div class="tabs" role="tablist" aria-label="Rules">{TABS.map(name => <button type="button" key={name} role="tab" aria-selected={tab === name} onClick={() => open(name)}>{name}</button>)}</div>
    <div class="sheet-body rules" role="tabpanel" key={tab}>
      {tab === 'Clock' && <>
        <Teams boards={config.boards} onThrees={onThrees} over={over} disabled={off} onChange={onChange} />
        <ClockPicker clock={config} disabled={off} onChange={onChange} />
      </>}
      {tab === 'Variant' && <>
        <div class="variants" role="radiogroup" aria-label="Variant">{VARIANTS.map(variant => <button type="button" key={variant} role="radio" aria-checked={config.variant === variant} disabled={off} onClick={() => onChange({ variant })}>
          <svg viewBox="0 0 40 40" aria-hidden="true"><Part name={`variant-${variant}`} /></svg>{VARIANT_NAMES[variant]}</button>)}</div>
        <p class="about-variant">{ABOUT[config.variant]}</p>
        {toggle('grading', 'Show ! and !!', 'Marks great moves on the board. Doesn’t work in King of the Hill or Three-check.', off || !canGrade(config.variant))}
        <Slider label="Delay" help="How long your clock waits before it starts running on your turn." text={seconds} steps={SECONDS} value={config.delay} disabled={off} onChange={delay => onChange({ delay })} />
      </>}
      {tab === 'Pieces' && <>
        {config.boards === 3 && <Row name="Pieces go" help="In a circle: what you take goes to the teammate on your right, and you get what the one on your left takes. To the middle: the middle player gets the pieces from both other boards, and the other two share theirs.">
          <Choices label="Pieces go" value={config.passing} disabled={off} onChange={passing => onChange({ passing })} options={[{ value: 'circle', label: 'In a circle' }, { value: 'middle', label: 'To the middle' }]} />
        </Row>}
        {toggle('dropMate', 'Drop checkmates', 'Whether you can checkmate someone by dropping a piece.', off || !config.dropCheck)}
        {toggle('dropCheck', 'Drop checks', 'Whether you can give check by dropping a piece. If this is off, you can’t checkmate that way either.')}
        <Row name="Drop pawns up to rank" help="How far up the board you can drop a pawn, counting from your side.">
          <Choices label="Highest rank for pawn drops" value={config.pawnRank} disabled={off} onChange={pawnRank => onChange({ pawnRank })} options={([4, 5, 6, 7] as const).map(rank => ({ value: rank, label: rank, name: `Rank ${rank}` }))} />
        </Row>
        {config.boards === 2 && <Row name="Pawns promote to" help="Any piece you like, or one you pick off your partner’s board, which then loses it.">
          <Choices label="Pawns promote to" value={config.promotion} disabled={off} onChange={promotion => onChange({ promotion })} options={[{ value: 'free', label: 'Any piece' }, { value: 'partner', label: 'Partner’s piece' }]} />
        </Row>}
        {toggle('demote', 'Promoted pieces turn back into pawns', 'If your queen used to be a pawn and gets captured, the other team gets a pawn. If this is off, they get a queen.')}
      </>}
      {tab === 'Winning' && <>
        <Row name="Game ends after" help={`First board: as soon as one board is over, so is the game. ${config.boards === 2 ? 'Both' : 'All'} boards: you play them all, and each one is worth a point.`}>
          <Choices label="Game ends after" value={config.ends} disabled={off} onChange={ends => onChange({ ends })} options={[{ value: 'first', label: 'First board' }, { value: 'both', label: config.boards === 2 ? 'Both boards' : 'All boards' }]} />
        </Row>
        <Row name="If a drop could block mate" help="You’re in check, and only a piece you don’t have could block it. Keep playing: you can wait for your partner to get you one. You lose: it counts as checkmate right away.">
          <Choices label="If a drop could block mate" value={config.mate} disabled={off} onChange={mate => onChange({ mate })} options={[{ value: 'wait', label: 'Keep playing' }, { value: 'now', label: 'You lose' }]} />
        </Row>
        {toggle('repetition', 'Draw by repetition', 'The game is a draw if the same position comes up 3 times on a board.')}
        <Slider label="Series" help="The same teams keep playing until one of them has won this many games." text={series} steps={[0, 2, 3, 4, 5, 7, 10]} value={config.firstTo} disabled={off} onChange={firstTo => onChange({ firstTo })} />
      </>}
      {tab === 'Room' && <>
        {onListed && <Row name="Who can join" help="Private: only people with the code or link. Public: your room is on the home page, and quick play can bring people in."><Privacy listed={listed} onChange={onListed} /></Row>}
        <Row name="Extra players" help="When there are more people than seats. Take turns: everyone gets to play. Winners stay: the losing team swaps out.">
          <Choices label="Extra players" value={config.turns} disabled={off} onChange={turns => onChange({ turns })} options={[{ value: 'even', label: 'Take turns' }, { value: 'winners', label: 'Winners stay' }]} />
        </Row>
        {toggle('mix', 'New teams each game', 'Mixes up the teams after every game, so you get a new partner. Not in a series, or when winners stay.', off || config.firstTo > 0 || config.turns === 'winners')}
        {toggle('rotate', 'Swap colours each game', 'If you had white, you get black next game.')}
        <Row name="Chat during the game" help="Who you can talk to while playing. You can always chat between games.">
          <Choices label="Chat during the game" value={config.talk} disabled={off} onChange={talk => onChange({ talk })} options={[{ value: 'all', label: 'All' }, { value: 'team', label: 'Team' }, { value: 'off', label: 'Off' }]} />
        </Row>
      </>}
    </div>
  </>
}

/** The room's clock and rules. Everyone can read them, and only the host can change them. `host` is the host's name, null for the host, and empty while nobody is. */
export function Rules({ room: { config, listed, phase }, host, onListed, onChange, onClose, onThrees }: { onThrees: () => void; room: RoomState; host: string | null; onListed: (listed: boolean) => void; onChange: Change; onClose: () => void }) {
  return <Sheet title="Rules" kind="sheet-rules" onClose={onClose}>
    {host && <p class="hint">Only {host} can change these.</p>}
    <RoomRules config={config} over={phase === 'over'} listed={listed} disabled={host !== null} onListed={host === null ? onListed : undefined} onChange={onChange} onThrees={onThrees} />
  </Sheet>
}

import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { canGrade, clockLabel, DEFAULT_CONFIG, TIME_STEPS, VARIANT_NAMES, VARIANTS, type MatchConfig, type Variant } from '../../shared/config'
import type { RoomState } from '../../shared/protocol'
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
const series = (wins: number) => (wins ? `First to ${wins}` : 'No limit')

/** Minutes and increment on sliders, with the usual clocks one tap away. */
export function ClockPicker({ clock, disabled, onChange }: { clock: Pick<MatchConfig, 'time' | 'increment' | 'delay'>; disabled?: boolean; onChange: (patch: Partial<MatchConfig>) => void }) {
  return <div class="clock-picker">
    <Slider label="Time per player" text={minutes} steps={TIME_STEPS} value={clock.time} disabled={disabled} onChange={time => onChange({ time })} />
    <Slider label="Increment per move" help="Seconds you gain after each move." text={seconds} steps={SECONDS} value={clock.increment} disabled={disabled} onChange={increment => onChange({ increment })} />
    <div class="presets">{PRESETS.map(([time, increment]) => <button type="button" key={`${time}+${increment}`} disabled={disabled}
      aria-pressed={clock.time === time && clock.increment === increment && !clock.delay} onClick={() => onChange({ time, increment, delay: 0 })}>{clockLabel({ time, increment, delay: 0 })}</button>)}</div>
  </div>
}

/** The rules that differ from the usual ones, besides the variant, in a few words. */
export function ruleSummary(config: MatchConfig): string {
  const usual = DEFAULT_CONFIG, all = config.boards === 2 ? 'Both boards' : 'All boards'
  const rules = [
    config.dropCheck ? !config.dropMate && 'No checkmate by a drop' : 'No check by a drop', config.ends === 'both' && `${all} scored`,
    config.pawnRank !== usual.pawnRank && `Pawns dropped up to rank ${config.pawnRank}`, config.mate !== usual.mate && 'Immediate checkmate',
    config.promotion !== usual.promotion && 'Promote to a partner’s piece', config.demote !== usual.demote && 'Promoted pieces stay promoted',
    !config.repetition && 'No repetition draws', config.delay > 0 && `${config.delay} sec delay`,
    config.talk === 'team' && 'Team chat only', config.talk === 'off' && 'No chat', config.firstTo > 0 && `First to ${config.firstTo}`, config.turns === 'winners' && 'Winners stay', !config.mix && !config.firstTo && config.turns !== 'winners' && 'Same teams each game',
  ].filter(rule => rule !== false)
  return rules.map((rule, i) => (i ? rule[0].toLowerCase() + rule.slice(1) : rule)).join(', ')
}

type Change = (patch: Partial<MatchConfig>) => void

/** Two or three on a team, with two or three boards. */
const Teams = ({ boards, disabled, over, onChange, onThrees }: { boards: MatchConfig['boards']; disabled?: boolean; /** A game has just ended, and its players still have their seats. */ over: boolean; onChange: Change; onThrees?: () => void }) => <Row name="Teams" help={<>In 3v3 there are three boards. What you capture goes to your teammates on the boards next to yours. {onThrees && <button type="button" onClick={onThrees}>See how</button>}{over && !disabled && ' To change this, go back to the lobby.'}</>}>
  <Choices label="Teams" value={boards} disabled={disabled || over} onChange={value => onChange({ boards: value })} options={[{ value: 2, label: '2v2' }, { value: 3, label: '3v3' }]} />
</Row>

const PICTURES = [
  ['What you take on an outer board goes to your middle player.', 'Two outer boards. On each, a white rook takes a black piece, which goes to the hand of the player in the middle.'],
  ['What the middle player takes goes to both outer players.', 'On the middle board, a black queen takes a white bishop, which appears in the hands of both outer players.'],
  ['The outer players share that hand. When one of them drops a piece, it’s gone for the other.', 'An outer player drops the bishop on their board, and it leaves the other outer player’s hand.'],
] as const
/** Where pieces go with teams of three, in pictures. */
export const Threes = () => <ol class="threes">{PICTURES.map(([text, alt], i) => <li key={text}><img src={`${import.meta.env.BASE_URL}team-${i + 1}.webp`} alt={alt} width={1248} height={532} /><p>{text}</p></li>)}</ol>
export const ThreesSheet = ({ onClose }: { onClose: () => void }) => <Sheet title="How 3v3 works" onClose={onClose}><div class="sheet-body"><Threes /></div></Sheet>

const ABOUT: Record<Variant, string> = {
  standard: '', chess960: 'The back rank is shuffled, the same for both sides.', double960: 'The back rank is shuffled for each side on its own.',
  nocastle: 'Kings can’t castle.', hill: 'Get your king to one of the four middle squares to win. Checkmate wins too.', checks: 'Give check three times to win. Checkmate wins too.',
}

const TABS = ['Clock', 'Variant', 'Pieces', 'Winning', 'Room'] as const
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
        {toggle('grading', 'Mark great moves', 'The best moves get “!” or “!!” on the board. This doesn’t work in King of the Hill or Three-check.', off || !canGrade(config.variant))}
        <Slider label="Clock delay" help="On each of your turns, your clock waits this long before it runs." text={seconds} steps={SECONDS} value={config.delay} disabled={off} onChange={delay => onChange({ delay })} />
      </>}
      {tab === 'Pieces' && <>
        {toggle('dropMate', 'Checkmate by a drop', 'A drop puts a piece from your partner on your board. When this is off, a drop can give check but not checkmate.', off || !config.dropCheck)}
        {toggle('dropCheck', 'Check by a drop', 'When this is off, a piece can’t be dropped where it gives check or checkmate.')}
        <Row name="Drop pawns up to rank" help="Counted from your side of the board.">
          <Choices label="Highest rank for pawn drops" value={config.pawnRank} disabled={off} onChange={pawnRank => onChange({ pawnRank })} options={([4, 5, 6, 7] as const).map(rank => ({ value: rank, label: rank, name: `Rank ${rank}` }))} />
        </Row>
        {config.boards === 2 && <Row name="Pawns promote to" help="With “Partner’s piece”, you choose a piece on your partner’s board, and it moves to yours.">
          <Choices label="Pawns promote to" value={config.promotion} disabled={off} onChange={promotion => onChange({ promotion })} options={[{ value: 'free', label: 'Any piece' }, { value: 'partner', label: 'Partner’s piece' }]} />
        </Row>}
        {toggle('demote', 'Promoted pieces revert to pawns', 'When a promoted piece is captured, only a pawn is passed on.')}
      </>}
      {tab === 'Winning' && <>
        <Row name="Game ends after" help={`With “First board”, a win on any board wins the game. With “${config.boards === 2 ? 'Both' : 'All'} boards”, each is played to the end and is worth a point.`}>
          <Choices label="Game ends after" value={config.ends} disabled={off} onChange={ends => onChange({ ends })} options={[{ value: 'first', label: 'First board' }, { value: 'both', label: config.boards === 2 ? 'Both boards' : 'All boards' }]} />
        </Row>
        <Row name="Checkmate" help="For a check that only a dropped piece could block. You wait for your partner to capture one, or with “Immediate” you lose unless you already have one.">
          <Choices label="Checkmate" value={config.mate} disabled={off} onChange={mate => onChange({ mate })} options={[{ value: 'wait', label: 'Wait for pieces' }, { value: 'now', label: 'Immediate' }]} />
        </Row>
        {toggle('repetition', 'Draw by repetition', 'The game is a draw when the same position comes up three times on a board.')}
        <Slider label="Series" help="The same two teams play until one has won this many games." text={series} steps={[0, 2, 3, 4, 5, 7, 10]} value={config.firstTo} disabled={off} onChange={firstTo => onChange({ firstTo })} />
      </>}
      {tab === 'Room' && <>
        {onListed && <Row name="Public" help="Anyone can join from the home page."><Switch label="Public" value={listed} onChange={onListed} /></Row>}
        <Row name="Extra players" help="Who plays the next game when there are more people than places.">
          <Choices label="Extra players" value={config.turns} disabled={off} onChange={turns => onChange({ turns })} options={[{ value: 'even', label: 'Take turns' }, { value: 'winners', label: 'Winners stay' }, { value: 'off', label: 'Watch' }]} />
        </Row>
        {toggle('mix', 'New teams each game', 'Teams stay the same during a series and when winners stay.', off || config.firstTo > 0 || config.turns === 'winners')}
        {toggle('rotate', 'Swap colours each game')}
        <Row name="Chat during play">
          <Choices label="Chat during play" value={config.talk} disabled={off} onChange={talk => onChange({ talk })} options={[{ value: 'all', label: 'All' }, { value: 'team', label: 'Team' }, { value: 'off', label: 'Off' }]} />
        </Row>
      </>}
    </div>
  </>
}

/** The room's clock and rules. Everyone can read them, and only the host can change them. `host` is the host's name, null for the host, and empty while nobody is. */
export function Rules({ room: { config, listed, phase }, host, onListed, onChange, onClose, onThrees }: { onThrees: () => void; room: RoomState; host: string | null; onListed: (listed: boolean) => void; onChange: Change; onClose: () => void }) {
  return <Sheet title="Room rules" kind="sheet-rules" onClose={onClose}>
    {host && <p class="hint">{host} is the host and sets these.</p>}
    <RoomRules config={config} over={phase === 'over'} listed={listed} disabled={host !== null} onListed={host === null ? onListed : undefined} onChange={onChange} onThrees={onThrees} />
  </Sheet>
}

import { signal } from '@preact/signals'
import { useState } from 'preact/hooks'
import type { Role } from '../../shared/board'
import { play } from '../audio/sound'
import { BOARD_COLORS, pieceUrl } from '../board/theme'
import { BOARDS, change, PIECE_SETS, settings, type BoardTheme, type PieceSet, type Settings } from '../settings'
import { Choices, Icon, Sheet, Switch } from './parts'
import { Row } from './Rules'

export const settingsOpen = signal(false)

export const SettingsButton = () => <button type="button" class="icon-button round" aria-label="Settings" onClick={() => { settingsOpen.value = true }}><Icon name="settings" /></button>

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

function Toggle({ of, name, help }: { of: Flag; name: string; help?: string }) {
  return <Row name={name} help={help}><Switch label={name} value={settings.value[of]} onChange={value => change({ [of]: value })} /></Row>
}

const BOARD_NAMES: Record<BoardTheme, string> = { yellow: 'Yellow', brown: 'Brown', blue: 'Blue', green: 'Green', purple: 'Purple', grey: 'Grey', wood: 'Wood', maple: 'Maple', marble: 'Marble' }
const PIECE_SET_NAMES: Record<PieceSet, string> = { cburnett: 'Cburnett', merida: 'Merida', chessnut: 'Chessnut', mpchess: 'MPChess', fantasy: 'Fantasy', rhosgfx: 'RhosGFX' }

/** A board's squares, two to a side of the element unless told otherwise. */
const squares = (board: BoardTheme, across = 2) => {
  const { light, dark, image } = BOARD_COLORS[board]
  return image ? { backgroundImage: `url(${import.meta.env.BASE_URL}${image.slice(1)})`, backgroundSize: `${800 / across}%` } : { background: `conic-gradient(${dark} 25%, ${light} 0 50%, ${dark} 0 75%, ${light} 0) 0 0/${200 / across}% auto`, backgroundSize: across === 2 ? '100% 100%' : `${200 / across}% 100%` }
}

const ROLES: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn']

const TABS = [{ value: 'board', label: 'Board' }, { value: 'pieces', label: 'Pieces' }, { value: 'game', label: 'Game' }, { value: 'sound', label: 'Effects' }] as const

export function SettingsPanel() {
  const [tab, open] = useState<(typeof TABS)[number]['value']>('board')
  return <Sheet title="Your settings" kind="sheet-settings" onClose={() => { settingsOpen.value = false }}>
    <div class="tabs" role="tablist" aria-label="Settings">{TABS.map(({ value, label }) => <button type="button" key={value} role="tab" aria-selected={tab === value} onClick={() => open(value)}>{label}</button>)}</div>
    <div class="sheet-body" role="tabpanel" key={tab}>{tab === 'board' ? <Board /> : tab === 'pieces' ? <Pieces /> : tab === 'game' ? <Game /> : <Effects />}</div>
  </Sheet>
}

const Preview = () => {
  const { board, pieces } = settings.value
  return     <div class="preview" style={squares(board, 6)} aria-hidden="true">{(['black', 'white'] as const).flatMap(color => ROLES.map(role => <img key={color + role} src={pieceUrl(pieces, color, role)} alt="" />))}</div>
}

function Board() {
  const { board } = settings.value
  return <>
    <Preview />
    <div class="samples" role="radiogroup" aria-label="Board">{BOARDS.map(id => <button type="button" key={id} role="radio" aria-checked={board === id} onClick={() => change({ board: id })}>
      <i style={squares(id)} /><span>{BOARD_NAMES[id]}</span></button>)}</div>
    <Toggle of="coordinates" name="Coordinates" />
    <Toggle of="lastMove" name="Highlight last move" />
    <Toggle of="dests" name="Show legal moves" />
  </>
}

function Pieces() {
  const { board, pieces, moveBy } = settings.value
  return <>
    <Preview />
    <div class="samples wide" role="radiogroup" aria-label="Pieces">{PIECE_SETS.map(id => <button type="button" key={id} role="radio" aria-checked={pieces === id} onClick={() => change({ pieces: id })}>
      <i style={squares(board)}><img src={pieceUrl(id, 'white', 'knight')} alt="" /><img src={pieceUrl(id, 'black', 'queen')} alt="" /></i><span>{PIECE_SET_NAMES[id]}</span></button>)}</div>
    <Row name="Move pieces by"><Choices label="Move pieces by" value={moveBy} onChange={next => change({ moveBy: next })} options={[{ value: 'both', label: 'Either' }, { value: 'drag', label: 'Dragging' }, { value: 'tap', label: 'Tapping' }]} /></Row>
    <Toggle of="magnify" name="Enlarge dragged pieces" help="A piece gets bigger under your finger, so that you can see it." />
  </>
}

const Game = () => <>
  <Toggle of="premove" name="Premoves" help="Choose your next move during your opponent’s turn. It is played as soon as it is your turn." />
  <Toggle of="autoQueen" name="Always promote to a queen" />
  <Toggle of="confirmResign" name="Confirm resignation" />
  <Toggle of="bubbles" name="Messages over boards" help="What people write shows for a moment over their board." />
  <Toggle of="grades" name="Mark great moves" help="Shows “!” and “!!” when the engine rates a move highly. The host can turn this off for the whole room." />
  <p class="credits"><a href="https://github.com/aoyun2/bughaus" target="_blank" rel="noopener">Source code and credits</a></p>
</>

function Effects() {
  const { volume, effects, speed } = settings.value
  return <>
    <Row name="Volume"><input type="range" min="0" max="1" step=".05" value={volume} style={{ '--level': volume }} aria-label="Volume"
      onInput={event => change({ volume: Number(event.currentTarget.value) })} onChange={() => play('move')} /></Row>
    <Toggle of="lowTime" name="Low time warning" help="A sound when your clock is almost out." />
    <Row name="Animations" help="What plays on the board for great moves, checks and checkmate.">
      <Choices label="Animations" value={effects} onChange={next => change({ effects: next })} options={[{ value: 'full', label: 'All' }, { value: 'subtle', label: 'Fewer' }, { value: 'off', label: 'Off' }]} /></Row>
    <Row name="Piece speed"><Choices label="Piece speed" value={speed} onChange={next => change({ speed: next })} options={[{ value: 0, label: 'Instant' }, { value: 80, label: 'Fast' }, { value: 130, label: 'Normal' }, { value: 220, label: 'Slow' }]} /></Row>
    {matchMedia('(hover: hover)').matches && <Toggle of="sway" name="Tilt boards with the mouse" />}
    {'vibrate' in navigator && <Toggle of="haptics" name="Vibration" />}
  </>
}

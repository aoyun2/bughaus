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

function Toggle({ of, name, note }: { of: Flag; name: string; note?: string }) {
  return <Row name={name} note={note}><Switch label={name} value={settings.value[of]} onChange={value => change({ [of]: value })} /></Row>
}

const BOARD_NAMES: Record<BoardTheme, string> = { ink: 'Ink', brown: 'Brown', blue: 'Blue', green: 'Green', purple: 'Purple', grey: 'Grey', wood: 'Wood', maple: 'Maple', marble: 'Marble' }
const PIECE_SET_NAMES: Record<PieceSet, string> = { ink: 'Ink', cburnett: 'Cburnett', merida: 'Merida', chessnut: 'Chessnut', mpchess: 'MPChess', fantasy: 'Fantasy', rhosgfx: 'RhosGFX' }

/** A board's squares, two to a side of the element unless told otherwise. */
const squares = (board: BoardTheme, across = 2) => {
  const { light, dark, image } = BOARD_COLORS[board]
  return image ? { backgroundImage: `url(${import.meta.env.BASE_URL}${image.slice(1)})`, backgroundSize: `${800 / across}%` } : { background: `conic-gradient(${dark} 25%, ${light} 0 50%, ${dark} 0 75%, ${light} 0) 0 0/${200 / across}% auto`, backgroundSize: across === 2 ? '100% 100%' : `${200 / across}% 100%` }
}

const ROLES: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn']

const TABS = [{ value: 'look', label: 'Board' }, { value: 'play', label: 'Game' }, { value: 'sound', label: 'Sound and motion' }] as const

export function SettingsPanel() {
  const [tab, open] = useState<(typeof TABS)[number]['value']>('look')
  return <Sheet title="Settings" kind="sheet-settings" onClose={() => { settingsOpen.value = false }}>
    <div class="tabs" role="tablist" aria-label="Settings">{TABS.map(({ value, label }) => <button type="button" key={value} role="tab" aria-selected={tab === value} onClick={() => open(value)}>{label}</button>)}</div>
    <div class="sheet-body" role="tabpanel" key={tab}>{tab === 'look' ? <Look /> : tab === 'play' ? <Game /> : <Sound />}</div>
  </Sheet>
}

function Look() {
  const { board, pieces } = settings.value
  return <>
    <div class="preview" style={squares(board, 6)} aria-hidden="true">{(['black', 'white'] as const).flatMap(color => ROLES.map(role => <img key={color + role} src={pieceUrl(pieces, color, role)} alt="" />))}</div>
    <div class="samples" role="radiogroup" aria-label="Board">{BOARDS.map(id => <button type="button" key={id} role="radio" aria-checked={board === id} onClick={() => change({ board: id })}>
      <i style={squares(id)} /><span>{BOARD_NAMES[id]}</span></button>)}</div>
    <div class="samples wide" role="radiogroup" aria-label="Pieces">{PIECE_SETS.map(id => <button type="button" key={id} role="radio" aria-checked={pieces === id} onClick={() => change({ pieces: id })}>
      <i style={squares(board)}><img src={pieceUrl(id, 'white', 'knight')} alt="" /><img src={pieceUrl(id, 'black', 'queen')} alt="" /></i><span>{PIECE_SET_NAMES[id]}</span></button>)}</div>
    <Toggle of="coordinates" name="Coordinates" />
    <Toggle of="lastMove" name="Highlight last move" />
    <Toggle of="dests" name="Show legal moves" />
  </>
}

function Game() {
  const { moveBy } = settings.value
  return <>
    <Row name="Move pieces by"><Choices label="Move pieces by" value={moveBy} onChange={next => change({ moveBy: next })} options={[{ value: 'both', label: 'Either' }, { value: 'drag', label: 'Dragging' }, { value: 'tap', label: 'Tapping' }]} /></Row>
    <Toggle of="premove" name="Premoves" note="Choose a move during your opponent’s turn" />
    <Toggle of="autoQueen" name="Always promote to a queen" />
    <Toggle of="confirmResign" name="Confirm resignation" />
    <Toggle of="magnify" name="Enlarge dragged pieces" />
    <Toggle of="bubbles" name="Messages over boards" />
    <Toggle of="grades" name="Mark great moves" />
  </>
}

function Sound() {
  const { volume, effects, speed } = settings.value
  return <>
    <Row name="Volume"><input type="range" min="0" max="1" step=".05" value={volume} style={{ '--level': volume }} aria-label="Volume"
      onInput={event => change({ volume: Number(event.currentTarget.value) })} onChange={() => play('move')} /></Row>
    <Toggle of="lowTime" name="Low time warning" />
    <Row name="Effects">
      <Choices label="Effects" value={effects} onChange={next => change({ effects: next })} options={[{ value: 'full', label: 'All' }, { value: 'subtle', label: 'Fewer' }, { value: 'off', label: 'Off' }]} /></Row>
    <Row name="Piece speed"><Choices label="Piece speed" value={speed} onChange={next => change({ speed: next })} options={[{ value: 0, label: 'Instant' }, { value: 80, label: 'Fast' }, { value: 130, label: 'Normal' }, { value: 220, label: 'Slow' }]} /></Row>
    <Toggle of="sway" name="Move boards with the mouse" />
    {'vibrate' in navigator && <Toggle of="haptics" name="Vibration" />}
    <p class="credits"><a href="https://github.com/aoyun2/bughaus" target="_blank" rel="noopener">Source code and credits</a></p>
  </>
}

import { signal } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { play } from '../audio/sound'
import { BOARD_COLORS, pieceUrl } from '../board/theme'
import { BOARDS, change, PIECE_SETS, settings, type Settings } from '../settings'
import { Choices, Icon, Sheet, Switch } from './parts'

export const settingsOpen = signal(false)

export const SettingsButton = () => <button type="button" class="icon-button round" aria-label="Settings" onClick={() => { settingsOpen.value = true }}><Icon name="settings" /></button>

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

const Row = ({ name, note, children }: { name: string; note?: string; children: ComponentChildren }) => <div class="rule"><div><b>{name}</b>{note && <small>{note}</small>}</div>{children}</div>

function Toggle({ of, name, note }: { of: Flag; name: string; note?: string }) {
  return <Row name={name} note={note}><Switch label={name} value={settings.value[of]} onChange={value => change({ [of]: value })} /></Row>
}

export function SettingsPanel() {
  const s = settings.value, close = () => { settingsOpen.value = false }
  return <Sheet title="Settings" kind="sheet-settings" onClose={close}>
    <div class="sheet-body">
      <Row name="Sound"><input type="range" min="0" max="1" step=".05" value={s.volume} style={{ '--level': s.volume }} aria-label="Sound volume"
        onInput={event => change({ volume: Number(event.currentTarget.value) })} onChange={() => play('move')} /></Row>
      <Row name="Effects" note={{ full: 'All animations', subtle: 'Marks on the board only', off: 'No animations' }[s.effects]}>
        <Choices label="Effects" value={s.effects} onChange={effects => change({ effects })} options={[{ value: 'full', label: 'Full' }, { value: 'subtle', label: 'Subtle' }, { value: 'off', label: 'Off' }]} />
      </Row>
      <Toggle of="grades" name="Mark great moves" note="The engine runs on your device" />

      <h3>Board</h3>
      <div class="swatches" role="radiogroup" aria-label="Board">{BOARDS.map(board => {
        const { light, dark, image } = BOARD_COLORS[board]
        return <button type="button" key={board} role="radio" aria-checked={s.board === board} aria-label={`${board} board`} onClick={() => change({ board })}
          style={image ? { backgroundImage: `url(${import.meta.env.BASE_URL}${image.slice(1)})`, backgroundSize: '400%' } : { background: `conic-gradient(${dark} 25%, ${light} 0 50%, ${dark} 0 75%, ${light} 0)` }} />
      })}</div>
      <h3>Pieces</h3>
      <div class="swatches pieces" role="radiogroup" aria-label="Pieces">{PIECE_SETS.map(set =>
        <button type="button" key={set} role="radio" aria-checked={s.pieces === set} aria-label={`${set} pieces`} onClick={() => change({ pieces: set })}><img src={pieceUrl(set, 'white', 'knight')} alt="" /></button>)}</div>

      <h3>Play</h3>
      <Row name="Move by"><Choices label="Move by" value={s.moveBy} onChange={moveBy => change({ moveBy })} options={[{ value: 'both', label: 'Both' }, { value: 'drag', label: 'Drag' }, { value: 'tap', label: 'Tap' }]} /></Row>
      <Row name="Piece speed"><Choices label="Piece speed" value={s.speed} onChange={speed => change({ speed })} options={[{ value: 0, label: 'None' }, { value: 100, label: 'Fast' }, { value: 180, label: 'Normal' }, { value: 280, label: 'Slow' }]} /></Row>
      <Toggle of="premove" name="Premoves" note="Choose a move during your opponent’s turn" />
      <Toggle of="autoQueen" name="Always promote to a queen" />
      <Toggle of="confirmResign" name="Confirm resignation" />
      <Toggle of="dests" name="Show legal moves" />
      <Toggle of="lastMove" name="Show the last move" />
      <Toggle of="coordinates" name="Coordinates" />
      <Toggle of="magnify" name="Enlarge pieces while dragging" />
      <Toggle of="bubbles" name="Chat bubbles" />
      <Toggle of="lowTime" name="Low time warning" />
      <Toggle of="sway" name="Tilt boards with the mouse" />
      {'vibrate' in navigator && <Toggle of="haptics" name="Vibration" />}
      <p class="credits"><a href="https://github.com/aoyun2/bughaus" target="_blank" rel="noopener">Source and credits</a></p>
    </div>
  </Sheet>
}

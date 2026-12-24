import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import type { Color, Role } from '../../shared/board'
import { pieceUrl } from '../board/theme'
import { settings } from '../settings'

/** Two bishops' mitres that are also leaves: a pair of partners. */
export function Mark() {
  const leaf = 'M30 0C8 22 0 40 4 58c3 12 12 20 26 22 14-2 23-10 26-22 2-8 2-15-.5-23L36 55l-7-7 22-22C46 17 39 8 30 0z'
  return <svg class="mark" viewBox="0 0 104 82" aria-hidden="true"><path d={leaf} fill="currentColor" /><path d={leaf} transform="translate(60 18) scale(.77)" fill="var(--amber)" /></svg>
}

export const PieceIcon = ({ color, role }: { color: Color; role: Role }) =>
  <img class="piece-icon" src={pieceUrl(settings.value.pieces, color, role)} alt="" draggable={false} />

export function IconButton({ label, children, ...rest }: { label: string } & JSX.IntrinsicElements['button']) {
  return <button type="button" class="icon-button" aria-label={label} title={label} {...rest}>{children}</button>
}

/** A row of choices with one selected. */
export function Choices<T extends string | number | boolean>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: { value: T; label: ComponentChildren; name?: string }[]; onChange: (value: T) => void; disabled?: boolean
}) {
  return <div class="choices" role="radiogroup" aria-label={label}>
    {options.map(option => <button key={String(option.value)} type="button" role="radio" aria-checked={option.value === value} aria-label={option.name}
      disabled={disabled} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>
}

export function Switch({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <button type="button" class="switch" role="switch" aria-checked={value} aria-label={label} disabled={disabled} onClick={() => onChange(!value)}><i /></button>
}

/** A panel over the page. Escape and a click outside close it. */
export function Sheet({ label, onClose, children, kind = '' }: { label: string; onClose: () => void; children: ComponentChildren; kind?: string }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    addEventListener('keydown', key, true)
    return () => { removeEventListener('keydown', key, true); before?.focus?.() }
  }, [])
  return <div class={`sheet-backdrop ${kind}`} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={panel}>{children}</div>
  </div>
}

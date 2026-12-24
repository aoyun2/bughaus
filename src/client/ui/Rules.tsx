import { ChevronDown, Minus, Plus } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { clockLabel, TIME_STEPS, type MatchConfig } from '../../shared/config'
import { Choices, Switch } from './parts'

const PRESETS = [[60, 0], [120, 0], [180, 0], [300, 0], [180, 2], [600, 0]] as const

function Row({ name, note, children }: { name: string; note?: string; children: ComponentChildren }) {
  return <div class="rule"><div><b>{name}</b>{note && <small>{note}</small>}</div>{children}</div>
}

function Stepper({ label, value, text, onStep, disabled }: { label: string; value: number; text: string; onStep: (by: -1 | 1) => void; disabled: boolean }) {
  return <div class="stepper" role="group" aria-label={label}>
    <button type="button" aria-label={`Less: ${label}`} disabled={disabled} onClick={() => onStep(-1)}><Minus /></button>
    <output data-value={value}>{text}</output>
    <button type="button" aria-label={`More: ${label}`} disabled={disabled} onClick={() => onStep(1)}><Plus /></button>
  </div>
}

const seconds = (time: number) => (time < 60 ? `${time} s` : Number.isInteger(time / 60) ? `${time / 60} min` : `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`)

/** The room's rules. Everyone can read them; only the host can change them. */
export function Rules({ config, editable, onChange }: { config: MatchConfig; editable: boolean; onChange: (patch: Partial<MatchConfig>) => void }) {
  const [open, setOpen] = useState(false), off = !editable
  const step = (by: -1 | 1) => {
    const at = TIME_STEPS.findIndex(t => t >= config.time), next = TIME_STEPS[Math.max(0, Math.min(TIME_STEPS.length - 1, (at < 0 ? TIME_STEPS.length - 1 : at) + by))]
    onChange({ time: next })
  }
  const nudge = (key: 'increment' | 'delay', by: -1 | 1) => onChange({ [key]: Math.max(0, Math.min(30, config[key] + by)) })
  const toggle = (key: 'demote' | 'dropCheck' | 'dropMate' | 'repetition' | 'grading' | 'rotate', name: string, note?: string) =>
    <Row name={name} note={note}><Switch label={name} value={config[key]} disabled={off} onChange={value => onChange({ [key]: value })} /></Row>

  return <section class="rules">
    <div class="presets" role="radiogroup" aria-label="Time control">
      {PRESETS.map(([time, increment]) => {
        const on = config.time === time && config.increment === increment && !config.delay
        return <button type="button" role="radio" aria-checked={on} disabled={off} key={`${time}+${increment}`} onClick={() => onChange({ time, increment, delay: 0 })}>{clockLabel({ time, increment, delay: 0 })}</button>
      })}
    </div>
    <button type="button" class="disclose" aria-expanded={open} onClick={() => setOpen(!open)}>All rules<ChevronDown /></button>
    {open && <div class="rule-list">
      <Row name="Time each"><Stepper label="Time each" value={config.time} text={seconds(config.time)} onStep={step} disabled={off} /></Row>
      <Row name="Increment" note="Added after every move"><Stepper label="Increment" value={config.increment} text={`${config.increment} s`} onStep={by => nudge('increment', by)} disabled={off} /></Row>
      <Row name="Delay" note="Before the clock starts each turn"><Stepper label="Delay" value={config.delay} text={`${config.delay} s`} onStep={by => nudge('delay', by)} disabled={off} /></Row>
      <Row name="Start" note={config.start === 'chess960' ? 'Same shuffled back rank on both boards' : undefined}>
        <Choices label="Start" value={config.start} disabled={off} onChange={start => onChange({ start })} options={[{ value: 'standard', label: 'Standard' }, { value: 'chess960', label: '960' }]} />
      </Row>
      <Row name="Match ends" note={config.ends === 'both' ? 'One point for each board' : 'The first result decides it'}>
        <Choices label="Match ends" value={config.ends} disabled={off} onChange={ends => onChange({ ends })} options={[{ value: 'first', label: 'One board' }, { value: 'both', label: 'Both boards' }]} />
      </Row>
      <Row name="Mate" note={config.mate === 'wait' ? 'Not mate if a dropped piece could block' : 'Only pieces already in reserve can block'}>
        <Choices label="Mate" value={config.mate} disabled={off} onChange={mate => onChange({ mate })} options={[{ value: 'wait', label: 'Wait' }, { value: 'now', label: 'At once' }]} />
      </Row>
      <Row name="Promotion" note={config.promotion === 'partner' ? "Takes the piece from your partner's board" : undefined}>
        <Choices label="Promotion" value={config.promotion} disabled={off} onChange={promotion => onChange({ promotion })} options={[{ value: 'free', label: 'Any piece' }, { value: 'partner', label: 'Partner' }]} />
      </Row>
      {toggle('demote', 'Promoted pieces revert', 'Captured, they arrive as pawns')}
      <Row name="Pawn drops up to" note="Counted from your side">
        <Choices label="Highest rank for pawn drops" value={config.pawnRank} disabled={off} onChange={pawnRank => onChange({ pawnRank })} options={([4, 5, 6, 7] as const).map(rank => ({ value: rank, label: rank, name: `Rank ${rank}` }))} />
      </Row>
      {toggle('dropCheck', 'Drop with check')}
      {toggle('dropMate', 'Drop with mate')}
      {toggle('repetition', 'Draw by repetition', 'Same position three times on a board')}
      <Row name="Talk during play">
        <Choices label="Talk during play" value={config.talk} disabled={off} onChange={talk => onChange({ talk })} options={[{ value: 'all', label: 'All' }, { value: 'team', label: 'Team' }, { value: 'off', label: 'Off' }]} />
      </Row>
      {toggle('grading', 'Mark great moves', 'Rated by an engine after each move')}
      <Row name="Series"><Stepper label="Wins needed" value={config.firstTo} text={config.firstTo ? `First to ${config.firstTo}` : 'Open'} onStep={by => onChange({ firstTo: Math.max(0, Math.min(10, config.firstTo + by)) })} disabled={off} /></Row>
      {toggle('rotate', 'Swap colours each game')}
    </div>}
  </section>
}

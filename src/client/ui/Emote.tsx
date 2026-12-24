import type { ComponentChildren } from 'preact'
import type { Emote } from '../../shared/protocol'
import { Critter, FLOOR, LOOKS, Move, Part, parts, Tears, type Point } from './Critter'

const FOOT: Point = [22.5, FLOOR]
/** Shown as the opponent where there is none, as in the list of emotes. */
const NOBODY = 1040

/** Puts a character somewhere else in the scene, at another size, with its foot at `x`, `y`. */
const At = ({ x, y = 43, size, children }: { x: number; y?: number; size: number; children: ComponentChildren }) => <g transform={`translate(${x - 22.5 * size} ${y - FLOOR * size}) scale(${size})`}>{children}</g>

/**
 * Each emote is a small drawing on white paper with one idea in it. It repeats, and is acted by the piece of whoever sends it, or
 * by their opponent's.
 */
const EMOTE_ART: Record<Emote, { label: string; art: (me: number, them: number) => ComponentChildren }> = {
  // The opponent is a child in tears.
  son: { label: 'Son', art: (me, them) => <><At x={14} size={1.02}><Move at={FOOT} as="stomp"><Critter face={me} look={LOOKS.smug} /></Move></At>
    <At x={38.5} size={.56}><Move at={FOOT} as="bounce"><Critter face={them} look={LOOKS.bawling}><Tears /></Critter></Move></At><Move at={[37, 3]} as="puff"><Part name="SON" x={36.5} y={-3} size={.78} /></Move></> },
  // The opponent, circled in red.
  who: { label: 'Who is he', art: (_, them) => <><At x={22.5} size={.72}><Critter face={them} look={LOOKS.blank} /></At>
    <Move at={[22.5, 27]} as="shiver"><Part name="ring" x={22.5} y={28.5} /></Move><Part name="WHO?" x={22.5} y={-6} size={.9} /></> },
  // Two numbers go up and down in turn.
  sixseven: { label: 'Six seven', art: me => <><At x={22.5} size={.76}><Move at={FOOT} as="rock"><Critter face={me} look={LOOKS.amazed} /></Move></At>
    <g class="six"><Part name="6" x={3.5} y={9} size={1.35} /></g><g class="seven"><Part name="7" x={41} y={9} size={1.35} /></g></> },
  // Sunglasses drop onto the face.
  ez: { label: 'Easy', art: me => {
    const { x, y, size } = parts(me).at
    return <><At x={22.5} size={.94}><Move at={FOOT} as="cool"><Critter face={me} look={LOOKS.calm} /><g transform={`translate(${x} ${y}) scale(${size})`}><g class="shades"><Part name="shades" y={-2.2} /></g></g></Move></At><Part name="EZ" x={41} y={-5} size={.7} /></>
  } },
  // An L is written over the opponent.
  loss: { label: 'Loser', art: (_, them) => <><At x={23} size={.98}><Move at={FOOT} as="smacked"><Critter face={them} look={LOOKS.bawling} /></Move></At><Move at={[22.5, 18]} as="letter"><Part name="L" x={9} y={-3} /></Move></> },
  // In a black pot, over a fire.
  cooked: { label: 'Cooked', art: (_, them) => <><g transform={`translate(0 ${8 - parts(them).at.y * .86})`}><g transform="translate(3.2 0) scale(.86)"><Move at={[22.5, 20]} as="sizzle"><Critter face={them} look={LOOKS.scared} /></Move></g></g>
    <Part name="pot" x={22.5} y={17.5} size={.98} /><Move at={[22.5, 45]} as="flame"><Part name="flames" x={22.5} y={38} size={.95} /></Move></> },
  // A red sign on a stick.
  skill: { label: 'Skill issue', art: me => <><At x={14} size={.74}><Critter face={me} look={LOOKS.smug} /></At><Move at={[37, 45]} as="wave"><Part name="sign" x={22.5} y={3} size={.98} /></Move></> },
  // The view closes in on a tired look.
  bruh: { label: 'Bruh', art: me => {
    const { x, y, size } = parts(me).at, scale = 2.1 / size
    return <g transform={`translate(${22.5 - x * scale} ${18 - y * scale}) scale(${scale})`}><Move at={[x, y]} as="zoom"><Critter face={me} look={LOOKS.tired} /></Move></g>
  } },
  // It shakes its head.
  nah: { label: 'Nah', art: me => <><At x={22.5} size={.86}><g class="shake"><Critter face={me} look={LOOKS.no} /></g></At><Part name="NAH" x={22.5} y={-6.5} size={.86} /></> },
  // It laughs so hard that it falls on its side.
  laugh: { label: 'Laughing at you', art: me => <><g transform="translate(-1 8) rotate(-24 22.5 28) scale(.94)"><Move at={[22.5, 30]} as="roll"><Critter face={me} look={LOOKS.laughing} /></Move></g><Move at={[22.5, 0]} as="puff"><Part name="HAHA" x={22.5} y={-6.5} size={.84} /></Move></> },
  // The opponent with a red nose and red hair.
  clown: { label: 'Clown', art: (_, them) => {
    const { x, y, size } = parts(them).at, wide = 11.5 * size
    return <At x={22.5} size={.96}><Move at={FOOT} as="rock"><Part name="hairpuff" x={x - wide} y={y - 3} /><g transform={`translate(${2 * x} 0) scale(-1 1)`}><Part name="hairpuff" x={x - wide} y={y - 3} /></g>
      <Critter face={them} look={LOOKS.silly}><Part name="nose" x={parts(them).side ? -11 : 1} y={parts(them).side ? 6 : 2} size={.95} /></Critter></Move></At>
  } },
  // One of them falls over, as a king does to resign.
  gg: { label: 'Good game', art: (me, them) => <><At x={9.5} size={.64}><Move at={FOOT} as="hop"><Critter face={me} look={LOOKS.kind} /></Move></At>
    <At x={27} size={.64}><Move at={[34, FLOOR]} as="tip"><Critter face={them} look={LOOKS.out} /></Move></At><Part name="GG" x={22.5} y={-5} size={1.05} /></> },
}

export const emoteLabel = (emote: Emote) => EMOTE_ART[emote]?.label ?? ''

export function EmoteIcon({ emote, face, other = NOBODY }: { emote: Emote; face: number; other?: number }) {
  const drawn = EMOTE_ART[emote]
  // A room opened before the emotes changed may still hold a name that is gone.
  return drawn ? <svg class={`emote emote-${emote}`} viewBox="-5 -9.5 55 55" role="img" aria-label={drawn.label}>{drawn.art(face, other)}</svg> : null
}

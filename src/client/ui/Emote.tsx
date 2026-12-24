import type { ComponentChildren } from 'preact'
import type { Emote } from '../../shared/protocol'
import { Critter, FLOOR, LOOKS, Move, Part, parts, Tears, type Look, type Point } from './Critter'

const FOOT: Point = [22.5, FLOOR]
/** Shown as the opponent where there is none, as in the list of emotes. */
const NOBODY = 1040

/** Puts a character somewhere in the picture, at another size, with its foot at `x`, `y`. */
const At = ({ x, y = 46, size, children }: { x: number; y?: number; size: number; children: ComponentChildren }) => <g transform={`translate(${x - 22.5 * size} ${y - FLOOR * size}) scale(${size})`}>{children}</g>

/** A face that fills the picture. `as` is how it moves. `children` are drawn in the space of the face. */
function Face({ of, look, as, y = 19, children }: { of: number; look: Look; as: string; y?: number; children?: ComponentChildren }) {
  const { at, side, flip } = parts(of), scale = (side ? 1.3 : 1.72) / at.size, x = side ? (flip ? 21 : 29) : 25
  return <Move at={[25, 25]} as={as}><g transform={`translate(${x - at.x * scale} ${y - at.y * scale}) scale(${scale})`}><Critter face={of} look={look}>{children}</Critter></g></Move>
}

/** The words of a meme, white with a black edge. */
const Caption = ({ children, x = 25, y = 46, size = 9 }: { children: string; x?: number; y?: number; size?: number }) =>
  <text transform={`translate(${x} ${y}) scale(${size})`} stroke-width=".24">{children}</text>

/** Each emote is a meme acted by the piece of whoever sends it, or by their opponent's. */
const EMOTE_ART: Record<Emote, { label: string; art: (me: number, them: number) => ComponentChildren }> = {
  son: { label: 'Son', art: me => <><Face of={me} look={LOOKS.hurt} as="closer">{parts(me).side ? <g class="tears"><Part name="tear" x={-1} y={6} /></g> : <g transform="translate(0 2.6) scale(1 .9)"><Tears /></g>}</Face><Caption size={15} y={45.5}>son</Caption></> },
  // The opponent looks in through a window.
  who: { label: 'Who is he', art: (_, them) => <><Move at={[25, 21]} as="closer"><rect x="8" y="6" width="34" height="37" fill="#fcbf1a" /><At x={25} y={28 + (FLOOR - parts(them).at.y) * .82} size={.82}><Critter face={them} look={LOOKS.blank} /></At><Part name="window" /></Move><Caption size={8.8}>who is he?</Caption></> },
  sixseven: { label: 'Six seven', art: me => <><At x={25} y={47} size={1}><Move at={FOOT} as="rock"><Critter face={me} look={LOOKS.amazed} /></Move></At><g class="six"><Caption x={8} y={31} size={22}>6</Caption></g><g class="seven"><Caption x={42} y={31} size={22}>7</Caption></g></> },
  sideeye: { label: 'Side eye', art: me => <Face of={me} look={LOOKS.judging} as="turn" y={23} /> },
  deceive: { label: 'Why would I deceive you', art: me => <><Face of={me} look={LOOKS.lying} as="nod" y={16} /><Caption size={6.8} y={39.5}>why would i</Caption><Caption size={6.8} y={46.6}>deceive you?</Caption></> },
  haw: { label: 'He he he haw', art: me => <><Face of={me} look={LOOKS.haw} as="rear" y={18} /><Caption size={7}>he he he haw</Caption></> },
  holding: { label: 'Trying not to laugh', art: me => <Face of={me} look={LOOKS.holding} as="shake" y={22} /> },
  happy: { label: "I'm so happy", art: me => <><Face of={me} look={LOOKS.fine} as="twitch" y={17} /><Caption size={7.4}>i'm so happy</Caption></> },
  // In a black pot, over a fire.
  cooked: { label: 'Cooked', art: (_, them) => <><g transform={`translate(${25 - 22.5 * .8} ${8.5 - parts(them).at.y * .8})`}><g transform="scale(.8)"><Move at={[22.5, 20]} as="sizzle"><Critter face={them} look={LOOKS.scared} /></Move></g></g>
    <Part name="pot" x={25} y={15} size={.86} /><Move at={[25, 41]} as="flame"><Part name="flames" x={25} y={33} size={.8} /></Move><Caption size={9.6}>cooked</Caption></> },
  skill: { label: 'Skill issue', art: me => <><Face of={me} look={LOOKS.smug} as="closer" y={18} /><Caption size={9.6}>skill issue</Caption></> },
  // Sunglasses drop onto the face.
  ez: { label: 'Easy', art: me => <><Face of={me} look={LOOKS.calm} as="cool"><g class="shades"><Part name="shades" y={-2.2} /></g></Face><Caption size={15} y={45.5}>ez</Caption></> },
  // One of them falls over, as a king does to resign.
  gg: { label: 'Good game', art: (me, them) => <><At x={11.5} y={33} size={.6}><Move at={FOOT} as="hop"><Critter face={me} look={LOOKS.kind} /></Move></At>
    <At x={20} y={33} size={.6}><Move at={[34, FLOOR]} as="tip"><Critter face={them} look={LOOKS.out} /></Move></At><Caption size={13} y={45.5}>gg</Caption></> },
}

export const emoteLabel = (emote: Emote) => EMOTE_ART[emote]?.label ?? ''

export function EmoteIcon({ emote, face, other = NOBODY }: { emote: Emote; face: number; other?: number }) {
  const drawn = EMOTE_ART[emote]
  // A room opened before the emotes changed may still hold a name that is gone.
  return drawn ? <svg class={`emote emote-${emote}`} viewBox="0 0 50 50" role="img" aria-label={drawn.label}>{drawn.art(face, other)}</svg> : null
}

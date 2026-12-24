import type { ComponentChildren } from 'preact'
import type { Emote } from '../../shared/protocol'
import { Critter, FLOOR, LOOKS, Move, Part, parts, type Look, type Point } from './Critter'

const FOOT: Point = [22.5, FLOOR]
/** Shown as the opponent where there is none, as in the list of emotes. */
const NOBODY = 1040

/** Puts a character somewhere in the picture, at another size, with its foot at `x`, `y`. */
const At = ({ x, y = 46, size, children }: { x: number; y?: number; size: number; children: ComponentChildren }) => <g transform={`translate(${x - 22.5 * size} ${y - FLOOR * size}) scale(${size})`}>{children}</g>

/** A face that fills the picture. A horse is shown as a whole, because its face is most of its head. `as` is how it moves. `children` are drawn in the space of the face. */
function Face({ of, look, as, y = 19, children }: { of: number; look: Look; as: string; y?: number; children?: ComponentChildren }) {
  const { at, side, flip } = parts(of), scale = side ? 1.16 : 1.6 / at.size, x = side ? (flip ? 31 : 19) : 25
  return <Move at={[25, 25]} as={as}><g transform={`translate(${x - at.x * scale} ${y - at.y * scale}) scale(${scale})`}><Critter plain face={of} look={look}>{children}</Critter></g></Move>
}

/** The words of a meme, as people put them on pictures. Most emotes need none. */
const Caption = ({ children, x = 25, y = 46, size = 9 }: { children: string; x?: number; y?: number; size?: number }) =>
  <text transform={`translate(${x} ${y}) scale(${size})`} stroke-width=".17">{children}</text>

/** Where a crown sits on the pieces that have none. */
const CROWNED: Record<string, Point | undefined> = { P: [22, 6.4], R: [22.8, 8.6], B: [24, 9.4], N: [17.4, 8.4] }

/** Each emote is a meme acted by the piece of whoever sends it, or by their opponent's. */
const EMOTE_ART: Record<Emote, { label: string; art: (me: number, them: number) => ComponentChildren }> = {
  // About to cry, with a row of others who already are.
  son: { label: 'Son', art: me => <><g transform="rotate(-7 25 20)"><Face of={me} look={LOOKS.hurt} as="closer" y={16}>{(parts(me).side ? [0] : [-5, 4.9]).map(x => <Part key={x} name="puffy" x={x} y={-.6} />)}</Face></g><Caption size={10.5} x={11} y={37}>son</Caption>
    <g class="crying">{[24, 31.8, 39.6, 47.4].map(x => <Part key={x} name="cry" x={x - 1} y={33.8} size={.74} />)}</g></> },
  // The opponent looks out of a house.
  who: { label: 'Who is he', art: (_, them) => <><Move at={[25, 26]} as="closer"><rect x="10" y="12" width="30" height="28" fill="#fffdf6" /><g clip-path="inset(0 0 0 0)"><At x={25} y={27 + (FLOOR - parts(them).at.y) * .56} size={.56}><Critter plain face={them} look={LOOKS.blank} /></At></g><Part name="window" /></Move><Caption size={7.4} y={47.4}>who is he?</Caption></> },
  // Two palms go up and down in turn, as if weighing the numbers.
  sixseven: { label: 'Six seven', art: me => <><At x={25} y={49} size={.96}><Move at={FOOT} as="rock"><Critter plain face={me} look={LOOKS.amazed} /></Move></At>
    <g class="six"><Part name="palm" x={9} y={35} size={.95} /><Caption x={9} y={29} size={19}>6</Caption></g><g class="seven"><g transform="translate(41 35) scale(-1 1)"><Part name="palm" size={.95} /></g><Caption x={41} y={29} size={19}>7</Caption></g></> },
  sideeye: { label: 'Side eye', art: me => <><Face of={me} look={LOOKS.judging} as="turn" y={22} /></> },
  // A king who leans back to laugh. Those without a crown are given one.
  haw: { label: 'He he he haw', art: me => {
    const { letter, flip, side } = parts(me), head = CROWNED[letter]
    return <><At x={25} y={47.5} size={.98}><Move at={FOOT} as="rear"><Critter plain face={me} look={LOOKS.haw}><Part name="laugh" x={side ? (flip ? 9 : -9) : .4} y={side ? 9.6 : 7} size={side ? 1.15 : 1.25} /></Critter>{head && <Part name="crown" x={flip ? 45 - head[0] : head[0]} y={head[1]} size={.84} />}</Move></At></>
  } },
  holding: { label: 'Trying not to laugh', art: me => <><Face of={me} look={LOOKS.holding} as="shake" y={23}>{!parts(me).side && <Part name="headphones" y={-.6} />}</Face></> },
  happy: { label: "I'm so happy", art: me => <><Face of={me} look={LOOKS.fine} as="twitch" y={22} /></> },
  // In a black pot, over a fire.
  cooked: { label: 'Cooked', art: (_, them) => <><g transform={`translate(${25 - 22.5 * .8} ${8.5 - parts(them).at.y * .8})`}><g transform="scale(.8)"><Move at={[22.5, 20]} as="sizzle"><Critter plain face={them} look={LOOKS.scared} /></Move></g></g>
    <Part name="pot" x={25} y={18} size={.96} /><Move at={[25, 41]} as="flame"><Part name="flames" x={25} y={33} size={.8} /></Move></> },
  // Sunglasses drop onto the face.
  ez: { label: 'Easy', art: me => <><Face of={me} look={LOOKS.calm} as="cool" y={23}><g class="shades"><Part name="shades" y={-2.2} /></g></Face></> },
  // One of them falls over, as a king does to resign.
  gg: { label: 'Good game', art: (me, them) => <><At x={11.5} y={33} size={.6}><Move at={FOOT} as="hop"><Critter plain face={me} look={LOOKS.kind} /></Move></At>
    <At x={20} y={33} size={.6}><Move at={[34, FLOOR]} as="tip"><Critter plain face={them} look={LOOKS.out} /></Move></At><Caption size={13} y={45.5}>gg</Caption></> },
}

export const emoteLabel = (emote: Emote) => EMOTE_ART[emote]?.label ?? ''

export function EmoteIcon({ emote, face, other = NOBODY }: { emote: Emote; face: number; other?: number }) {
  const drawn = EMOTE_ART[emote]
  // A room opened before the emotes changed may still hold a name that is gone.
  return drawn ? <svg class={`emote emote-${emote}`} viewBox="0 0 50 50" role="img" aria-label={drawn.label}>{drawn.art(face, other)}</svg> : null
}

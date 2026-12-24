import type { ComponentChildren } from 'preact'
import type { Emote } from '../../shared/protocol'
import { ARCS, Critter, FLOOR, INK, Marks, Move, parts, RED, Tears, TIRED, X_EYES, type Point } from './Critter'
import { loop, scribble } from './doodle'

const FOOT: Point = [22.5, FLOOR]
/** Shown as the opponent where there is none, as in the list of emotes. */
const NOBODY = 0

/** Handwriting with a white edge, so that it can be read on any board. */
const Word = ({ children, x, y, size, color = RED }: { children: string; x: number; y: number; size: number; color?: string }) =>
  <text x={x} y={y} font-size={size} text-anchor="middle" fill={color} stroke="#fff" stroke-width={size * .2} stroke-linejoin="round" paint-order="stroke">{children}</text>
/** Puts a character somewhere else in the scene, at another size, with its foot at `x`. */
const At = ({ x, size, children }: { x: number; size: number; children: ComponentChildren }) => <g transform={`translate(${x - 22.5 * size} ${FLOOR * (1 - size)}) scale(${size})`}>{children}</g>

/** Each emote is a short scene that repeats, acted by the piece of whoever sends it, and in some by their opponent's as well. */
const EMOTE_ART: Record<Emote, { label: string; art: (me: number, them: number) => ComponentChildren }> = {
  // The opponent is small, cries, and has a dummy in its mouth.
  son: { label: 'Son', art: (me, them) => {
    const { mouth } = parts(them).at
    return <><At x={15} size={.92}><Move at={FOOT} as="stomp"><Critter face={me} mouth="smirk" /></Move></At>
      <At x={38} size={.56}><Move at={FOOT} as="bounce"><Critter face={them} bare mouth="none" /><Tears face={them} /><g transform={`translate(${mouth})`}><Marks of={[scribble(0, 0, 9, 4.5), loop(0, 5, 3.2)]} size={2.2} halo /></g></Move></At><Move at={[36, 4]} as="puff"><Word x={35} y={11} size={12}>son</Word></Move></>
  } },
  // The opponent, circled and pointed at as in the picture on a video.
  who: { label: 'Who is he', art: (_, them) => <><At x={29} size={.72}><Critter face={them} /></At>
    <Move at={[29, 26]} as="shiver"><Marks of={[loop(29, 26, 15.5, 16)]} size={2.8} halo /></Move><Move at={[8, 12]} as="jab"><Marks of={['-4,6 4,10.5 13,17', '!6.5,18.5 13.5,17.5 12.5,10']} size={3} halo /></Move><Move at={[12, 0]} as="puff"><Word x={13} y={4} size={12.5}>who?</Word></Move></> },
  // Two numbers go up and down in turn.
  sixseven: { label: 'Six seven', art: me => <><At x={22.5} size={.84}><Move at={FOOT} as="rock"><Critter face={me} mouth="oh" /></Move></At>
    <g class="six"><Word x={2.5} y={28} size={21}>6</Word></g><g class="seven"><Word x={42.5} y={28} size={21}>7</Word></g></> },
  // Someone draws sunglasses on it.
  ez: { label: 'Easy', art: me => {
    const { eyes, size } = parts(me).at, [first] = eyes, last = eyes.at(-1)!, one = eyes.length === 1
    return <><Move at={FOOT} as="cool"><Critter face={me} eyes="none" mouth="smirk" bare /><g class="shades">
      <Marks of={[scribble(first[0], first[1] + .5, 7.5 * size, 5.5 * size, 1), ...(one ? [] : [scribble(last[0], last[1] + .5, 7.5 * size, 5.5 * size, 1)]), `${first[0] - (one ? 7 : 5) * size},${first[1] - 1.8} ${last[0] + (one ? 9 : 5) * size},${last[1] - 2}`]} size={2.2} color={INK} halo /></g></Move><Move at={[38, 4]} as="puff"><Word x={38} y={9} size={13}>ez</Word></Move></>
  } },
  // An L is written over the opponent.
  loss: { label: 'Loser', art: (_, them) => <Move at={FOOT} as="smacked"><Critter face={them} bare mouth="frown" /><Move at={[22.5, 18]} as="letter"><Marks of={['!14.5,2 13.5,18 14,33.5 24,34 33.5,32.5']} size={6} halo /></Move></Move> },
  // In a pot, over a fire.
  cooked: { label: 'Cooked', art: (_, them) => <><g transform={`translate(0 ${12 - parts(them).at.eyes[0][1] * .8})`}><g transform="translate(4.5 0) scale(.8)"><Move at={[22.5, 20]} as="sizzle"><Critter face={them} mouth="wave" /></Move></g></g>
    <path d="M7 21.5 38.5 21 36 36.5 10 37z" fill="#fff" /><Marks of={['5,21.5 22,20.8 40.5,21.3', '7,22 8,31 11,37 22,37.6 34,37 37,31 38.3,22', '4.5,25 1.5,24.5 2,28 7,28.5', '40.5,24.8 43.5,24.5 43,28 38,28.5', '12,26 14.5,33', '17,25.5 19,33.5']} size={2.3} color={INK} halo />
    <Move at={[22.5, 45]} as="flame"><Marks of={['9,46 6.5,42 10,38.5 11.5,42 14,39 15,43 13,46', '20,46 17.5,42 21,38.5 23,42 25.5,39 27,43 25,46', '31,46 29,42 32.5,38.5 34,42 36.5,39.5 38,43 35.5,46']} size={2.1} halo /></Move></> },
  // A sign on a stick.
  skill: { label: 'Skill issue', art: me => <><At x={17} size={.8}><Critter face={me} bare /></At>
    <Move at={[38, FLOOR]} as="wave"><Marks of={[`38.5,12 38,${FLOOR + 1}`]} size={2.6} color={INK} halo /><path d="M-1-9 43-9.8 43.5 12 -.5 12.6z" fill="#fff" /><Marks of={['!-1,-9 21,-9.7 43,-9.6 43.5,1 43.3,12 20,12.3 -.8,12.5 -.5,2 -1.2,-9.5']} size={2.1} color={INK} /><text x="21" y="1" font-size="10.5" text-anchor="middle" fill={RED}>skill</text><text x="21" y="10" font-size="10.5" text-anchor="middle" fill={RED}>issue</text></Move></> },
  // The view closes in on a tired look.
  bruh: { label: 'Bruh', art: me => <><Move at={parts(me).at.eyes[0]} as="zoom"><Critter face={me} bare eyes={TIRED} mouth="flat" /></Move><Word x={22.5} y={46} size={12}>bruh</Word></> },
  // It shakes its head.
  nah: { label: 'Nah', art: me => <><g class="shake"><Critter face={me} eyes={ARCS} mouth="flat" bare /></g><Move at={[37, 2]} as="puff"><Word x={36} y={6} size={13}>nah</Word></Move></> },
  // It laughs so hard that it falls on its side.
  laugh: { label: 'Laughing at you', art: me => <><g transform="translate(-3 5) rotate(-62 22.5 30)"><Move at={[22.5, 30]} as="roll"><Critter face={me} bare eyes={ARCS} mouth="laugh" /></Move></g><Move at={[30, 2]} as="puff"><Word x={28} y={6} size={11}>hahaha</Word></Move></> },
  // Someone has drawn a clown on the opponent.
  clown: { label: 'Clown', art: (_, them) => {
    const { eyes, mouth, size } = parts(them).at, y = eyes[0][1], left = eyes[0][0], right = eyes.at(-1)![0], middle = eyes.length === 1 ? mouth[0] - 3 : 22.5, curls = (x: number, side: number) => [loop(x, y - 6, 4), loop(x + side * 3, y, 3.8), loop(x + side * 1.5, y + 5.5, 3)]
    return <Move at={FOOT} as="rock"><Marks of={[...curls(left - 7 * size, -1), ...curls(right + 7 * size, 1)]} size={2.2} halo /><Critter face={them} bare mouth="grin" /><Marks color={parts(them).marker} of={[scribble(middle, (y + mouth[1]) / 2 - .3, 4.5, 4.5, 1)]} size={2} /></Move>
  } },
  // One of them falls over, as a king does to resign.
  gg: { label: 'Good game', art: (me, them) => <><At x={11} size={.66}><Move at={FOOT} as="hop"><Critter face={me} mouth="grin" /></Move></At>
    <At x={31} size={.66}><Move at={[34, FLOOR]} as="tip"><Critter face={them} eyes={X_EYES} mouth="flat" bare /></Move></At><Move at={[22, 2]} as="puff"><Word x={22} y={9} size={17}>gg</Word></Move></> },
}

export const emoteLabel = (emote: Emote) => EMOTE_ART[emote]?.label ?? ''

export function EmoteIcon({ emote, face, other = NOBODY }: { emote: Emote; face: number; other?: number }) {
  const drawn = EMOTE_ART[emote]
  // A room opened before the emotes changed may still hold a name that is gone.
  return drawn ? <svg class={`emote emote-${emote}`} viewBox="-4 -8 53 56" role="img" aria-label={drawn.label}>{drawn.art(face, other)}</svg> : null
}

import type { ComponentChildren } from 'preact'
import type { Emote } from '../../shared/protocol'
import { ARCS, Critter, FLOOR, INK, Marks, Move, parts, RED, Tears, TIRED, X_EYES, type Point } from './Critter'
import { loop } from './doodle'
import { word } from './letters'

const FOOT: Point = [22.5, FLOOR]
/** Shown as the opponent where there is none, as in the list of emotes. */
const NOBODY = 0

const Word = ({ children, x, y, size = 1, color = RED }: { children: string; /** Its middle. */ x: number; /** Its top. */ y: number; size?: number; color?: string }) => <g transform={`translate(${x} ${y}) scale(${size})`}><Marks of={word(children)} color={color} size={2.7} /></g>
/** Puts a character somewhere else in the scene, at another size, with its foot at `x`, `y`. */
const At = ({ x, y = FLOOR, size, children }: { x: number; y?: number; size: number; children: ComponentChildren }) => <g transform={`translate(${x - 22.5 * size} ${y - FLOOR * size}) scale(${size})`}>{children}</g>

/**
 * Each emote is a small drawing on white paper, in black, white and red, with one idea and few lines. It repeats, and is acted
 * by the piece of whoever sends it, or by their opponent's.
 */
const EMOTE_ART: Record<Emote, { label: string; art: (me: number, them: number) => ComponentChildren }> = {
  // The opponent is a child in tears.
  son: { label: 'Son', art: (me, them) => <><At x={13} y={43} size={1.05}><Move at={FOOT} as="stomp"><Critter face={me} mouth="smirk" bare /></Move></At>
    <At x={39} y={43} size={.52}><Move at={FOOT} as="bounce"><Critter face={them} bare mouth="bawl" /><Tears face={them} /></Move></At><Move at={[37, 3]} as="puff"><Word x={36} y={0} size={.72}>SON</Word></Move></> },
  // The opponent, circled in red.
  who: { label: 'Who is he', art: (_, them) => <><At x={22.5} y={43} size={.7}><Critter face={them} bare /></At>
    <Move at={[22.5, 27]} as="shiver"><Marks of={[loop(22.5, 28, 17, 14.5)]} size={2.6} /></Move><Word x={22.5} y={-5.5} size={.86}>WHO?</Word></> },
  // Two numbers go up and down in turn.
  sixseven: { label: 'Six seven', art: me => <><At x={22.5} y={43} size={.72}><Move at={FOOT} as="rock"><Critter face={me} mouth="oh" bare /></Move></At>
    <g class="six"><Word x={3.5} y={9} size={1.5}>6</Word></g><g class="seven"><Word x={41} y={9} size={1.5}>7</Word></g></> },
  // Sunglasses drop onto the face.
  ez: { label: 'Easy', art: me => {
    const { eyes, size } = parts(me).at, [first] = eyes, last = eyes.at(-1)!, half = 5.6 * size, one = eyes.length === 1, lens = ([x, y]: Point) => <path key={x} d={`M${x - half} ${y - 2.6}h${half * 2}c.3 ${half * 1.1}-${half * .5} ${half * 1.5}-${half} ${half * 1.5}s-${half * 1.2}-${half * .5}-${half}-${half * 1.5}z`} fill={INK} stroke="#fff" stroke-width=".9" />
    return <><At x={22.5} y={43} size={.98}><Move at={FOOT} as="cool"><Critter face={me} eyes="none" mouth="smirk" bare /><g class="shades">{eyes.map(lens)}<Marks of={[`${first[0] - half},${first[1] - 2} ${last[0] + half + (one ? 7 : 0)},${last[1] - 2}`]} size={2} color={INK} /></g></Move></At></>
  } },
  // An L is written over the opponent.
  loss: { label: 'Loser', art: (_, them) => <><At x={22.5} y={43} size={.95}><Move at={FOOT} as="smacked"><Critter face={them} bare mouth="frown" /></Move></At><Move at={[22.5, 18]} as="letter"><Marks of={['!9,-3 9.5,38 36,37.5']} size={7} /></Move></> },
  // In a black pot, over a fire.
  cooked: { label: 'Cooked', art: (_, them) => <><g transform={`translate(0 ${10 - parts(them).at.eyes[0][1] * .82})`}><g transform="translate(4 0) scale(.82)"><Move at={[22.5, 20]} as="sizzle"><Critter face={them} mouth="wave" bare /></Move></g></g>
    <path d="M4 17.5c12-.8 25-.7 37 0 1 .2 1.5 3-.5 3.3C41 29 37 35 32 35.5H13C8 35 4 29 4.5 20.8c-2-.3-1.5-3.1-.5-3.3z" fill={INK} />
    <Move at={[22.5, 45]} as="flame"><Marks of={['7,44 9,39', '14.5,44 16,37.8', '22.5,44 22.5,38.5', '30,44 29,37.8', '37.5,44 35.5,39']} size={3.4} /></Move></> },
  // A red sign on a stick.
  skill: { label: 'Skill issue', art: me => <><At x={13} y={43} size={.68}><Critter face={me} bare /></At>
    <Move at={[36, 45]} as="wave"><Marks of={['36,12 36.3,46']} size={3} color={INK} /><path d="M-1-6.5c15-.9 32-1 47.5-.3.5 7 .4 14-.2 21.3-16 .6-31 .7-47 .1-.7-7-.8-14-.3-21.1z" fill={RED} /><Word x={22.7} y={-3.6} size={.66} color="#fff">SKILL</Word><Word x={22.7} y={5.4} size={.66} color="#fff">ISSUE</Word></Move></> },
  // A long, tired look, close up.
  bruh: { label: 'Bruh', art: me => {
    const { eyes, mouth, size } = parts(me).at, scale = 1.95 / size, x = eyes.length === 1 ? 17 : 22.5
    return <g transform={`translate(${22.5 - x * scale} ${17 - (eyes[0][1] + mouth[1]) / 2 * scale}) scale(${scale})`}><Move at={[x, eyes[0][1]]} as="zoom"><Critter face={me} bare eyes={TIRED} mouth="long" /></Move></g>
  } },
  // It shakes its head.
  nah: { label: 'Nah', art: me => <><At x={22.5} y={43} size={.84}><g class="shake"><Critter face={me} eyes={ARCS} mouth="flat" bare /></g></At><Word x={22.5} y={-6} size={.86}>NAH</Word></> },
  // It laughs so hard that it falls on its side.
  laugh: { label: 'Laughing at you', art: me => <><g transform="translate(0 7) rotate(-72 22.5 28) scale(.94)"><Move at={[22.5, 28]} as="roll"><Critter face={me} bare eyes={ARCS} mouth="laugh" /></Move></g><Move at={[22.5, 0]} as="puff"><Word x={22.5} y={-5.5} size={.86}>HAHA</Word></Move></> },
  // The opponent with a red nose and red hair.
  clown: { label: 'Clown', art: (_, them) => {
    const { eyes, mouth, size } = parts(them).at, y = eyes[0][1], one = eyes.length === 1, left = one ? 12 : eyes[0][0], right = one ? 30 : eyes.at(-1)![0], nose = one ? 6.5 : 22.5
    return <At x={22.5} y={43} size={.98}><Move at={FOOT} as="rock"><g fill={RED}>{[[left - 6 * size, y - 5, 5.5], [left - 9 * size, y + 2.5, 5], [right + 6 * size, y - 5, 5.5], [right + 9 * size, y + 2.5, 5]].map(([x, y, r]) => <circle key={`${x}${y}`} cx={x} cy={y} r={r} />)}</g>
      <Critter face={them} bare mouth="grin" /><circle cx={nose} cy={one ? 23 : (y + mouth[1]) / 2 - .4} r={3.3 * size} fill={RED} stroke="#fff" stroke-width=".9" /></Move></At>
  } },
  // One of them falls over, as a king does to resign.
  gg: { label: 'Good game', art: (me, them) => <><At x={9} y={43} size={.62}><Move at={FOOT} as="hop"><Critter face={me} mouth="grin" bare /></Move></At>
    <At x={27} y={43} size={.62}><Move at={[34, FLOOR]} as="tip"><Critter face={them} eyes={X_EYES} mouth="flat" bare /></Move></At><Word x={22.5} y={-4.5} size={1.05}>GG</Word></> },
}

export const emoteLabel = (emote: Emote) => EMOTE_ART[emote]?.label ?? ''

export function EmoteIcon({ emote, face, other = NOBODY }: { emote: Emote; face: number; other?: number }) {
  const drawn = EMOTE_ART[emote]
  // A room opened before the emotes changed may still hold a name that is gone.
  return drawn ? <svg class={`emote emote-${emote}`} viewBox="-5 -9.5 55 55" role="img" aria-label={drawn.label}>{drawn.art(face, other)}</svg> : null
}

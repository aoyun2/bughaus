import type { ComponentChildren } from 'preact'
import type { Emote } from '../../shared/protocol'

const INK = '#16140f', YELLOW = '#ffcb2e', RED = '#e3241b', WHITE = '#fff', TONGUE = '#ff7d52', TEAR = '#5bb8f0'
const LINE = 5

type Point = [x: number, y: number]
/** Finger, thumb or palm: a thick line with round ends. */
type Bone = [from: Point, to: Point, width: number]

/** A cartoon glove. The outline goes round all of its parts together. */
const Hand = ({ at: [x, y], bones, turn = 0, size = 1, flip }: { at: Point; bones: Bone[]; turn?: number; size?: number; flip?: boolean }) =>
  <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${flip ? -size : size} ${size})`} stroke-linecap="round">
    {[true, false].map(under => bones.map(([[a, b], [c, d], width], i) => <path key={`${under}${i}`} d={`M${a} ${b}L${c} ${d + .01}`} stroke={under ? INK : WHITE} stroke-width={under ? width + LINE * 2 / size : width} />))}
  </g>
const POINT: Bone[] = [[[0, 0], [3, 0], 16], [[2, -5], [22, -5], 7], [[-3, -5], [2, -12], 6.5]]
const L_SIGN: Bone[] = [[[0, 0], [0, 2], 16], [[-3, -2], [-3, -26], 7.5], [[2, 3], [18, 3], 7.5]]
const FLAT: Bone[] = [[[-9, 0], [9, 0], 13], [[-8, -3], [-13, -12], 6.5]]
const FIST: Bone[] = [[[-3, 0], [3, 0], 18]]

/** The characters are pieces with a head and a body, drawn on a 120 unit square. */
function Body({ fill = WHITE }: { fill?: string }) {
  return <g fill={fill} stroke={INK} stroke-width={LINE} stroke-linejoin="round">
    <path d="M36 116c-5 0-8-3-7-8 2-12 12-18 15-31h32c3 13 13 19 15 31 1 5-2 8-7 8z" />
    <rect x="40" y="70" width="40" height="11" rx="5.5" />
    <circle cx="60" cy="43" r="31" />
  </g>
}

const Crown = () => <g stroke={INK} stroke-width={LINE} stroke-linejoin="round"><path d="M35 23 29-3 45 8 60-9 75 8 91-3 85 23c-14-6-36-6-50 0z" fill={RED} /></g>

interface EyeShape { at: Point; r: number; look?: Point; /** How far the lids are closed, from 0 to 1. */ lid?: number; lower?: number; skin?: string }
function Eye({ at: [x, y], r, look: [lx, ly] = [0, 0], lid = 0, lower = 0, skin = WHITE }: EyeShape) {
  /** The part of the eye above or below a level. */
  const cover = (level: number, up: boolean) => { const half = Math.sqrt(Math.max(0, r * r - level * level)); return `M${-half} ${level}A${r} ${r} 0 ${Number(up ? level > 0 : level < 0)} ${Number(up)} ${half} ${level}z` }
  return <g transform={`translate(${x} ${y})`} stroke={INK} stroke-width={LINE * .8} stroke-linejoin="round">
    <circle r={r} fill={WHITE} /><circle class="pupil" cx={lx * r * .42} cy={ly * r * .42} r={r * .44} fill={INK} stroke="none" />
    {lid > 0 && <path d={cover(-r + 2 * r * lid, true)} fill={skin} />}{lower > 0 && <path d={cover(r - 2 * r * lower, false)} fill={skin} />}
  </g>
}
const Line = ({ d, width = LINE, color = INK, ...rest }: { d: string; width?: number; color?: string; class?: string }) => <path d={d} fill="none" stroke={color} stroke-width={width} stroke-linecap="round" stroke-linejoin="round" {...rest} />
/** Eyes squeezed shut in a laugh. */
const Laughing = () => <><Line d="M38 33l13 6-13 6" /><Line d="M82 33l-13 6 13 6" /></>
const Mouth = ({ d, tongue }: { d: string; tongue?: string }) => <g stroke={INK} stroke-width={LINE * .8} stroke-linejoin="round"><path d={d} fill={INK} />{tongue && <path d={tongue} fill={TONGUE} stroke="none" />}</g>
/** Lettering with an outline, so that it can be read on any board. */
const Word = ({ children, x, y, size, fill = WHITE, turn = 0 }: { children: string; x: number; y: number; size: number; fill?: string; turn?: number }) =>
  <text x={x} y={y} font-size={size} text-anchor="middle" fill={fill} stroke={INK} stroke-width={size * .24} stroke-linejoin="round" paint-order="stroke" transform={`rotate(${turn} ${x} ${y})`}>{children}</text>

/** Each emote is a small scene that repeats. The stylesheet moves the parts that have a class. */
const EMOTE_ART: Record<Emote, { label: string; art: ComponentChildren }> = {
  // The king pats a furious little pawn on the head.
  son: { label: 'Son', art: <>
    <g transform="translate(-17 6) scale(.95)"><g class="lean"><Body fill={YELLOW} /><Crown /><Eye at={[53, 38]} r={9} look={[.9, .7]} lid={.38} skin={YELLOW} /><Eye at={[76, 38]} r={9} look={[.9, .7]} lid={.38} skin={YELLOW} />
      <Line d="M51 57c8 7 19 6 27-3" /></g></g>
    <g class="squash"><g transform="translate(66 60) scale(.5)"><Body /><Eye at={[48, 44]} r={11} look={[-.6, -.8]} /><Eye at={[73, 44]} r={11} look={[-.6, -.8]} /><Line d="M36 26l18 9M86 26l-18 9" width={8} /><Line d="M48 65c4-5 8 4 12 0s8 4 12 0" width={6} /></g></g>
    <g class="pat"><Hand at={[97, 60]} bones={FLAT} flip turn={6} /></g></> },
  // A pawn looks you up and down through a magnifying glass.
  who: { label: 'Who is he', art: <><g class="lean"><Body /><Eye at={[45, 40]} r={8} look={[.2, .2]} lid={.45} /><Line d="M36 25l14 3" /><Line d="M49 65l14-3" /></g>
    <g class="glass"><Line d="M93 66l14 22" width={14} /><Line d="M93 66l14 22" width={5} color={RED} /><circle cx="78" cy="41" r="27" fill="#dff1fb" stroke={INK} stroke-width={LINE * 1.3} /><g><Eye at={[78, 41]} r={19} look={[-.2, .1]} /></g><Line d="M62 9c8-5 19-5 27 0" width={LINE * 1.2} /></g>
    <Hand at={[107, 90]} bones={FIST} turn={-30} size={.85} /></> },
  // Two hands go up and down in turn.
  sixseven: { label: 'Six seven', art: <><g class="bob"><Body fill={YELLOW} /><Eye at={[47, 38]} r={10} look={[-.8, 0]} /><Eye at={[73, 38]} r={10} look={[.8, 0]} /><Mouth d="M43 54h34c0 11-7 16-17 16s-17-5-17-16z" tongue="M50 65c4-5 16-5 20 0-3 3-17 3-20 0z" /></g>
    <g class="six"><Hand at={[17, 84]} bones={FLAT} turn={-8} /><Word x={17} y={66} size={42}>6</Word></g><g class="seven"><Hand at={[103, 84]} bones={FLAT} flip turn={8} /><Word x={103} y={66} size={42} fill={RED}>7</Word></g></> },
  // Sunglasses drop onto a smug face.
  ez: { label: 'Easy', art: <><g class="cool"><Body /><Line d="M36 31c4-4 9-4 13-2M84 31c-4-4-9-4-13-2" /><Line d="M36 41h13M71 41h13" /><path d="M46 57c10 5 21 2 30-7-1 14-9 20-18 18-6-1-10-5-12-11z" fill={WHITE} stroke={INK} stroke-width={LINE * .8} stroke-linejoin="round" />
      <path class="shades" d="M25 30h70v7h-4c-1 11-6 16-14 16s-13-5-14-14h-6c-1 9-6 14-14 14s-13-5-14-16h-4z" fill={INK} /></g>
    <Hand at={[14, 92]} bones={FLAT} turn={-20} size={.9} /><Hand at={[106, 92]} bones={FLAT} flip turn={20} size={.9} /></> },
  // The L on the forehead.
  loss: { label: 'Loser', art: <><g class="mock"><Body fill={YELLOW} /><Laughing /><Mouth d="M42 52h36c1 13-7 18-18 18s-19-5-18-18z" /><path d="M54 61h13v14a6.500 6.500 0 0 1-13 0z" fill={TONGUE} stroke={INK} stroke-width={LINE * .8} />
    <g class="sign"><Hand at={[56, 22]} bones={L_SIGN} turn={-6} size={1.05} /></g></g></> },
  // In the pot.
  cooked: { label: 'Cooked', art: <><path class="flame" d="M36 120c-10-11 2-15 0-27 11 5 12 12 11 17 5-4 6-8 5-13 11 7 13 15 6 23zM66 120c-8-9 2-13 1-23 9 4 10 11 9 16 5-3 6-7 5-12 9 7 11 13 4 19z" fill={RED} />
    <g transform="translate(0 -9)"><g class="sizzle"><g transform="translate(9 -4) scale(.85)"><circle cx="60" cy="43" r="31" fill={YELLOW} stroke={INK} stroke-width={LINE} /><Crown /><Eye at={[48, 42]} r={11} look={[-.9, -.2]} /><Eye at={[74, 42]} r={11} look={[.9, -.2]} /><Line d="M47 63c4-6 8 4 13-1s9 4 14-1" /></g>
      <path class="sweat" d="M95 20c5 7 7 10 7 14a7 7 0 0 1-14 0c0-4 2-7 7-14z" fill={TEAR} stroke={INK} stroke-width={LINE * .7} />
      <path d="M12 62h96c2 27-10 43-28 43H40C22 105 10 89 12 62z" fill="#3b372e" stroke={INK} stroke-width={LINE} stroke-linejoin="round" /><rect x="6" y="55" width="108" height="13" rx="6.500" fill="#5c564a" stroke={INK} stroke-width={LINE} /></g></g></> },
  // A sign on a stick.
  skill: { label: 'Skill issue', art: <><g transform="translate(0 6)"><Body /><Eye at={[48, 42]} r={9.5} look={[0, -.9]} lid={.3} /><Eye at={[72, 42]} r={9.5} look={[0, -.9]} lid={.3} /><Line d="M51 62h18" /></g>
    <g class="wave"><Line d="M101 48v58" width={11} /><Line d="M101 48v58" width={3} color={WHITE} /><rect x="20" y="-8" width="98" height="47" rx="8" fill={RED} stroke={INK} stroke-width={LINE} /><text x="69" y="13" font-size="21" text-anchor="middle" fill={WHITE}>SKILL</text><text x="69" y="33" font-size="21" text-anchor="middle" fill={WHITE}>ISSUE</text><Hand at={[101, 88]} bones={FIST} size={.85} /></g></> },
  // A long, tired look.
  bruh: { label: 'Bruh', art: <g class="zoom"><Body /><g class="stare"><Eye at={[46, 40]} r={12} look={[0, .2]} lid={.52} lower={.12} /><Eye at={[75, 40]} r={12} look={[0, .2]} lid={.52} lower={.12} /></g><Line d="M44 63h33" width={LINE * 1.2} /></g> },
  // The finger wags and the head turns away.
  nah: { label: 'Nah', art: <><g class="shake"><Body fill={YELLOW} /><Eye at={[46, 40]} r={10} look={[.8, .3]} lid={.45} skin={YELLOW} /><Eye at={[73, 40]} r={10} look={[.8, .3]} lid={.45} skin={YELLOW} /><Line d="M49 63c7-4 14-4 21 0" /></g>
    <g class="wag"><Hand at={[100, 74]} bones={[[[0, 0], [0, 3], 17], [[-1, -2], [-1, -29], 8], [[-4, 0], [-11, -5], 6.5]]} /></g></> },
  // Pointing and laughing.
  laugh: { label: 'Laughing at you', art: <><g class="mock"><Body /><Laughing /><Mouth d="M40 51h40c1 14-8 20-20 20s-21-6-20-20z" tongue="M48 64c5-6 19-6 24 0-4 5-20 5-24 0z" />
      <path class="tear" d="M31 44c-9 3-14 8-13 13 1 4 7 5 10 1 2-3 3-8 3-14z" fill={TEAR} stroke={INK} stroke-width={LINE * .7} /><path class="tear" d="M89 44c9 3 14 8 13 13-1 4-7 5-10 1-2-3-3-8-3-14z" fill={TEAR} stroke={INK} stroke-width={LINE * .7} /></g>
    <g class="jab"><Hand at={[93, 93]} bones={POINT} turn={14} size={1.1} /></g></> },
  // A red nose and a wig.
  clown: { label: 'Clown', art: <g class="juggle"><g fill={RED} stroke={INK} stroke-width={LINE}><circle cx="24" cy="26" r="15" /><circle cx="96" cy="26" r="15" /><circle cx="20" cy="46" r="12" /><circle cx="100" cy="46" r="12" /></g><Body />
    <Line d="M46 24v31M74 24v31" color="#5bb8f0" width={7} /><Eye at={[46, 39]} r={9.5} look={[.5, .3]} /><Eye at={[74, 39]} r={9.5} look={[-.5, .3]} /><path d="M38 55c13 9 31 9 44 0-1 13-10 18-22 18s-21-5-22-18z" fill={RED} stroke={INK} stroke-width={LINE * .8} stroke-linejoin="round" /><Line d="M45 62c10 5 20 5 30 0" width={3.5} />
    <g class="honk"><circle cx="60" cy="48" r="8.500" fill={RED} stroke={INK} stroke-width={LINE * .8} /></g></g> },
  // Two gloves meet.
  gg: { label: 'Good game', art: <><g class="left"><Line d="M-6 84 26 66" width={27} /><Line d="M-6 84 26 66" width={17} color={YELLOW} /><Hand at={[38, 60]} bones={[[[-4, 0], [6, 0], 24], [[-2, -8], [6, -12], 8]]} turn={-14} size={1.1} /></g>
    <g class="right"><Line d="M126 84 94 66" width={27} /><Line d="M126 84 94 66" width={17} color={RED} /><Hand at={[82, 60]} bones={[[[-4, 0], [6, 0], 24], [[-2, -8], [6, -12], 8]]} flip turn={14} size={1.1} /></g>
    <g class="burst"><Line d="M60 26V8M42 30 32 15M78 30 88 15" width={LINE * 1.2} color={RED} /></g><Word x={60} y={116} size={36} fill={YELLOW}>GG</Word></> },
}

export const emoteLabel = (emote: Emote) => EMOTE_ART[emote]?.label ?? ''

export function EmoteIcon({ emote }: { emote: Emote }) {
  const drawn = EMOTE_ART[emote]
  // A room opened before the emotes changed may still hold a name that is gone.
  return drawn ? <svg class={`emote emote-${emote}`} viewBox="-2 -10 124 132" role="img" aria-label={drawn.label}>{drawn.art}</svg> : null
}

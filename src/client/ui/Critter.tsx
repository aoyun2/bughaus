import type { ComponentChildren } from 'preact'
import { FACE_PARTS } from '../../shared/protocol'
import { loop, mark, TAKES, type Stroke } from './doodle'

export const RED = '#e3241b', INK = '#1d1912', YELLOW = '#ffd23f'
export type Point = [x: number, y: number]

/** Something the stylesheet moves. It turns and grows around `at`. */
export const Move = ({ at: [x, y], as, children }: { at: Point; as: string; children?: ComponentChildren }) => <g transform={`translate(${x} ${y})`}><g class={as}><g transform={`translate(${-x} ${-y})`}>{children}</g></g></g>

/** Marker lines. The stylesheet shows one take of them at a time. */
export const Marks = ({ of, size = 2.9, color = RED }: { of: Stroke[]; size?: number; color?: string }) => <>{Array.from({ length: TAKES }, (_, take) => {
  const d = of.map(stroke => mark(stroke, take, size)).join('')
  return <g key={take} class={`take take-${take}`}><path d={d} fill={color} /></g>
})}</>

/** The pieces are those of the board, on their square of 45, without the lines that would be under the face. The pawn has a larger head. */
const PIECES = ['P', 'N', 'B', 'R', 'Q', 'K']
export const FLOOR = 40
/** Where the eyes and the mouth go on each piece, how big the face is, and the top of its head. The knight is seen from the side, and has one eye. */
interface Place { eyes: Point[]; mouth: Point; size: number; top: Point }
const PLACES: Place[] = [
  { eyes: [[18.6, 13.8], [26.4, 13.8]], mouth: [22.5, 19.4], size: .86, top: [22.5, 6] },
  { eyes: [[16.6, 16.6]], mouth: [13.5, 27.4], size: 1.05, top: [20, 8] },
  { eyes: [[18.4, 17.6], [26.6, 17.6]], mouth: [22.5, 24], size: .84, top: [22.5, 5] },
  { eyes: [[18, 19.6], [27, 19.6]], mouth: [22.5, 26], size: .92, top: [22.5, 8.5] },
  { eyes: [[17.2, 26], [27.8, 26]], mouth: [22.5, 32], size: .95, top: [22.5, 5] },
  { eyes: [[14.4, 20.4], [30.6, 20.4]], mouth: [22.5, 31], size: 1.15, top: [22.5, 5] },
]

/** A spot, `long` high. */
const dot = (x = 0, y = 0, long = 1.6): Stroke => `${x},${y - long / 2} ${x},${y + long / 2}`
const both = (...of: Stroke[]): [Stroke[], Stroke[]] => [of, of]
/** Eyes, around the point (0, 0): the left one and the right one. Few lines, because they are drawn with a thick marker and seen small. */
const EYES: [left: Stroke[], right: Stroke[]][] = [
  both(dot()),
  [[loop(0, 0, 3)], [dot()]],
  both('-2.4,-2.4 2.4,2.4', '2.4,-2.4 -2.4,2.4'),
  [['-3.4,-3.2 2.8,-.8', dot(.4, 2)], ['3.4,-3.2 -2.8,-.8', dot(-.4, 2)]],
  both('-3,1.2 0,-1.8 3,1.2'),
  both('-3.2,-1.6 3.2,-1.6', dot(0, 1.2)),
  both('-3,0 3,0'),
  [['-3.2,-1 2.8,-3.6', dot(.4, 1.8)], ['3.2,-1 -2.8,-3.6', dot(-.4, 1.8)]],
  both(loop(0, 0, 3)),
  [[dot()], ['-3,.2 3,-.2']],
  [['!-2.6,-2.6 1.8,0 -2.6,2.6'], ['!2.6,-2.6 -1.8,0 2.6,2.6']],
  both('0,-2.8 0,2.8'),
  both('-3,-1 0,1.8 3,-1'),
  [[dot()], ['-3,-3.8 3,-4.8', dot(0, .6)]],
]
/** Mouths, around the point (0, 0). */
const MOUTHS = {
  flat: ['-3.6,.1 0,-.1 3.7,.1'],
  grin: ['-5,-1.6 -2.6,1.2 0,2 2.7,1.1 5,-1.7'],
  frown: ['-4.6,1.8 -2.5,-.6 0,-1.2 2.6,-.5 4.7,1.9'],
  oh: [dot(0, .4, 2.4)],
  wave: ['-5.4,.8 -3.2,-1.2 -1,.9 1.2,-1 3.2,.9 5.4,-.8'],
  tongue: ['-4.6,-1.2 4.6,-1.2', '1.6,-.4 1.7,2.6'],
  smirk: ['-3.6,1 -.6,1.3 2.4,.2 4.4,-2.2'],
  long: ['-6.4,.2 0,-.1 6.4,.1'],
  fang: ['-4.6,-1 4.6,-1.2', '2.8,-.6 2.6,2.2'],
  open: ['-4,-1.2 0,-1.4 4,-1.2', '-3.4,.4 0,2.8 3.4,.4', '-2.6,1 2.6,1'],
  zigzag: ['!-5.4,1 -2.8,-1.4 -.2,1.2 2.6,-1.3 5.4,1'],
  cat: ['-4.8,-1.4 -3,1 -.2,-1 3,1 4.8,-1.4'],
  slant: ['-3.8,1.6 3.8,-1.6'],
  tiny: ['-1.4,0 1.4,0'],
  laugh: ['-5,-2 0,-2.3 5,-2', '-4.8,-1.4 -2.8,2.4 0,3.4 2.8,2.4 4.8,-1.4', '-3,.4 3,.4'],
  bawl: ['-4.8,3 -3.4,-1 0,-2.6 3.4,-1 4.8,3', '-4.4,3 4.4,3', '-2.6,1 2.6,1', '-1,-.6 1,-.6'],
} satisfies Record<string, Stroke[]>
export type Mouth = keyof typeof MOUTHS
const OWN_MOUTHS: Mouth[] = ['flat', 'grin', 'frown', 'oh', 'wave', 'tongue', 'smirk', 'long', 'fang', 'open', 'zigzag', 'cat', 'slant', 'tiny']

/** One more thing over the head of some of them, around the point (0, 0). The king and the queen have their crowns. */
const HATS: Stroke[][] = [
  ['-6.5,1.5 -8.5,-2 -7.5,-6', '6.5,1.5 8.5,-2 7.5,-6'],
  [loop(0, -4.5, 7, 1.8)],
  ['!-5,.5 0,-9 5,.5 -5,.5'],
  ['-4.5,.5 -6,-4.5', '0,0 0,-6', '4.5,.5 6,-4.5'],
  ['!-6.5,.5 -7.5,-6.5 -3,-2.5 0,-7.5 3,-2.5 7.5,-6.5 6.5,.5 -6.5,.5'],
  ['-1,.5 -5,-6', '1,.5 5,-6', dot(-6, -8, .4), dot(6, -8, .4)],
  ['-2.8,-7 0,-9 2.8,-6.5 0,-4 0,-2.5', dot(0, .8, .4)],
  ['-2,-9 -1.6,-2.8', '2.5,-9 2,-2.8', dot(-1.5, .8, .4), dot(2, .8, .4)],
  ['0,1 -1.5,-3 1.5,-6 4,-3.5 1.5,-1.5'],
  ['!0,-2.5 -6,-6.5 -6,1 0,-2.5 6,-6.5 6,1 0,-2.5'],
]

/** What the number of a character stands for. Half have nothing more than a face. */
export function parts(face: number) {
  const [piece, black, ink, eyes, mouth, hat] = FACE_PARTS.map((many, i) => Math.floor((face || 0) / FACE_PARTS.slice(0, i).reduce((a, b) => a * b, 1)) % many)
  return {
    image: `${import.meta.env.BASE_URL}character/${black ? 'b' : 'w'}${PIECES[piece]}.svg`, at: PLACES[piece], eyes, mouth: OWN_MOUTHS[mouth], hat: piece < 4 ? HATS[hat] : undefined,
    /** The marker, which shows up on this piece. */
    marker: black ? (ink ? '#fff' : YELLOW) : ink ? INK : RED,
  }
}

export const X_EYES = 2, ARCS = 4, TIRED = 5
export interface Pose { face: number; /** One of EYES by its number, or `none`. */ eyes?: number | 'none'; mouth?: Mouth | 'none'; bare?: boolean; children?: ComponentChildren }
/** A player's character: a piece from the board that someone has drawn a face on. The number says which, so that everyone sees the same one. */
export function Critter({ face, bare, children, ...pose }: Pose) {
  const it = parts(face), { eyes, mouth, size, top } = it.at, kind = pose.eyes ?? it.eyes, says = pose.mouth ?? it.mouth
  return <g>
    <image href={it.image} width="45" height="45" />
    {kind !== 'none' && eyes.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y}) scale(${size})`}><Marks of={EYES[kind][i]} color={it.marker} /></g>)}
    {says !== 'none' && <g transform={`translate(${mouth}) scale(${size})`}><Marks of={MOUTHS[says]} color={it.marker} /></g>}
    {!bare && it.hat && <g transform={`translate(${top})`}><Marks of={it.hat} size={2.4} /></g>}
    {children}
  </g>
}

/** Tears that run down from the eyes. */
export function Tears({ face }: { face: number }) {
  const { eyes, size } = parts(face).at
  return <>{eyes.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y + 3}) scale(${size})`}><g class="tears"><Marks of={['0,0 -.4,4.5 0,9']} color="#4a9fe0" size={2.4} /></g></g>)}</>
}

/** The part of a piece around its face. */
const closeUp = (face: number) => {
  const { eyes, mouth, size } = parts(face).at, across = 25 * size, x = eyes.length === 1 ? 17.5 : 22.5, y = (eyes[0][1] + mouth[1]) / 2 - .5
  return `${x - across / 2} ${y - across / 2} ${across} ${across}`
}

/** A character on its own. `mood` is how it takes the result of a game. */
export const Portrait = ({ face, mood, shadow, bare, close }: { face: number; bare?: boolean; /** Only the face, for a small place. */ close?: boolean; mood?: 'won' | 'lost'; /** Only its shape, for a player who is not here yet. */ shadow?: boolean }) =>
  <svg class="critter" data-mood={mood} data-shadow={shadow} data-close={close} viewBox={close ? closeUp(face) : '2 -6 41 47'} aria-hidden="true">
    <Move at={[22.5, FLOOR]} as="stand">{shadow ? <image href={parts(face).image} width="45" height="45" /> : <><Critter face={face} bare={bare} {...(mood === 'won' ? { mouth: 'laugh' } as const : mood === 'lost' ? { mouth: 'bawl' } as const : {})} />{mood === 'lost' && <Tears face={face} />}</>}</Move>
  </svg>

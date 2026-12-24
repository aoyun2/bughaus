import type { ComponentChildren } from 'preact'
import { FACE_PARTS } from '../../shared/protocol'
import { loop, mark, scribble, TAKES, type Stroke } from './doodle'

export const RED = '#e3241b', INK = '#1d1912', YELLOW = '#ffd23f'
export type Point = [x: number, y: number]

/** Something the stylesheet moves. It turns and grows around `at`. */
export const Move = ({ at: [x, y], as, children }: { at: Point; as: string; children?: ComponentChildren }) => <g transform={`translate(${x} ${y})`}><g class={as}><g transform={`translate(${-x} ${-y})`}>{children}</g></g></g>

/** Marker lines. The stylesheet shows one take of them at a time. */
export const Marks = ({ of, size = 2.1, color = RED, halo }: { of: Stroke[]; size?: number; color?: string; /** A white edge, for lines that are not on a piece. */ halo?: boolean }) => <>{Array.from({ length: TAKES }, (_, take) => {
  const d = of.map(stroke => mark(stroke, take, size)).join('')
  return <g key={take} class={`take take-${take}`}>{halo && <path d={d} fill="#fff" stroke="#fff" stroke-width="2.2" stroke-linejoin="round" />}<path d={d} fill={color} /></g>
})}</>

/** The pieces are those of the board, on their square of 45. */
const PIECES = ['P', 'N', 'B', 'R', 'Q', 'K']
export const FLOOR = 40
/** Where the eyes and the mouth go on each piece, how big the face is, and the top of its head. The knight is seen from the side, and has one eye. */
interface Place { eyes: Point[]; mouth: Point; size: number; top: Point }
const PLACES: Place[] = [
  { eyes: [[19.2, 12.6], [25.8, 12.6]], mouth: [22.5, 18.6], size: .8, top: [22.5, 8.5] },
  { eyes: [[16, 16]], mouth: [13, 28.5], size: 1.2, top: [19, 8] },
  { eyes: [[17.8, 18.5], [27.2, 18.5]], mouth: [22.5, 25.5], size: 1, top: [22.5, 6] },
  { eyes: [[18, 18.5], [27, 18.5]], mouth: [22.5, 26], size: 1.1, top: [22.5, 9] },
  { eyes: [[17.3, 23], [27.7, 23]], mouth: [22.5, 30.5], size: 1.1, top: [22.5, 6.5] },
  { eyes: [[14.5, 19.5], [30.5, 19.5]], mouth: [22.5, 29.5], size: 1.35, top: [22.5, 6] },
]

const around = (r: number) => loop(0, 0, r)
/** Eyes, around the point (0, 0). The second is the right one. */
const EYES: [left: Stroke[], right: Stroke[]][] = [
  [[scribble(0, 0, 2.4, 3, 1)], [scribble(0, 0, 2.4, 3, 1)]],
  [[around(3.4), scribble(.9, .5, .8, 1, .8)], [around(2.2), scribble(.4, .3, .5, .6, .6)]],
  [['-2.2,-2.2 2.2,2.2', '2.2,-2.2 -2.2,2.2'], ['-2.2,-2.2 2.2,2.2', '2.2,-2.2 -2.2,2.2']],
  [['-3.2,-3.6 2.4,-1.8', scribble(.2, 1, 1.3, 1.6, .9)], ['3.2,-3.6 -2.4,-1.8', scribble(-.2, 1, 1.3, 1.6, .9)]],
  [['-2.8,.6 0,-1.6 2.8,.6'], ['-2.8,.6 0,-1.6 2.8,.6']],
  [[scribble(0, 0, 3, 3.4, 1)], [scribble(0, .3, .8, 1, .8)]],
  [['-3,-1.4 3,-1.2', scribble(0, .9, 1.4, 1.4, .9)], ['-3,-1.2 3,-1.4', scribble(0, .9, 1.4, 1.4, .9)]],
]
/** Mouths, around the point (0, 0). */
const MOUTHS = {
  flat: ['-3.6,.1 0,-.2 3.7,.2'],
  grin: ['-4.6,-1.4 -2.6,1.2 0,1.9 2.7,1 4.7,-1.6'],
  frown: ['-4,1.6 -2.4,-.5 0,-1.1 2.6,-.4 4.1,1.7'],
  teeth: ['-4.6,-1.4 -3,1.4 0,2.1 3,1.3 4.7,-1.5 0,-.9 -4.6,-1.4', '-.9,-.8 -.8,1.8', '1.5,-.9 1.4,1.7'],
  oh: [loop(0, 0, 1.7, 2.2)],
  wave: ['-4.6,.4 -3,-1.2 -1.6,.8 .1,-1 1.6,.9 3.1,-1 4.7,.6'],
  tongue: ['-4,-1 0,-.4 4.2,-1.2', '.2,-.4 .3,2.6 1.8,3.4 3,2.3 2.8,-.7'],
  smirk: ['-3.6,1 -.6,1.3 2.4,.2 4,-2'],
  fangs: ['-4.8,-.8 4.8,-1', '!-3.3,-.7 -2.4,2 -1.4,-.8', '!1.4,-.8 2.4,2 3.4,-.9'],
  laugh: ['-5,-2 5.1,-2.2 3.8,2.1 .3,3.9 -3.6,2.2 -5,-2', scribble(0, 1.7, 3.4, 1.6, .9)],
  bawl: ['-4.6,3.2 -3.8,-1.2 0,-2.9 3.9,-1.2 4.7,3.2 0,1.7 -4.6,3.2'],
} satisfies Record<string, Stroke[]>
export type Mouth = keyof typeof MOUTHS
const OWN_MOUTHS: Mouth[] = ['flat', 'grin', 'frown', 'teeth', 'oh', 'wave', 'tongue', 'smirk', 'fangs']

/** What else is drawn on some of them: around the top of the head, or around the mouth. */
const EXTRAS: { on: 'top' | 'mouth'; marks: Stroke[] }[] = [
  { on: 'top', marks: ['-7,3 -9.5,-1 -8,-6 -5,-2 -3.5,1', '7,3 9.5,-1 8,-6 5,-2 3.5,1'] },
  { on: 'top', marks: [loop(0, -5, 7, 2)] },
  { on: 'top', marks: ['!-5.5,2 0,-10 5.5,2 -5.5,2', '-3,-2.5 2,-5', scribble(0, -11, 2, 2, .9)] },
  { on: 'mouth', marks: ['0,-3.3 -2.5,-4.5 -6,-2.8 -9,-4.5 -8.5,-7', '0,-3.3 2.5,-4.5 6,-2.8 9,-4.5 8.5,-7'] },
  { on: 'top', marks: ['-5,2 -7,-4', '-2.5,1 -3,-6.5', '.5,1 1,-7', '3,1 5,-6', '5.5,2 9,-3.5'] },
  { on: 'mouth', marks: ['!-7,-2 -7,3 -5,7 -3.5,3.5 -1.5,8.5 0,4 2,8.5 3.5,3.5 5.5,7 7,3 7,-2'] },
  { on: 'top', marks: ['!-7,2 -8,-6 -3.5,-2 0,-8 3.5,-2 8,-6 7,2 -7,2'] },
]

/** What the number of a character stands for. About half have nothing more than a face. */
export function parts(face: number) {
  const [piece, black, eyes, mouth, extra] = FACE_PARTS.map((many, i) => Math.floor((face || 0) / FACE_PARTS.slice(0, i).reduce((a, b) => a * b, 1)) % many)
  return { image: `${import.meta.env.BASE_URL}piece/cburnett/${black ? 'b' : 'w'}${PIECES[piece]}.svg`, at: PLACES[piece], eyes, mouth: OWN_MOUTHS[mouth], extra: EXTRAS[extra], /** The marker that shows up on this piece. */ marker: black ? YELLOW : RED }
}

export const X_EYES = 2, ARCS = 4, TIRED = 6
export interface Pose { face: number; /** One of EYES by its number, or `none`. */ eyes?: number | 'none'; mouth?: Mouth | 'none'; bare?: boolean; children?: ComponentChildren }
/** A player's character: a piece from the board that someone has drawn a face on. The number says which, so that everyone sees the same one. */
export function Critter({ face, bare, children, ...pose }: Pose) {
  const it = parts(face), { eyes, mouth, size, top } = it.at, kind = pose.eyes ?? it.eyes, says = pose.mouth ?? it.mouth
  return <g>
    <image href={it.image} width="45" height="45" />
    {kind !== 'none' && eyes.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y}) scale(${size})`}><Marks of={EYES[kind][i]} color={it.marker} /></g>)}
    {says !== 'none' && <g transform={`translate(${mouth}) scale(${size})`}><Marks of={MOUTHS[says]} color={it.marker} /></g>}
    {!bare && it.extra && <g transform={`translate(${it.extra.on === 'top' ? top : mouth}) scale(${size})`}><Marks of={it.extra.marks} color={it.extra.on === 'top' ? RED : it.marker} halo={it.extra.on === 'top'} /></g>}
    {children}
  </g>
}

/** Tears that run down from the eyes. */
export function Tears({ face }: { face: number }) {
  const { eyes, size } = parts(face).at
  return <>{eyes.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y + 3}) scale(${size})`}><g class="tears"><Marks of={['-1,0 -1.6,5 -1,10', '1.3,.5 1.5,5 1.2,8.5']} color="#2f7fd6" size={1.7} /></g></g>)}</>
}

/** A character on its own. `mood` is how it takes the result of a game. */
export const Portrait = ({ face, mood, shadow, bare }: { face: number; bare?: boolean; mood?: 'won' | 'lost'; /** Only its shape, for a player who is not here yet. */ shadow?: boolean }) =>
  <svg class="critter" data-mood={mood} data-shadow={shadow} viewBox="2 -5 41 46" aria-hidden="true">
    <Move at={[22.5, FLOOR]} as="stand">{shadow ? <image href={parts(face).image} width="45" height="45" /> : <><Critter face={face} bare={bare} {...(mood === 'won' ? { mouth: 'laugh' } as const : mood === 'lost' ? { mouth: 'bawl' } as const : {})} />{mood === 'lost' && <Tears face={face} />}</>}</Move>
  </svg>

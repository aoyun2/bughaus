import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { partsOf } from '../../shared/protocol'
import { allDrawn, HIGH, LEFT, PAPER, pictureOf, spriteOf, TIMES, TOP, WIDE } from '../art/crayon'
import crownUrl from '../art/crayon/crown.webp'
import art from '../art/parts.json'
import { Acting, type Sent } from './Emote'
import { squash } from './moves'

export const INK = '#17140f', RED = '#e23b2a'
export type Point = [x: number, y: number]

/** Something the stylesheet moves. It turns and grows around `at`. */
export const Move = ({ at: [x, y], as, children }: { at: Point; as: string; children?: ComponentChildren }) => <g transform={`translate(${x} ${y})`}><g class={as}><g transform={`translate(${-x} ${-y})`}>{children}</g></g></g>

type Layers = [color: string, path: string][]
const PARTS = art.parts as unknown as Record<string, Layers>
/** A part with its own (0, 0) at `x`, `y`. It is made of paths, so it is sharp at any size. `color` is for one that has a single colour. */
export const Part = ({ name, x = 0, y = 0, size = 1, color }: { name: string; x?: number; y?: number; size?: number; color?: string }) =>
  <g transform={`translate(${x} ${y}) scale(${size})`}>{PARTS[name].map(([own, path], i) => <path key={i} d={path} fill={color ?? own} />)}</g>

/** The height the pieces stand at, on their square of 45. */
export const FLOOR = 40
const PIECES = ['P', 'R', 'B', 'Q', 'K', 'N']
/** The two halves of a piece, in red, yellow, black and white. The yellow is that of the dark squares, which is deeper than the table. Black is rubbed on lightly, so that the lines of a face and a black nameplate can be told from it. */
const WHITE = PAPER, GOLD = '#f5a50c', BLACK = '#544f47'
const PAINTS: [left: string, right: string][] = [[WHITE, WHITE], [RED, RED], [GOLD, GOLD], [WHITE, RED], [GOLD, WHITE], [RED, GOLD], [BLACK, WHITE], [GOLD, RED], [BLACK, BLACK], [WHITE, GOLD], [RED, WHITE], [WHITE, BLACK]]

export type Eye = 'almond' | 'ring' | 'lashes' | 'lid' | 'shut' | 'spot' | 'happy' | 'cross' | 'cross_left' | 'cross_right' | 'sad_left' | 'sad_right' | 'side' | 'wide' | 'squeeze_left' | 'squeeze_right' | 'held_left' | 'held_right'
export type Mouth = 'lips' | 'smile' | 'teeth' | 'zigzag' | 'small' | 'slant' | 'frown' | 'long' | 'open' | 'pressed' | 'purse' | 'wince' | 'grin' | 'haw'
/** Most pairs match. */
const EYES: [left: Eye, right: Eye][] = [['almond', 'almond'], ['ring', 'ring'], ['lashes', 'lashes'], ['lid', 'lid'], ['spot', 'spot'], ['happy', 'happy'], ['cross_left', 'cross_right'], ['sad_left', 'sad_right'], ['shut', 'shut'], ['almond', 'shut'], ['ring', 'spot'], ['spot', 'ring'], ['lid', 'almond'], ['cross_left', 'ring']]
const NOSES = ['left', 'right', 'corner', 'hook']
const MOUTHS: Mouth[] = ['lips', 'smile', 'teeth', 'zigzag', 'small', 'slant', 'frown', 'long']
/** Where the eyes go. Neither side is ever quite level with the other. */
const PLACES: [left: Point, right: Point][] = [[[-5, -2.6], [4.9, -2]], [[-5, -1.8], [4.9, -2.8]], [[-4.8, -3.1], [5, -2]]]

/** What the number of a character stands for. */
export function parts(number: number) {
  const [piece, paint, eyes, nose, mouth, place] = partsOf(number)
  const { shape, sides, face: [x, y, size] } = art.pieces[piece], letter = PIECES[piece]
  // How a piece stands also follows from its number: which way it faces, how far it leans and how wide it is. So does how it was coloured in. Another face or colour does not change that.
  const chance = (Math.imul(piece + place * 6 + 1, 0x9e3779b1) >>> 0) / 2 ** 32, flip = chance < .5, tilt = (chance * 16 % 1 - .5) * 17, wide = .92 + (chance * 256 % 1) * .18
  // A horse is drawn from the side, so it has one eye, and its mouth is on its muzzle.
  return { letter, shape, sides, drawing: { piece, time: (eyes + nose + mouth) % TIMES, colors: PAINTS[paint] }, paint: PAINTS[paint], eyes: EYES[eyes], nose: NOSES[nose], mouth: MOUTHS[mouth], place: PLACES[place], side: letter === 'N', flip, tilt, wide, drawn: { x, y, size }, /** The middle of the face as it is seen. */ at: { x: flip ? 45 - x : x, y, size } }
}

/** An expression instead of a character's own. */
export interface Look { eyes?: [left: Eye, right: Eye]; mouth?: Mouth }
export const LOOKS = {
  bawling: { eyes: ['sad_left', 'sad_right'], mouth: 'frown' }, laughing: { eyes: ['happy', 'happy'], mouth: 'open' }, kind: { eyes: ['happy', 'happy'], mouth: 'smile' }, out: { eyes: ['cross', 'cross'], mouth: 'long' },
  hurt: { eyes: ['held_left', 'held_right'], mouth: 'pressed' }, amazed: { eyes: ['wide', 'wide'], mouth: 'small' }, smug: { eyes: ['lid', 'lid'], mouth: 'wince' }, calm: { eyes: ['shut', 'shut'], mouth: 'wince' }, scared: { eyes: ['wide', 'wide'], mouth: 'zigzag' },
  judging: { eyes: ['side', 'side'] }, haw: { eyes: ['happy', 'happy'], mouth: 'haw' }, holding: { eyes: ['squeeze_left', 'squeeze_right'], mouth: 'purse' }, fine: { eyes: ['wide', 'wide'], mouth: 'grin' },
} satisfies Record<string, Look>

function Features({ it, look, color, large }: { it: ReturnType<typeof parts>; look: Look; color?: string; large?: boolean }) {
  const [left, right] = look.eyes ?? it.eyes, mouth = look.mouth ?? it.mouth, { x, y } = it.drawn, size = large && !it.side ? largeSize(it) : it.drawn.size
  if (it.side) return <g transform={`translate(${x} ${y}) scale(${size})`}><Part name={`eye-${left}`} color={color} x={large ? .6 : -.6} y={-2.6} size={large ? 1.95 : 1.35} /><Part name={`mouth-${mouth}`} color={color} x={large ? -9.4 : -10.4} y={10.4} size={large ? 1.45 : .95} /></g>
  const [[lx, ly], [rx, ry]] = it.place
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <Part name={`nose-${it.nose}`} color={color} x={.2} y={.6} /><Part name={`eye-${left}`} color={color} x={lx} y={ly} size={1.02} /><Part name={`eye-${right}`} color={color} x={rx} y={ry} size={.94} /><Part name={`mouth-${mouth}`} color={color} x={.5} y={7.4} size={.95} />
  </g>
}

/** Has the pictures of some characters made, before they are shown. */
export function prepare(faces: number[]) {
  for (const face of faces) pictureOf(parts(face).drawing)
  return allDrawn()
}

/** The same drawing on a canvas, for places that show very many characters. It covers the square from (-1, -3) to (46, 43), which is `size` pixels wide. */
export function paint(ctx: CanvasRenderingContext2D, face: number, size: number) {
  const it = parts(face), fill = (path: string, color: string) => { ctx.fillStyle = color; ctx.fill(new Path2D(path)) }
  const part = (name: string, x = 0, y = 0, size = 1, color?: string) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(size, size)
    for (const [own, path] of PARTS[name]) fill(path, color ?? own)
    ctx.restore()
  }
  const features = (color: string) => {
    const [one, two] = it.eyes, { x, y, size } = it.drawn
    ctx.save(); ctx.translate(x, y); ctx.scale(size, size)
    if (it.side) { part(`eye-${one}`, -.6, -2.6, 1.35, color); part(`mouth-${it.mouth}`, -10.4, 10.4, .95, color) }
    else {
      const [[lx, ly], [rx, ry]] = it.place
      part(`nose-${it.nose}`, .2, .6, 1, color); part(`eye-${one}`, lx, ly, 1.02, color); part(`eye-${two}`, rx, ry, .94, color); part(`mouth-${it.mouth}`, .5, 7.4, .95, color)
    }
    ctx.restore()
  }
  ctx.save()
  ctx.translate(22.5, FLOOR); ctx.rotate(it.tilt * Math.PI / 180); ctx.scale(it.wide, 2 - it.wide); ctx.translate(-22.5, -FLOOR)
  if (it.flip) { ctx.translate(45, 0); ctx.scale(-1, 1) }
  const drawn = spriteOf(it.drawing, size)
  if (drawn) ctx.drawImage(drawn, LEFT, TOP, WIDE, HIGH)
  else { fill(it.shape, PAPER); it.sides.forEach((side, i) => fill(side, it.paint[i])); part(`${it.letter}-line`) }
  features(INK)
  ctx.restore()
}

const MIRROR = 'translate(45 0) scale(-1 1)'
/** In a small picture the face takes up more of the piece. A horse already has large features there. */
const largeSize = ({ side, at: { size } }: ReturnType<typeof parts>) => (side ? size : size * 1.22)
let clips = 0
/** A piece without a face, drawn with crayon. It is in plain colours if the crayon has not arrived. */
function Body({ it: { letter, shape, sides, paint, drawing }, small }: { it: ReturnType<typeof parts>; small?: boolean }) {
  const picture = pictureOf(drawing, small)
  if (picture) return <image href={picture} x={LEFT} y={TOP} width={WIDE} height={HIGH} />
  return <><path d={shape} fill={PAPER} />{sides.map((side, i) => <path key={i} d={side} fill={paint[i]} />)}<Part name={`${letter}-line`} /></>
}
export interface Pose { face: number; look?: Look; /** With a larger face, so that the expression can be read in a small picture. */ large?: boolean; /** Less than about 45 px wide. That is quicker to draw, for lists. */ small?: boolean; /** Drawn in the space of the face, whose middle is (0, 0) and which goes about nine units to each side. */ children?: ComponentChildren }
/** A player's character: a chess piece as a child would draw it. The number says which, so that everyone sees the same one. */
export function Critter({ face, look = {}, large, small, children }: Pose) {
  const shown = useRef<number | null>(null)
  // Another character is only shown once it is drawn. Until then the one before stays, if there was one.
  if (pictureOf(parts(face).drawing, small) !== undefined) shown.current = face
  if (shown.current === null) return null
  const it = parts(shown.current), { x, y } = it.at, size = large ? largeSize(it) : it.at.size
  return <><g transform={it.flip ? MIRROR : undefined}>
    <Body it={it} small={small} />
    <Features it={it} look={look} large={large} />
    </g>{children && <g transform={`translate(${x} ${y}) scale(${size})`}>{children}</g>}</>
}

/** Tears that run down from the eyes, in the space of a face. */
export const Tears = () => <g class="tears"><Part name="tear" x={-5.6} y={2.8} size={1} /><Part name="tear" x={5.8} y={3.2} size={1} /></g>

/** Where a crown sits on each piece. That of a king is larger, so that it covers his cross. */
/** Where the crown sits on each piece, its size, how far it leans at most, and the point it leans about, which is the middle of a round head. */
const HEADS: Record<string, { at: Point; size: number; lean: number; about: Point }> = {
  P: { at: [22, 6], size: .84, lean: 20, about: [0, 8] }, R: { at: [13, 6.6], size: .74, lean: 17, about: [0, 0] }, B: { at: [24.2, 12.8], size: .72, lean: 9, about: [0, -9] },
  N: { at: [17.4, 6.9], size: .84, lean: 12, about: [0, 0] }, Q: { at: [24.4, 15.4], size: .9, lean: 11, about: [0, -9] }, K: { at: [22.7, 11.8], size: .98, lean: 9, about: [0, 2] },
}
/** The crown of a host, a little crooked, and not the same on everyone. On a queen and a bishop it hangs over the tip, whose ball is on top of it, and on a rook it hangs on a corner. */
export function Crown({ face }: { face: number }) {
  const { letter, flip } = parts(face), { at: [x, y], size, lean, about: [px, py] } = HEADS[letter], tilt = lean * (letter === 'R' ? (flip ? 1 : -1) : [-1, .75, 1, -.7][Math.floor(face / 7) % 4])
  const crown = <image href={crownUrl} x={-13} y={-15} width={26} height={20} transform={`translate(${flip ? 45 - x : x} ${y}) rotate(${tilt.toFixed(1)} ${px} ${py}) scale(${size})`} />
  // Under the crown of a king is the dip in his head, which would leave two small holes.
  return letter === 'K' ? <><path d="M18 11.4H28L23 14.6z" fill={INK} transform={flip ? MIRROR : undefined} />{crown}</> : crown
}

/** All of the space of a king but his cross, which would stick out from behind a crown. */
const WITHOUT_CROSS = 'M-20-20H65V65H-20zM16-20V10.6H31.5V-20z'

/** Deals out the ways to stand about, so that characters next to each other never do the same thing at the same time. */
let dealt = Math.floor(Math.random() * 7)
function nextIdle() {
  dealt = (dealt + 3) % 7
  const pace = 3.2 + Math.random() * 3.4
  return { kind: dealt, style: { '--pace': `${pace.toFixed(2)}s`, '--late': `${(-Math.random() * pace).toFixed(2)}s` } }
}

/** A character on its own. `mood` is how it takes the result of a game. */
export function Portrait({ face, look, mood, shadow, crowned, small }: { face: number; /** Less than about 45 px wide. */ small?: boolean; /** The host wears a crown. */ crowned?: boolean; /** An expression instead of their own. */ look?: Look; mood?: 'won' | 'lost'; /** Only its shape, for a player who is not here yet. */ shadow?: boolean }) {
  const { shape, letter, flip, tilt, wide } = parts(face), [idle] = useState(nextIdle), [clip] = useState(() => `crowned-${++clips}`), piece = shadow ? <g transform={flip ? MIRROR : undefined}><path d={shape} fill={INK} /><Part name={`${letter}-line`} /></g>
    : mood === 'lost' ? <Critter face={face} look={LOOKS.bawling}><Tears /></Critter> : <Critter face={face} small={small} look={look ?? (mood && LOOKS.laughing)} />
  return <svg class="critter" data-mood={mood} data-shadow={shadow} data-idle={idle.kind} style={idle.style} viewBox="-1 -3 47 46" aria-hidden="true">
    <Move at={[22.5, FLOOR]} as="stand"><g transform={`translate(22.5 ${FLOOR}) rotate(${tilt.toFixed(1)}) scale(${wide.toFixed(3)} ${(2 - wide).toFixed(3)}) translate(-22.5 ${-FLOOR})`}>{crowned && letter === 'K' ? <><clipPath id={clip}><path clip-rule="evenodd" d={WITHOUT_CROSS} transform={flip ? MIRROR : undefined} /></clipPath><g clip-path={`url(#${clip})`}>{piece}</g></> : piece}{crowned && <Crown face={face} />}</g></Move>
  </svg>
}

const POKED: Look[] = [LOOKS.amazed, LOOKS.haw, LOOKS.judging, LOOKS.fine, LOOKS.holding, LOOKS.scared, LOOKS.smug]
/** A character that is squashed and pulls a face when it is touched. */
export function Poke({ face, name, away, crowned, sent = null, onOpen }: { face: number; name: string; crowned?: boolean; /** The emote that takes its place. */ sent?: Sent | null; /** They have lost their connection. */ away?: boolean; /** What a tap opens, once the character has been squashed. */ onOpen?: (by: Element) => void }) {
  const [look, pull] = useState<Look>(), button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!look) return
    const timer = setTimeout(() => pull(undefined), 1100)
    return () => clearTimeout(timer)
  }, [look])
  const touch = () => {
    const others = POKED.filter(other => other !== look)
    pull(others[Math.floor(Math.random() * others.length)])
    squash(button.current!)
  }
  return <button type="button" class="poke" ref={button} aria-label={name} data-away={away} onPointerDown={touch} onClick={onOpen && (event => onOpen(event.currentTarget))}><Acting sent={sent}><Portrait face={face} crowned={crowned} look={look ?? (away ? LOOKS.calm : undefined)} /></Acting></button>
}

import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { partsOf } from '../../shared/protocol'
import art from '../art/parts.json'
import sheetUrl from '../art/parts.webp'
import { Acting, type Sent } from './Emote'
import { squash } from './moves'

export const INK = '#17140f', RED = '#e23b2a'
const PAPER = '#fffdf6'
export type Point = [x: number, y: number]

/** Something the stylesheet moves. It turns and grows around `at`. */
export const Move = ({ at: [x, y], as, children }: { at: Point; as: string; children?: ComponentChildren }) => <g transform={`translate(${x} ${y})`}><g class={as}><g transform={`translate(${-x} ${-y})`}>{children}</g></g></g>

/** A part with its own (0, 0) at `x`, `y`. What is in one colour is a path, and the rest is on a sheet of pictures. */
export function Part({ name, x = 0, y = 0, size = 1, color = INK }: { name: string; x?: number; y?: number; size?: number; color?: string }) {
  const path = (art.paths as Record<string, string>)[name]
  if (path) return <path d={path} fill={color} transform={`translate(${x} ${y}) scale(${size})`} />
  const [left, top, width, height, x0, y0, x1, y1] = (art.parts as Record<string, number[]>)[name]
  return <svg x={x + x0 * size} y={y + y0 * size} width={(x1 - x0) * size} height={(y1 - y0) * size} viewBox={`${left} ${top} ${width} ${height}`} preserveAspectRatio="none"><image href={sheetUrl} width={art.size[0]} height={art.size[1]} /></svg>
}

/** The height the pieces stand at, on their square of 45. */
export const FLOOR = 40
const PIECES = ['P', 'R', 'B', 'Q', 'K', 'N']
/** The two halves of a piece, in red, yellow, black and white. The yellow is that of the dark squares, which is deeper than the table. */
const WHITE = PAPER, GOLD = '#f5a50c', BLACK = '#25211b'
const PAINTS: [left: string, right: string][] = [[WHITE, WHITE], [RED, RED], [GOLD, GOLD], [WHITE, RED], [GOLD, WHITE], [RED, GOLD], [BLACK, WHITE], [GOLD, RED], [BLACK, BLACK], [WHITE, GOLD], [RED, WHITE], [WHITE, BLACK]]

export type Eye = 'almond' | 'ring' | 'lashes' | 'lid' | 'shut' | 'spot' | 'happy' | 'cross' | 'cross_left' | 'cross_right' | 'sad_left' | 'sad_right' | 'side' | 'wide' | 'squeeze_left' | 'squeeze_right' | 'held_left' | 'held_right'
export type Mouth = 'lips' | 'smile' | 'teeth' | 'zigzag' | 'small' | 'slant' | 'frown' | 'long' | 'open' | 'pressed' | 'purse' | 'wince' | 'grin' | 'haw'
/** Most pairs match. */
const EYES: [left: Eye, right: Eye][] = [['almond', 'almond'], ['ring', 'ring'], ['lashes', 'lashes'], ['lid', 'lid'], ['spot', 'spot'], ['happy', 'happy'], ['cross_left', 'cross_right'], ['sad_left', 'sad_right'], ['shut', 'shut'], ['almond', 'shut'], ['ring', 'spot'], ['spot', 'ring'], ['lid', 'almond'], ['cross_left', 'ring']]
const NOSES = ['left', 'right', 'corner', 'hook']
const MOUTHS: Mouth[] = ['lips', 'smile', 'teeth', 'zigzag', 'small', 'slant', 'frown', 'long']
/** Where the eyes go. Neither side is ever quite level with the other. */
const PLACES: [left: Point, right: Point][] = [[[-5, -2.6], [4.9, -2]], [[-5, -1.8], [4.9, -2.8]], [[-4.8, -3.1], [5, -2]]]

/** The colour on one side. Black has no gaps, because a white face could not be told from them. */
const onSide = ({ solid, coloured }: { solid: string; coloured: string }, color: string) => (color === BLACK ? solid : coloured)

/** What the number of a character stands for. */
export function parts(number: number) {
  const [piece, paint, eyes, nose, mouth, place] = partsOf(number)
  const { shape, colour, face: [x, y, size] } = art.pieces[piece], letter = PIECES[piece]
  // How a piece stands also follows from its number: which way it faces, how far it leans and how wide it is. So does how it was coloured in. Another face or colour does not change that.
  const chance = (Math.imul(piece + place * 6 + 1, 0x9e3779b1) >>> 0) / 2 ** 32, flip = chance < .5, tilt = (chance * 16 % 1 - .5) * 17, wide = .92 + (chance * 256 % 1) * .18
  // A horse is drawn from the side, so it has one eye, and its mouth is on its muzzle.
  return { letter, shape, /** The two sides, each coloured in with a crayon that does not quite follow the lines. */ sides: colour[(eyes + nose + mouth) % colour.length].map(([solid, gaps]) => ({ solid, coloured: solid + gaps })), paint: PAINTS[paint], eyes: EYES[eyes], nose: NOSES[nose], mouth: MOUTHS[mouth], place: PLACES[place], side: letter === 'N', flip, tilt, wide, drawn: { x, y, size }, /** The middle of the face as it is seen. */ at: { x: flip ? 45 - x : x, y, size } }
}

/** An expression instead of a character's own. */
export interface Look { eyes?: [left: Eye, right: Eye]; mouth?: Mouth }
export const LOOKS = {
  bawling: { eyes: ['sad_left', 'sad_right'], mouth: 'frown' }, laughing: { eyes: ['happy', 'happy'], mouth: 'open' }, kind: { eyes: ['happy', 'happy'], mouth: 'smile' }, out: { eyes: ['cross', 'cross'], mouth: 'long' },
  hurt: { eyes: ['held_left', 'held_right'], mouth: 'pressed' }, amazed: { eyes: ['wide', 'wide'], mouth: 'small' }, smug: { eyes: ['lid', 'lid'], mouth: 'wince' }, calm: { eyes: ['shut', 'shut'], mouth: 'wince' }, scared: { eyes: ['wide', 'wide'], mouth: 'zigzag' },
  judging: { eyes: ['side', 'side'] }, haw: { eyes: ['happy', 'happy'], mouth: 'haw' }, holding: { eyes: ['squeeze_left', 'squeeze_right'], mouth: 'purse' }, fine: { eyes: ['wide', 'wide'], mouth: 'grin' },
} satisfies Record<string, Look>

function Features({ it, look, color, large }: { it: ReturnType<typeof parts>; look: Look; color: string; large?: boolean }) {
  const [left, right] = look.eyes ?? it.eyes, mouth = look.mouth ?? it.mouth, { x, y } = it.drawn, size = large && !it.side ? largeSize(it) : it.drawn.size
  if (it.side) return <g transform={`translate(${x} ${y}) scale(${size})`}><Part name={`eye-${left}`} color={color} x={large ? .6 : -.6} y={-2.6} size={large ? 1.95 : 1.35} /><Part name={`mouth-${mouth}`} color={color} x={large ? -9.4 : -10.4} y={10.4} size={large ? 1.45 : .95} /></g>
  const [[lx, ly], [rx, ry]] = it.place
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <Part name={`nose-${it.nose}`} color={color} x={.2} y={.6} /><Part name={`eye-${left}`} color={color} x={lx} y={ly} size={1.02} /><Part name={`eye-${right}`} color={color} x={rx} y={ry} size={.94} /><Part name={`mouth-${mouth}`} color={color} x={.5} y={7.4} size={.95} />
  </g>
}

/** The same drawing on a canvas, for places that show very many characters. It covers the square from (-1, -3) to (46, 43). */
export function paint(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, face: number) {
  const it = parts(face), sides = it.sides.map((side, i) => new Path2D(onSide(side, it.paint[i])))
  const part = (name: string, x = 0, y = 0, size = 1, color = INK) => {
    const path = (art.paths as Record<string, string>)[name]
    if (path) { ctx.save(); ctx.translate(x, y); ctx.scale(size, size); ctx.fillStyle = color; ctx.fill(new Path2D(path)); ctx.restore(); return }
    const [sx, sy, width, height, x0, y0, x1, y1] = (art.parts as Record<string, number[]>)[name]
    ctx.drawImage(sheet, sx, sy, width, height, x + x0 * size, y + y0 * size, (x1 - x0) * size, (y1 - y0) * size)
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
  ctx.fillStyle = PAPER; ctx.fill(new Path2D(it.shape))
  it.paint.forEach((color, i) => { ctx.fillStyle = color; if (color !== WHITE) ctx.fill(sides[i]) })
  part(`${it.letter}-wax`); part(`${it.letter}-line`)
  features(INK)
  // On black the face is white.
  const dark = new Path2D()
  it.paint.forEach((color, i) => { if (color === BLACK) dark.addPath(new Path2D(it.sides[i].solid)) })
  if (it.paint.includes(BLACK)) { ctx.clip(dark); features(PAPER) }
  ctx.restore()
}

const MIRROR = 'translate(45 0) scale(-1 1)'
/** In a small picture the face takes up more of the piece. A horse already has large features there. */
const largeSize = ({ side, at: { size } }: ReturnType<typeof parts>) => (side ? size : size * 1.22)
let clips = 0
/** A piece without a face. The paper is under all of it, and what is white has no colour on it. */
const Body = ({ it: { letter, shape, sides, paint } }: { it: ReturnType<typeof parts> }) => <>
  <path d={shape} fill={PAPER} />{sides.map((side, i) => paint[i] !== WHITE && <path key={i} d={onSide(side, paint[i])} fill={paint[i]} />)}<Part name={`${letter}-wax`} /><Part name={`${letter}-line`} />
</>
export interface Pose { face: number; look?: Look; /** With a larger face, so that the expression can be read in a small picture. */ large?: boolean; /** Drawn in the space of the face, whose middle is (0, 0) and which goes about nine units to each side. */ children?: ComponentChildren }
/** A player's character: a chess piece as a child would draw it. The number says which, so that everyone sees the same one. */
export function Critter({ face, look = {}, large, children }: Pose) {
  const it = parts(face), [clip] = useState(() => `piece-${++clips}`), { x, y } = it.at, size = large ? largeSize(it) : it.at.size
  return <><g transform={it.flip ? MIRROR : undefined}>
    <Body it={it} />
    <Features it={it} look={look} color={INK} large={large} />
    {/* On black the face is white. */}
    {it.paint.includes(BLACK) && <><clipPath id={clip}>{it.sides.map((side, i) => it.paint[i] === BLACK && <path key={i} d={side.solid} />)}</clipPath><g clip-path={`url(#${clip})`}><Features it={it} look={look} color={PAPER} large={large} /></g></>}
    </g>{children && <g transform={`translate(${x} ${y}) scale(${size})`}>{children}</g>}</>
}

/** Tears that run down from the eyes, in the space of a face. */
export const Tears = () => <g class="tears"><Part name="tear" x={-5.6} y={2.8} size={1} /><Part name="tear" x={5.8} y={3.2} size={1} /></g>

/** Where a crown sits on each piece. That of a king is larger, so that it covers his cross. */
const HEADS: Record<string, Point> = { P: [22, 6.4], R: [22.8, 8.6], B: [24, 9.4], N: [17.4, 8.4], Q: [22.5, 13.4], K: [22.5, 11.6] }
/** A crown on the head of a piece. The middle spike of a queen goes through hers: it is in front of the points and behind the band. */
export function Crown({ face }: { face: number }) {
  const it = parts(face), { letter, flip } = it, [clip] = useState(() => `spike-${++clips}`), [x, y] = HEADS[letter], size = letter === 'K' ? .98 : .84
  const crown = <Part name="crown" x={flip ? 45 - x : x} y={y} size={size} />
  if (letter !== 'Q') return crown
  return <>{crown}<clipPath id={clip}><path d={`M14-6H31V${y - 1.5 * size}H14z`} /></clipPath>
    <g clip-path={`url(#${clip})`}><g transform={flip ? MIRROR : undefined}><Body it={it} /></g></g></>
}

/** Deals out the ways to stand about, so that characters next to each other never do the same thing at the same time. */
let dealt = Math.floor(Math.random() * 7)
function nextIdle() {
  dealt = (dealt + 3) % 7
  const pace = 3.2 + Math.random() * 3.4
  return { kind: dealt, style: { '--pace': `${pace.toFixed(2)}s`, '--late': `${(-Math.random() * pace).toFixed(2)}s` } }
}

/** A character on its own. `mood` is how it takes the result of a game. */
export function Portrait({ face, look, mood, shadow, crowned }: { face: number; /** The host wears a crown. */ crowned?: boolean; /** An expression instead of their own. */ look?: Look; mood?: 'won' | 'lost'; /** Only its shape, for a player who is not here yet. */ shadow?: boolean }) {
  const { shape, letter, flip, tilt, wide } = parts(face), [idle] = useState(nextIdle), piece = shadow ? <g transform={flip ? MIRROR : undefined}><path d={shape} fill={INK} /><Part name={`${letter}-line`} /></g>
    : mood === 'lost' ? <Critter face={face} look={LOOKS.bawling}><Tears /></Critter> : <Critter face={face} look={look ?? (mood && LOOKS.laughing)} />
  return <svg class="critter" data-mood={mood} data-shadow={shadow} data-idle={idle.kind} style={idle.style} viewBox="-1 -3 47 46" aria-hidden="true">
    <Move at={[22.5, FLOOR]} as="stand"><g transform={`translate(22.5 ${FLOOR}) rotate(${tilt.toFixed(1)}) scale(${wide.toFixed(3)} ${(2 - wide).toFixed(3)}) translate(-22.5 ${-FLOOR})`}>{piece}{crowned && <Crown face={face} />}</g></Move>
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

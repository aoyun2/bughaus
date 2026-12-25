import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { partsOf } from '../../shared/protocol'
import art from '../art/parts.json'
import sheetUrl from '../art/parts.webp'
import { act } from './moves'

export const INK = '#17140f', RED = '#e23b2a'
const PAPER = '#fffdf6'
export type Point = [x: number, y: number]

/** Something the stylesheet moves. It turns and grows around `at`. */
export const Move = ({ at: [x, y], as, children }: { at: Point; as: string; children?: ComponentChildren }) => <g transform={`translate(${x} ${y})`}><g class={as}><g transform={`translate(${-x} ${-y})`}>{children}</g></g></g>

/** A part from the sheet, with its own (0, 0) at `x`, `y`. */
export function Part({ name, x = 0, y = 0, size = 1 }: { name: string; x?: number; y?: number; size?: number }) {
  const [left, top, width, height, x0, y0, x1, y1] = (art.parts as Record<string, number[]>)[name]
  return <svg x={x + x0 * size} y={y + y0 * size} width={(x1 - x0) * size} height={(y1 - y0) * size} viewBox={`${left} ${top} ${width} ${height}`} preserveAspectRatio="none"><image href={sheetUrl} width={art.size[0]} height={art.size[1]} /></svg>
}

/** The height the pieces stand at, on their square of 45. */
export const FLOOR = 40
const PIECES = ['P', 'R', 'B', 'Q', 'K', 'N']
/** The two halves of a piece, in red, yellow, black and white. */
const WHITE = PAPER, GOLD = '#fcbf1a', BLACK = '#25211b'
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
  const { shape, split, face: [x, y, size] } = art.pieces[piece], letter = PIECES[piece]
  // How a piece stands also follows from its number: which way it faces, how far it leans and how wide it is. Another face or colour does not change that.
  const chance = (Math.imul(piece + place * 6 + 1, 0x9e3779b1) >>> 0) / 2 ** 32, flip = chance < .5, tilt = (chance * 16 % 1 - .5) * 17, wide = .92 + (chance * 256 % 1) * .18
  // A horse is drawn from the side, so it has one eye, and its mouth is on its muzzle.
  return { letter, shape, split, paint: PAINTS[paint], eyes: EYES[eyes], nose: NOSES[nose], mouth: MOUTHS[mouth], place: PLACES[place], side: letter === 'N', flip, tilt, wide, drawn: { x, y, size }, /** The middle of the face as it is seen. */ at: { x: flip ? 45 - x : x, y, size } }
}

/** An expression instead of a character's own. */
export interface Look { eyes?: [left: Eye, right: Eye]; mouth?: Mouth }
export const LOOKS = {
  bawling: { eyes: ['sad_left', 'sad_right'], mouth: 'frown' }, laughing: { eyes: ['happy', 'happy'], mouth: 'open' }, kind: { eyes: ['happy', 'happy'], mouth: 'smile' }, out: { eyes: ['cross', 'cross'], mouth: 'long' },
  hurt: { eyes: ['held_left', 'held_right'], mouth: 'pressed' }, blank: { eyes: ['spot', 'spot'], mouth: 'long' }, amazed: { eyes: ['wide', 'wide'], mouth: 'small' }, smug: { eyes: ['lid', 'lid'], mouth: 'wince' }, calm: { eyes: ['shut', 'shut'], mouth: 'wince' }, scared: { eyes: ['wide', 'wide'], mouth: 'zigzag' },
  judging: { eyes: ['side', 'side'], mouth: 'long' }, haw: { eyes: ['happy', 'happy'], mouth: 'haw' }, holding: { eyes: ['squeeze_left', 'squeeze_right'], mouth: 'purse' }, fine: { eyes: ['wide', 'wide'], mouth: 'grin' },
} satisfies Record<string, Look>

function Features({ it, look, tone, plain }: { it: ReturnType<typeof parts>; look: Look; tone: string; plain?: boolean }) {
  const [left, right] = look.eyes ?? it.eyes, mouth = look.mouth ?? it.mouth, { x, y } = it.drawn, size = plain && !it.side ? plainSize(it) : it.drawn.size
  if (it.side) return <g transform={`translate(${x} ${y}) scale(${size})`}><Part name={`eye-${left}${tone}`} x={plain ? .6 : -.6} y={-2.6} size={plain ? 1.95 : 1.35} /><Part name={`mouth-${mouth}${tone}`} x={plain ? -9.4 : -10.4} y={10.4} size={plain ? 1.45 : .95} /></g>
  const [[lx, ly], [rx, ry]] = it.place
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <Part name={`nose-${plain ? 'hook' : it.nose}${tone}`} x={.2} y={.6} /><Part name={`eye-${left}${tone}`} x={lx} y={ly} size={1.02} /><Part name={`eye-${right}${tone}`} x={rx} y={ry} size={.94} /><Part name={`mouth-${mouth}${tone}`} x={.5} y={7.4} size={.95} />
  </g>
}

/** The same drawing on a canvas, for places that show very many characters. It covers the square from (-1, -3) to (46, 43). */
export function paint(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, face: number) {
  const it = parts(face), shape = new Path2D(it.shape), split = new Path2D(it.split), [left, right] = it.paint, dark = [left === BLACK, right === BLACK]
  const part = (name: string, x = 0, y = 0, size = 1) => {
    const [sx, sy, width, height, x0, y0, x1, y1] = (art.parts as Record<string, number[]>)[name]
    ctx.drawImage(sheet, sx, sy, width, height, x + x0 * size, y + y0 * size, (x1 - x0) * size, (y1 - y0) * size)
  }
  const features = (tone: string) => {
    const [one, two] = it.eyes, { x, y, size } = it.drawn
    ctx.save(); ctx.translate(x, y); ctx.scale(size, size)
    if (it.side) { part(`eye-${one}${tone}`, -.6, -2.6, 1.35); part(`mouth-${it.mouth}${tone}`, -10.4, 10.4, .95) }
    else {
      const [[lx, ly], [rx, ry]] = it.place
      part(`nose-${it.nose}${tone}`, .2, .6); part(`eye-${one}${tone}`, lx, ly, 1.02); part(`eye-${two}${tone}`, rx, ry, .94); part(`mouth-${it.mouth}${tone}`, .5, 7.4, .95)
    }
    ctx.restore()
  }
  ctx.save()
  ctx.translate(22.5, FLOOR); ctx.rotate(it.tilt * Math.PI / 180); ctx.scale(it.wide, 2 - it.wide); ctx.translate(-22.5, -FLOOR)
  if (it.flip) { ctx.translate(45, 0); ctx.scale(-1, 1) }
  ctx.fillStyle = PAPER; ctx.fill(shape)
  ctx.save(); ctx.translate(.7, .5); ctx.fillStyle = left; ctx.fill(shape)
  if (left !== right) { ctx.clip(shape); ctx.fillStyle = right; ctx.fill(split) }
  ctx.restore()
  part(`${it.letter}-wax`); part(`${it.letter}-line`)
  if (!dark[0] || !dark[1]) features('')
  if (dark[0] || dark[1]) {
    ctx.clip(shape)
    if (!dark[0]) ctx.clip(split)
    else if (!dark[1]) ctx.clip(new Path2D(`M-5-8H50V50H-5z${it.split}`), 'evenodd')
    features('-w')
  }
  ctx.restore()
}

const MIRROR = 'translate(45 0) scale(-1 1)'
/** In a small picture the face takes up more of the piece. A horse already has large features there. */
const plainSize = ({ side, at: { size } }: ReturnType<typeof parts>) => (side ? size : size * 1.22)
let clips = 0
export interface Pose { face: number; look?: Look; /** One colour and a small nose, so that the expression can be read in a small picture. */ plain?: boolean; /** Drawn in the space of the face, whose middle is (0, 0) and which goes about nine units to each side. */ children?: ComponentChildren }
/** A player's character: a chess piece as a child would draw it. The number says which, so that everyone sees the same one. */
export function Critter({ face, look = {}, plain, children }: Pose) {
  const it = parts(face), clip = `piece-${++clips}`, { x, y } = it.at, size = plain ? plainSize(it) : it.at.size, [one, two] = it.paint, strong = one === BLACK || one === WHITE ? two : one, only = strong === BLACK ? WHITE : strong, [left, right] = plain ? [only, only] : it.paint, dark = left === BLACK || right === BLACK
  return <><g transform={it.flip ? MIRROR : undefined}>
    <clipPath id={clip}><path d={it.shape} /></clipPath>
    {/* The colour is a little off the line, with paper under all of it. */}
    <path d={it.shape} fill={PAPER} />
    <g transform="translate(.7 .5)"><path d={it.shape} fill={left} />{left !== right && <g clip-path={`url(#${clip})`}><path d={it.split} fill={right} /></g>}</g>
    <Part name={`${it.letter}-wax`} />
    <Part name={`${it.letter}-line`} />
    {left !== BLACK || right !== BLACK ? <Features it={it} look={look} tone="" plain={plain} /> : null}
    {/* On black the face is white. */}
    {dark && <g clip-path={`url(#${clip})`}><Half split={it.split} right={right === BLACK} left={left === BLACK} id={`${clip}-half`}><Features it={it} look={look} tone="-w" plain={plain} /></Half></g>}
    </g>{children && <g transform={`translate(${x} ${y}) scale(${size})`}>{children}</g>}</>
}

/** Shows only what is on the black side of a piece. */
const Half = ({ split, left, right, id, children }: { split: string; left: boolean; right: boolean; id: string; children: ComponentChildren }) => left && right ? <>{children}</>
  : <><clipPath id={id}><path d={right ? split : `M-5-8H50V50H-5z${split}`} clip-rule="evenodd" /></clipPath><g clip-path={`url(#${id})`}>{children}</g></>

/** Tears that run down from the eyes, in the space of a face. */
export const Tears = () => <g class="tears"><Part name="tear" x={-5.6} y={2.8} size={1} /><Part name="tear" x={5.8} y={3.2} size={1} /></g>

/** A character on its own. `mood` is how it takes the result of a game. */
export function Portrait({ face, look, mood, shadow }: { face: number; /** An expression instead of their own. */ look?: Look; mood?: 'won' | 'lost'; /** Only its shape, for a player who is not here yet. */ shadow?: boolean }) {
  const { shape, letter, flip, tilt, wide } = parts(face), piece = shadow ? <g transform={flip ? MIRROR : undefined}><path d={shape} fill={INK} /><Part name={`${letter}-line`} /></g>
    : mood === 'lost' ? <Critter face={face} look={LOOKS.bawling}><Tears /></Critter> : <Critter face={face} look={look ?? (mood && LOOKS.laughing)} />
  return <svg class="critter" data-mood={mood} data-shadow={shadow} viewBox="-1 -3 47 46" aria-hidden="true">
    <Move at={[22.5, FLOOR]} as="stand"><g transform={`translate(22.5 ${FLOOR}) rotate(${tilt.toFixed(1)}) scale(${wide.toFixed(3)} ${(2 - wide).toFixed(3)}) translate(-22.5 ${-FLOOR})`}>{piece}</g></Move>
  </svg>
}

/** One choice for one part of a character, alone and as large as its tile: a bare piece, a pair of colours, eyes, a nose or a mouth. `lit` is for a dark background. */
export function Feature({ part, choice, face, lit }: { part: number; choice: number; /** The character it is for, which may face the other way. */ face: number; lit: boolean }) {
  const { side, flip } = parts(face), tone = lit ? '-w' : ''
  const draw = (box: string, children: ComponentChildren) => <svg class="feature" viewBox={box} style={flip ? { transform: 'scaleX(-1)' } : undefined} aria-hidden="true">{children}</svg>
  /** Marks from the sheet, on a square that just holds them. `least` keeps a dot from filling the tile. */
  const fit = (least: number, ...marks: { name: string; x?: number }[]) => {
    const boxes = marks.map(({ name, x = 0 }) => { const [, , , , x0, y0, x1, y1] = (art.parts as Record<string, number[]>)[name + tone]; return [x + x0, y0, x + x1, y1] })
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...boxes.map(box => box[i]))), size = Math.max(least, x1 - x0, y1 - y0) * .84
    return draw([(x0 + x1 - size) / 2, (y0 + y1 - size) / 2, size, size].join(' '), marks.map(({ name, x }) => <Part key={`${name}${x}`} name={name + tone} x={x} />))
  }
  if (part === 0) return draw('-1 -3 47 46', <><path d={art.pieces[choice].shape} fill={PAPER} /><Part name={`${PIECES[choice]}-line`} /></>)
  if (part === 1) {
    const [left, right] = PAINTS[choice], blot = 'M20.4 3.2C31 2.3 37.8 9.4 37.3 19.6 36.9 30.4 30.6 37.2 19.8 37 9.2 36.8 2.9 30.2 3.1 19.8 3.3 9.6 9.9 4 20.4 3.2Z'
    return draw('0 0 40 40', <><clipPath id={`paint-${choice}`}><path d={blot} /></clipPath><g clip-path={`url(#paint-${choice})`}><path d="M0 0H40V40H0Z" fill={left} /><path d="M20.6 0C19.4 13 21.4 26 19.6 40H40V0Z" fill={right} /></g><path d={blot} fill="none" stroke={lit ? PAPER : INK} stroke-width="2.6" /></>)
  }
  if (part === 2) return side ? fit(7.5, { name: `eye-${EYES[choice][0]}` }) : fit(15, { name: `eye-${EYES[choice][0]}`, x: -4.6 }, { name: `eye-${EYES[choice][1]}`, x: 4.6 })
  return part === 3 ? fit(7, { name: `nose-${NOSES[choice]}` }) : fit(8, { name: `mouth-${MOUTHS[choice]}` })
}

const POKED: Look[] = [LOOKS.amazed, LOOKS.haw, LOOKS.judging, LOOKS.fine, LOOKS.holding, LOOKS.scared, LOOKS.smug]
/** A character that jumps and pulls a face when it is touched. */
export function Poke({ face, name }: { face: number; name: string }) {
  const [look, pull] = useState<Look>(), button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!look) return
    const timer = setTimeout(() => pull(undefined), 1100)
    return () => clearTimeout(timer)
  }, [look])
  const touch = () => {
    const others = POKED.filter(other => other !== look)
    pull(others[Math.floor(Math.random() * others.length)])
    act(button.current!, 'jump', 'twirl', 'tumble', 'wobble', 'flatten', 'hop', 'sneeze', 'peer')
  }
  return <button type="button" class="poke" ref={button} aria-label={name} onPointerDown={touch}><Portrait face={face} look={look} /></button>
}

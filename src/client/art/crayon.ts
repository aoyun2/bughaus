import { signal, type Signal } from '@preact/signals'
import { loadImage } from '../board/theme'
import { png } from './png'
import pawn from './crayon/P.webp'
import rook from './crayon/R.webp'
import bishop from './crayon/B.webp'
import queen from './crayon/Q.webp'
import king from './crayon/K.webp'
import knight from './crayon/N.webp'

/** The crayon drawing of each piece, in the order of the pieces in parts.json. A sheet has the shape of the piece, its lines, then both sides for each way to colour it in, then all of it for each way. It is white where there is something. art/make.py makes them. */
const SHEETS = [pawn, rook, bishop, queen, king, knight]
/** The part of a piece's space that a drawing covers, and how many pixels it has to a unit. */
export const LEFT = -2, TOP = -3, WIDE = 47, HIGH = 46
const FINE = 12, DUST = 16
/** How many ways there are to colour a piece in. */
export const TIMES = 2

export const PAPER = '#fffdf6'
const LINES = '#17140f'

export interface Drawing { piece: number; /** Which way it is coloured in. */ time: number; colors: [left: string, right: string] }
const keyOf = ({ piece, time, colors }: Drawing, small = false) => [piece, time, ...colors, small].join()
/** How many times smaller the small pictures are. They are for lists, where there can be hundreds of characters. */
const SMALLER = 4

/** How much there is at every pixel of a sheet, from 0 to 255. */
interface Sheet { cover: Uint8Array; across: number }
/** The same sheet a few times smaller. */
function shrink({ cover, across }: Sheet): Sheet {
  const wide = across / SMALLER, small = new Uint8Array(cover.length / SMALLER ** 2)
  for (let i = 0; i < small.length; i++) {
    const from = Math.floor(i / wide) * SMALLER * across + (i % wide) * SMALLER
    let sum = 0
    for (let y = 0; y < SMALLER; y++) for (let x = 0; x < SMALLER; x++) sum += cover[from + y * across + x]
    small[i] = sum / SMALLER ** 2
  }
  return { cover: small, across: wide }
}
const sheets: Signal<{ full: Sheet; small: Sheet } | null>[] = SHEETS.map(() => signal(null))

export const fetchCrayon = () => Promise.all(SHEETS.map(async (url, piece) => {
  const image = await loadImage(url), { width, height } = image, ctx = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })!
  // This unpacks it in the background, where it holds nothing up.
  await image.decode()
  ctx.drawImage(image, 0, 0)
  const { data } = ctx.getImageData(0, 0, width, height), cover = new Uint8Array(width * height)
  // The compression leaves some dust where there is nothing.
  for (let i = 0; i < cover.length; i++) cover[i] = Math.max(0, data[i * 4] - DUST) * 255 / (255 - DUST)
  const full = { cover, across: width }
  sheets[piece].value = { full, small: shrink(full) }
}))

/** A piece without a face, in its colours, or null while its sheet is still on its way. */
function colourIn({ piece, time, colors }: Drawing, small: boolean): ImageData | null {
  const sheet = sheets[piece].value
  if (!sheet) return null
  const { cover, across } = small ? sheet.small : sheet.full, fine = small ? FINE / SMALLER : FINE, wide = WIDE * fine, out = new ImageData(wide, HIGH * fine), { data } = out
  // White is the paper, so nothing is drawn there.
  const [left, right] = colors, sides: [cell: number, color: string][] = left === right ? [[2 + TIMES * 2 + time, left]] : [[2 + time * 2, left], [3 + time * 2, right]]
  const layers: typeof sides = [[0, PAPER], ...sides.filter(([, color]) => color !== PAPER), [1, LINES]]
  const drawn = layers.map(([cell, color]) => ({ from: cell * wide, red: parseInt(color.slice(1, 3), 16), green: parseInt(color.slice(3, 5), 16), blue: parseInt(color.slice(5), 16) }))
  for (let y = 0, to = 0; y < out.height; y++) for (let x = 0; x < wide; x++, to += 4) {
    let red = 0, green = 0, blue = 0, whole = 0
    for (const layer of drawn) {
      const much = cover[y * across + layer.from + x] / 255
      if (!much) continue
      const rest = 1 - much
      red = layer.red * much + red * rest; green = layer.green * much + green * rest; blue = layer.blue * much + blue * rest; whole = much + whole * rest
    }
    if (whole) { data[to] = red / whole; data[to + 1] = green / whole; data[to + 2] = blue / whole; data[to + 3] = whole * 255 }
  }
  return out
}

let sprites = { size: 0, made: new Map<string, HTMLCanvasElement>() }
/** The same for a canvas, at about this many pixels across. Those of one size are kept, because many characters in a crowd are coloured in alike. */
export function spriteOf(drawing: Drawing, size: number): HTMLCanvasElement | null {
  if (sprites.size !== size) sprites = { size, made: new Map() }
  const key = keyOf(drawing), kept = sprites.made.get(key)
  if (kept) return kept
  const drawn = colourIn(drawing, size <= WIDE * FINE / SMALLER)
  if (!drawn) return null
  const large = Object.assign(document.createElement('canvas'), { width: drawn.width, height: drawn.height }), small = Object.assign(document.createElement('canvas'), { width: size, height: Math.round(size * HIGH / WIDE) }), ctx = small.getContext('2d')!
  large.getContext('2d')!.putImageData(drawn, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(large, 0, 0, small.width, small.height)
  sprites.made.set(key, small)
  return small
}

const pictures = new Map<string, Signal<string | undefined>>()
/** Settles when every picture that has been asked for is there. */
let making: Promise<unknown> = Promise.resolve()
export const allDrawn = () => making
/** The address of a picture of that piece. It is undefined while the picture is being made, and null while its sheet is still on its way. Everyone who looks the same shares it. */
export function pictureOf(drawing: Drawing, small?: boolean): string | undefined | null {
  const key = keyOf(drawing, small), known = pictures.get(key)
  if (known) return known.value
  const drawn = colourIn(drawing, small ?? false)
  if (!drawn) return null
  const made = signal<string>()
  pictures.set(key, made)
  const image = new Image(), show = () => { made.value = image.src }
  image.src = URL.createObjectURL(png(drawn))
  making = Promise.all([making, image.decode().then(show, show)])
  return made.value
}

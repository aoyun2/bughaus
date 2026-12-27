import { signal, type Signal } from '@preact/signals'
import { loadImage } from '../board/theme'
import pawn from './crayon/P.webp'
import rook from './crayon/R.webp'
import bishop from './crayon/B.webp'
import queen from './crayon/Q.webp'
import king from './crayon/K.webp'
import knight from './crayon/N.webp'
import art from './parts.json'

/** The crayon drawing of each piece, in the order of the pieces in parts.json. A sheet has the lines, then both sides for each way to colour the piece in. It is white where there is crayon. art/make.py makes them. */
const SHEETS = [pawn, rook, bishop, queen, king, knight]
/** The part of a piece's space that a drawing covers, and how many pixels it has to a unit. */
export const LEFT = -2, TOP = -3, WIDE = 47, HIGH = 46
const FINE = 12, DUST = 16
/** How many ways there are to colour a piece in. */
export const TIMES = 2

export const PAPER = '#fffdf6', BLACK = '#25211b'
const LINES = '#17140f'
/** Under black there is dark grey, because a white face could not be told from the white of the paper. */
const RUBBED = '#4b453c'

export interface Drawing { piece: number; /** Which way it is coloured in. */ time: number; colors: [left: string, right: string]; /** Whether it is on something black, where the lines of a black side are white. */ onBlack?: boolean }

const blank = (width = WIDE * FINE) => Object.assign(document.createElement('canvas'), { width, height: HIGH * FINE })

/** What has arrived of each sheet, as crayon on nothing. */
const sheets: Signal<HTMLCanvasElement | null>[] = SHEETS.map(() => signal(null))

export const fetchCrayon = () => Promise.all(SHEETS.map(async (url, piece) => {
  const image = await loadImage(url), canvas = blank(image.width), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height), { data } = pixels
  // The compression leaves some dust where there is nothing.
  for (let i = 0; i < data.length; i += 4) { data[i + 3] = Math.max(0, data[i] - DUST) * 255 / (255 - DUST); data[i] = data[i + 1] = data[i + 2] = 255 }
  ctx.putImageData(pixels, 0, 0)
  sheets[piece].value = canvas
}))

/** A piece without a face, in its colours, or null while its sheet is still on its way. */
export function colourIn({ piece, time, colors, onBlack }: Drawing): HTMLCanvasElement | null {
  const sheet = sheets[piece].value
  if (!sheet) return null
  const out = blank(), ctx = out.getContext('2d')!, one = blank(), pen = one.getContext('2d')!
  const crayon = (cell: number, color: string) => {
    pen.globalCompositeOperation = 'copy'; pen.drawImage(sheet, -cell * WIDE * FINE, 0)
    pen.globalCompositeOperation = 'source-in'; pen.fillStyle = color; pen.fillRect(0, 0, one.width, one.height)
    ctx.drawImage(one, 0, 0)
  }
  ctx.save(); ctx.scale(FINE, FINE); ctx.translate(-LEFT, -TOP); ctx.fillStyle = PAPER; ctx.fill(new Path2D(art.pieces[piece].shape)); ctx.restore()
  colors.forEach((color, side) => {
    const cell = 1 + time * 2 + side
    if (color === BLACK) for (let i = 0; i < 4; i++) crayon(cell, RUBBED)
    if (color !== PAPER) crayon(cell, color)
  })
  crayon(0, LINES)
  if (onBlack && colors.includes(BLACK)) {
    // Only the lines around the black part of the piece are left.
    pen.globalCompositeOperation = 'copy'; pen.drawImage(sheet, 0, 0)
    const part = blank(), mask = part.getContext('2d')!
    mask.scale(FINE, FINE); mask.translate(-LEFT, -TOP); mask.lineWidth = 5; mask.lineJoin = 'round'
    if (colors[0] === colors[1]) mask.fillRect(LEFT, TOP, WIDE, HIGH)
    else { const side = new Path2D(art.pieces[piece].sides[colors.indexOf(BLACK)]); mask.fill(side); mask.stroke(side) }
    pen.globalCompositeOperation = 'destination-in'; pen.drawImage(part, 0, 0)
    pen.globalCompositeOperation = 'source-in'; pen.fillStyle = PAPER; pen.fillRect(0, 0, one.width, one.height)
    ctx.drawImage(one, 0, 0)
  }
  return out
}

const pictures = new Map<string, Signal<string | null>>()
/** The address of a picture of that piece, or null until there is one. Everyone who looks the same shares it. */
export function pictureOf(drawing: Drawing): string | null {
  const key = [drawing.piece, drawing.time, ...drawing.colors, drawing.onBlack && drawing.colors.includes(BLACK)].join()
  const known = pictures.get(key)
  if (known) return known.value
  const drawn = colourIn(drawing)
  if (!drawn) return null
  const made = signal<string | null>(null)
  pictures.set(key, made)
  drawn.toBlob(async blob => {
    if (!blob) return
    const image = new Image()
    image.src = URL.createObjectURL(blob)
    // Once it is decoded it can take the place of the plain piece without a gap.
    await image.decode().catch(() => {})
    made.value = image.src
  })
  return made.value
}

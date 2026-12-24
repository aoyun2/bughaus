import type { Square } from '../../shared/board'
import { clamp, easeInOut, easeOut, mix } from '../scene/ticker'

const YELLOW = '#ffcb2e', ORANGE = '#f0480f'

/** What a show knows: the board's canvas, one square in canvas px, the square moved to (column and row), and ms since the impact. */
export interface Frame { ctx: CanvasRenderingContext2D; cell: number; x: number; y: number; age: number; place: (square: Square) => [number, number]; attacks: Square[] }

/** How a brilliant move is shown on its board. */
export interface Show {
  length: number
  /** When the small marks are drawn on the square. */
  marks: number
  /** Height a piece is off the board, in squares, `away` squares from the move. */
  hop?: (age: number, away: number) => number
  under?: (frame: Frame) => void
  over?: (frame: Frame) => void
}

const out = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2

/** The logo's two strokes cut the board in three. The parts shift along the cuts and snap back. */
export const cut: Show = {
  length: 1000, marks: 640,
  over({ ctx, cell, x, age }) {
    const size = cell * 8, copy = snapshot(ctx), lean = -.2
    // Where each cut crosses the middle of the board: either side of the piece's file.
    const cuts = [x + .5 - .95, x + .5 + .95].map(at => at * cell)
    const shift = [90, 210].map(start => out(clamp((age - start) / 110)) * (1 - easeInOut(clamp((age - 560) / 130))) * cell * .3)
    if (!shift[0] && !shift[1]) return
    const line = (at: number, row: number) => at + (row - size / 2) * lean
    ctx.fillStyle = YELLOW; ctx.fillRect(0, 0, size, size)
    const parts = [[-size, cuts[0], -shift[0], shift[0]], [cuts[0], cuts[1], 0, -shift[0] * .6 + shift[1] * .2], [cuts[1], size * 2, shift[1], shift[1]]]
    for (const [left, right, apart, along] of parts) {
      ctx.save()
      ctx.translate(apart * .45 + along * lean, along)
      ctx.beginPath(); ctx.moveTo(line(left, 0), 0); ctx.lineTo(line(right, 0), 0); ctx.lineTo(line(right, size), size); ctx.lineTo(line(left, size), size); ctx.clip()
      ctx.drawImage(copy, 0, 0)
      ctx.restore()
    }
  },
}

/** Every piece is thrown up by the impact, the nearest first and highest, and drops back with a small bounce. */
export const impact: Show = {
  length: 1100, marks: 420,
  hop(age, away) {
    const t = (age - away * 42) / 380, height = Math.max(.12, .62 - away * .055)
    if (t <= 0 || t >= 1.45) return 0
    return t < 1 ? 4 * t * (1 - t) * height : 4 * (t - 1) / .45 * (1 - (t - 1) / .45) * height * .16
  },
}

/** The board goes dark, and light runs out from the piece over the squares it attacks. */
export const spotlight: Show = {
  length: 1500, marks: 900,
  over({ ctx, cell, x, y, age, place, attacks }) {
    const dark = .74 * clamp(age / 130) * (1 - easeInOut(clamp((age - 1120) / 380)))
    if (dark <= 0) return
    const copy = snapshot(ctx), size = cell * 8
    ctx.fillStyle = `rgba(16,11,4,${dark})`; ctx.fillRect(0, 0, size, size)
    const lit = [{ x, y, t: clamp(age / 90) }, ...attacks.map(square => { const [ax, ay] = place(square); return { x: ax, y: ay, t: clamp((age - 150 - Math.max(Math.abs(ax - x), Math.abs(ay - y)) * 55) / 120) } })]
    for (const at of lit) if (at.t > 0) {
      ctx.globalAlpha = at.t * dark / .74
      ctx.drawImage(copy, at.x * cell, at.y * cell, cell, cell, at.x * cell, at.y * cell, cell, cell)
      ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = '#ffd35c'; ctx.fillRect(at.x * cell, at.y * cell, cell, cell)
      ctx.globalCompositeOperation = 'source-over'
      // A flash as the light arrives.
      ctx.globalAlpha = Math.sin(Math.PI * at.t) * .8; ctx.fillStyle = '#fff3c4'; ctx.fillRect(at.x * cell, at.y * cell, cell, cell)
    }
    ctx.globalAlpha = 1
    const glow = ctx.createRadialGradient((x + .5) * cell, (y + .5) * cell, cell * .3, (x + .5) * cell, (y + .5) * cell, cell * 3.2)
    glow.addColorStop(0, `rgba(255,203,46,${.5 * dark})`); glow.addColorStop(1, 'rgba(255,203,46,0)')
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = glow; ctx.fillRect(0, 0, size, size); ctx.globalCompositeOperation = 'source-over'
  },
}

let spare: HTMLCanvasElement | null = null
function snapshot({ canvas }: CanvasRenderingContext2D) {
  spare ??= document.createElement('canvas')
  if (spare.width !== canvas.width) spare.width = spare.height = canvas.width
  spare.getContext('2d')!.drawImage(canvas, 0, 0)
  return spare
}

/** One blade of the cut, drawn over the whole screen from `from` to `to`: it races across, then thins away. */
export function blade(ctx: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }, width: number, age: number) {
  const head = easeOut(clamp(age / 90)), tail = easeInOut(clamp((age - 60) / 240)), w = width * (1 - clamp((age - 90) / 260))
  if (age <= 0 || w <= 0) return
  const at = (t: number) => ({ x: mix(from.x, to.x, t), y: mix(from.y, to.y, t) }), a = at(tail), b = at(head), m = at(mix(tail, head, .6))
  const length = Math.hypot(to.x - from.x, to.y - from.y), nx = -(to.y - from.y) / length, ny = (to.x - from.x) / length
  for (const [color, share] of [[ORANGE, 1], ['#fff', .36]] as const) {
    ctx.fillStyle = color
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(m.x + nx * w * share, m.y + ny * w * share, b.x, b.y); ctx.quadraticCurveTo(m.x - nx * w * share, m.y - ny * w * share, a.x, a.y); ctx.fill()
  }
}

export const SHOWS = { cut, impact, spotlight }
export type ShowName = keyof typeof SHOWS
/** The one in use, while they are compared. */
export const showName = (): ShowName => (localStorage.getItem('show') as ShowName | null) ?? 'cut'

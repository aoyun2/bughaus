import type { Color, Piece, Role, Square } from '../../shared/board'
import { settings } from '../settings'
import { animate, clamp, easeInOut, easeOut, mix } from '../scene/ticker'
import { BOARD_COLORS, loadImage, makeSprites, spriteKey, type Sprites } from './theme'
import { drawMarks as drawLogoMarks } from '../logo'

export interface Marks {
  last: Square[]
  check: Square | null
  selected: Square | null
  dests: Square[]
  /** The queued move is shown in blue. */
  premove: Square[]
  /** Square under a dragged piece. */
  over: Square | null
  /** Pieces that may be chosen, as when promoting from the partner's board. */
  offered: Square[]
  /** A highly rated move. A brilliant one's square turns yellow. */
  grade: { square: Square; brilliant: boolean } | null
}
export const NO_MARKS: Marks = { last: [], check: null, selected: null, dests: [], premove: [], over: null, offered: [], grade: null }

interface Motion { square: Square; piece: Piece; fromX: number; fromY: number; started: number; duration: number; drop: boolean }
interface Fade { square: Square; piece: Piece; started: number }

const LAND = 170, FADE = 160, STROKE = 300
/** Time for the sweep to cross one square, and for each square to show its colours. */
const SWEEP_STEP = 62, SWEEP_EACH = 460, SWEEP_COLORS = ['#ffcb2e', '#ffe28a', '#fff3cf']
const ORANGE = '#f0480f'

/** The marks on the square of a highly rated move: where they are centred on it, and their height, in squares. */
const MARK = { x: .83, y: .24, height: .5 }
/** Height of the marks painted across the board for a brilliant move, in squares, and how long they stay. */
const PAINTED = 4.6, PAINT_HOLD = 1150, PAINT_LEAVE = 300

/**
 * One board drawn on one canvas. The whole board is a single layer for the compositor, which keeps the 3D scene
 * smooth on phones; pieces are copied from pre-drawn sprites and only redrawn while something changes.
 */
export class BoardView {
  readonly canvas = document.createElement('canvas')
  orientation: Color = 'white'
  private ctx = this.canvas.getContext('2d', { alpha: false })!
  private base = document.createElement('canvas')
  private pieces = new Map<Square, Piece>()
  private marks = NO_MARKS
  private motions: Motion[] = []
  private fades: Fade[] = []
  private lands = new Map<Square, number>()
  private hidden: Square | null = null
  private sweeps: { square: Square; started: number }[] = []
  private strokes: { from: { x: number; y: number }; to: Square; started: number }[] = []
  private sprites: Sprites = new Map()
  private painting: { square: Square; brilliant: boolean; large: boolean; started: number } | null = null
  private pixels = 0
  private look = ''
  private dirty = true

  constructor() {
    this.canvas.className = 'board-canvas'
    this.canvas.setAttribute('role', 'img')
  }

  /** Sets the drawing resolution, in device pixels per side, and the theme. */
  async resize(pixels: number) {
    // A multiple of eight keeps square edges on whole pixels.
    pixels = Math.max(8, Math.round(pixels / 8) * 8)
    const { board, pieces, coordinates } = settings.value, look = [pixels, board, pieces, coordinates].join()
    if (look === this.look) return
    this.look = look
    const [sprites, image] = await Promise.all([
      makeSprites(pieces, pixels / 8),
      BOARD_COLORS[board].image ? loadImage(import.meta.env.BASE_URL + BOARD_COLORS[board].image!.slice(1)).catch(() => null) : null,
    ])
    if (look !== this.look) return
    this.sprites = sprites
    this.pixels = this.canvas.width = this.canvas.height = this.base.width = this.base.height = pixels
    this.drawBase(image)
    this.redraw()
  }

  setOrientation(color: Color) {
    if (color === this.orientation) return
    this.orientation = color
    this.look = ''
    if (this.pixels) void this.resize(this.pixels)
  }

  /** Replaces the position without animation. */
  setPieces(pieces: Iterable<[Square, Piece]>) {
    this.pieces = new Map([...pieces].map(([square, piece]) => [square, { ...piece }]))
    this.motions = []; this.fades = []; this.lands.clear()
    this.redraw()
  }

  setMarks(marks: Marks) { this.marks = marks; this.redraw() }

  /** Hides a piece while it is being dragged. */
  hide(square: Square | null) {
    if (square === this.hidden) return
    this.hidden = square
    this.redraw()
  }

  /**
   * Changes the position with animation. `moves` slide; `placed` land from above; `taken` fade out.
   * `instant` squares are already where the player put them, so only their landing plays.
   */
  play(next: Iterable<[Square, Piece]>, change: { moves: { from: Square; to: Square }[]; placed: Square[]; taken: Square[]; instant: boolean }) {
    const now = performance.now(), { speed } = settings.value
    for (const square of change.taken) {
      const piece = this.pieces.get(square)
      if (piece && speed) this.fades.push({ square, piece, started: now })
    }
    this.pieces = new Map([...next].map(([square, piece]) => [square, { ...piece }]))
    const landing = change.instant || !speed
    this.motions = this.motions.filter(m => this.pieces.get(m.square)?.role === m.piece.role && !change.taken.includes(m.square))
    for (const { from, to } of change.moves) {
      const piece = this.pieces.get(to)
      if (!piece) continue
      if (landing) { this.lands.set(to, now); continue }
      const [fromX, fromY] = this.place(from)
      this.motions.push({ square: to, piece, fromX, fromY, started: now, duration: speed, drop: false })
    }
    for (const to of change.placed) {
      const piece = this.pieces.get(to)
      if (!piece) continue
      if (landing) { this.lands.set(to, now); continue }
      const [x, y] = this.place(to)
      this.motions.push({ square: to, piece, fromX: x, fromY: y, started: now, duration: speed, drop: true })
    }
    this.redraw()
  }

  /** Traces a move before its piece lands. A dropped piece comes from its owner's side of the board. */
  trace(from: Square | null, to: Square, color: Color) {
    const [x, y] = this.place(from ?? to), side = color === this.orientation ? 1 : -1
    this.strokes.push({ from: { x: x + .5, y: from === null ? y + .5 + side * 2.2 : y + .5 }, to, started: performance.now() })
    this.redraw()
  }

  /** Draws the marks for a move, across the board when `large`. */
  paint(square: Square, brilliant: boolean, large: boolean) {
    this.painting = { square, brilliant, large, started: performance.now() }
    this.redraw()
  }

  /** Colour sweeps out over the squares from one of them, under the pieces, and each piece jumps as it passes. */
  sweep(square: Square) {
    this.sweeps.push({ square, started: performance.now() })
    this.redraw()
  }

  /** Column and row on screen, from the top left, for a square. */
  place(square: Square): [number, number] {
    const file = square & 7, rank = square >> 3
    return this.orientation === 'white' ? [file, 7 - rank] : [7 - file, rank]
  }

  /** The square at a point given in eighths of the board, or null outside it. */
  squareAt(x: number, y: number): Square | null {
    const column = Math.floor(x), row = Math.floor(y)
    if (column < 0 || column > 7 || row < 0 || row > 7) return null
    return this.orientation === 'white' ? column + (7 - row) * 8 : 7 - column + row * 8
  }

  private redraw() {
    this.dirty = true
    animate(this.frame)
  }

  private frame = (now: number) => {
    if (!this.pixels) return false
    const moving = this.motions.length > 0 || this.fades.length > 0 || this.lands.size > 0 || this.sweeps.length > 0 || this.strokes.length > 0 || this.painting !== null
    if (!moving && !this.dirty) return false
    this.dirty = false
    this.draw(now)
    return true
  }

  private draw(now: number) {
    const { ctx, pixels } = this, cell = pixels / 8
    ctx.drawImage(this.base, 0, 0)
    this.drawMarks(cell)
    this.drawSweeps(now, cell)
    this.drawStrokes(now, cell)
    this.drawGrade(now, cell, false)

    const moving = new Set(this.motions.map(m => m.square))
    for (const [square, piece] of this.pieces) {
      if (square === this.hidden || moving.has(square)) continue
      const [x, y] = this.place(square)
      const landed = this.lands.get(square)
      let scale = 1
      if (landed !== undefined) {
        const t = clamp((now - landed) / LAND)
        // Pressed into the board, then back up.
        scale = 1 + .09 * (1 - easeOut(t)) - .05 * Math.sin(Math.PI * t)
        if (t >= 1) this.lands.delete(square)
      }
      let hop = 0
      for (const { t, distance } of this.sweeps.length ? this.swept(square, now) : []) if (distance) hop += Math.sin(Math.PI * clamp(t / .7)) * Math.max(.35, 1 - distance / 9)
      this.stamp(piece.color, piece.role, x, y - hop * .2, scale + hop * .14)
    }
    for (const fade of this.fades) {
      const t = clamp((now - fade.started) / FADE), [x, y] = this.place(fade.square)
      ctx.globalAlpha = 1 - t
      this.stamp(fade.piece.color, fade.piece.role, x, y, 1 - .25 * t)
      ctx.globalAlpha = 1
    }
    this.fades = this.fades.filter(f => now - f.started < FADE)
    for (const m of this.motions) {
      const t = clamp((now - m.started) / m.duration), e = easeOut(t), [x, y] = this.place(m.square)
      const lift = m.drop ? mix(1.55, 1, e) : 1 + .1 * Math.sin(Math.PI * t)
      if (m.drop) ctx.globalAlpha = clamp(t * 4)
      this.stamp(m.piece.color, m.piece.role, mix(m.fromX, x, e), mix(m.fromY, y, e), lift)
      ctx.globalAlpha = 1
      if (t >= 1) this.lands.set(m.square, now - LAND / 3)
    }
    this.motions = this.motions.filter(m => now - m.started < m.duration)
    this.drawGrade(now, cell, true)
  }

  /**
   * Draws the marks of a highly rated move. `above` draws what lies over the pieces: the small marks on the square.
   * Large ones are painted on the board itself, under the pieces, and shrink to the small ones.
   */
  private drawGrade(now: number, cell: number, above: boolean) {
    const { ctx, painting, marks: { grade } } = this, shown = painting ?? grade
    if (!shown) return
    const [x, y] = this.place(shown.square), rest = { x: x + MARK.x, y: y + MARK.y }
    if (!painting) { if (above) drawLogoMarks(ctx, rest.x * cell, rest.y * cell, MARK.height * cell, ORANGE, shown.brilliant ? [1, 1] : [1]); return }
    const age = now - painting.started, large = painting.large
    const drawn = shown.brilliant ? [clamp((age - 60) / 320), clamp((age - 210) / 320)] : [clamp(age / 240)]
    const leave = large ? easeInOut(clamp((age - PAINT_HOLD) / PAINT_LEAVE)) : 1
    if (above !== leave > .6) return
    // The dots land level with the piece, and the bars rise above it.
    const half = PAINTED / 2 + .2, from = { x: clamp(x + .5, half * .7, 8 - half * .7), y: clamp(y + .5 - PAINTED * .37, half, 8 - half) }
    // The next move can come first. Then there is no square left to mark, and the paint fades instead.
    ctx.globalAlpha = grade ? 1 : 1 - leave
    drawLogoMarks(ctx, mix(from.x, rest.x, leave) * cell, mix(from.y, rest.y, leave) * cell, mix(PAINTED, MARK.height, leave) * cell, ORANGE, drawn)
    ctx.globalAlpha = 1
    if (age > (large ? PAINT_HOLD + PAINT_LEAVE : 400)) this.painting = null
  }

  private stamp(color: Color, role: Role, x: number, y: number, scale: number) {
    const sprite = this.sprites.get(spriteKey(color, role))
    if (!sprite) return
    const cell = this.pixels / 8, size = cell * scale, inset = (cell - size) / 2
    this.ctx.drawImage(sprite, x * cell + inset, y * cell + inset, size, size)
  }

  private fill(square: Square, color: string, cell: number) {
    const [x, y] = this.place(square)
    this.ctx.fillStyle = color
    this.ctx.fillRect(x * cell, y * cell, cell, cell)
  }

  private drawMarks(cell: number) {
    const { ctx, marks } = this, { lastMove, dests } = settings.value
    if (lastMove) for (const square of new Set(marks.last)) this.fill(square, 'rgba(155,199,0,.41)', cell)
    if (marks.grade?.brilliant) this.fill(marks.grade.square, '#ffcb2e', cell)
    if (marks.selected !== null) this.fill(marks.selected, 'rgba(20,85,30,.5)', cell)
    for (const square of marks.premove) this.fill(square, 'rgba(20,30,85,.5)', cell)
    for (const square of marks.offered) this.fill(square, 'rgba(255,226,154,.62)', cell)
    if (marks.check !== null) {
      const [x, y] = this.place(marks.check), cx = (x + .5) * cell, cy = (y + .5) * cell
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, cell * .7)
      glow.addColorStop(0, 'rgb(255,0,0)'); glow.addColorStop(.25, 'rgb(231,0,0)'); glow.addColorStop(.89, 'rgba(169,0,0,0)')
      ctx.fillStyle = glow
      ctx.fillRect(x * cell, y * cell, cell, cell)
    }
    if (dests) for (const square of marks.dests) {
      const [x, y] = this.place(square)
      ctx.fillStyle = 'rgba(20,85,30,.5)'
      ctx.beginPath()
      if (this.pieces.has(square)) {
        // A capture is marked by the square's corners: the square with a circle cut out of it.
        ctx.save()
        ctx.rect(x * cell, y * cell, cell, cell)
        ctx.clip()
        ctx.beginPath()
        ctx.rect(x * cell, y * cell, cell, cell)
        ctx.arc((x + .5) * cell, (y + .5) * cell, cell * .565, 0, Math.PI * 2, true)
        ctx.fill('evenodd')
        ctx.restore()
      } else {
        ctx.arc((x + .5) * cell, (y + .5) * cell, cell * .145, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (marks.over !== null) this.fill(marks.over, 'rgba(20,85,30,.38)', cell)
  }

  /** How far through the sweep a square is: 0 before colour reaches it, 1 once it has passed. */
  private swept(square: Square, now: number) {
    const [x, y] = this.place(square)
    return this.sweeps.map(({ square: from, started }) => {
      const [cx, cy] = this.place(from), distance = Math.hypot(x - cx, y - cy)
      return { distance, t: clamp((now - started - distance * SWEEP_STEP) / SWEEP_EACH) }
    })
  }

  /** Squares turn yellow and then paler in turn as the sweep passes, each colour growing over the last. */
  private drawSweeps(now: number, cell: number) {
    if (!this.sweeps.length) return
    const { ctx } = this
    for (let square = 0; square < 64; square++) for (const { t, distance } of this.swept(square, now)) {
      if (t <= 0 || t >= 1 || !distance) continue
      const [x, y] = this.place(square)
      SWEEP_COLORS.forEach((color, i) => {
        const size = cell * easeOut(clamp((t - i * .2) / .2)) * (i === 2 ? 1 - easeOut(clamp((t - .68) / .32)) : t > .68 ? 0 : 1)
        ctx.fillStyle = color
        if (size > 0) ctx.fillRect((x + .5) * cell - size / 2, (y + .5) * cell - size / 2, size, size)
      })
    }
    this.sweeps = this.sweeps.filter(({ started }) => now - started < SWEEP_EACH + SWEEP_STEP * 10)
  }

  /** A brush stroke along the move, drawn from its start and then drawn in at its end. */
  private drawStrokes(now: number, cell: number) {
    const { ctx } = this
    this.strokes = this.strokes.filter(({ started }) => now - started < STROKE * 2)
    for (const { from, to, started } of this.strokes) {
      const t = (now - started) / STROKE, head = easeOut(clamp(t)), tail = easeOut(clamp(t - 1)), [x, y] = this.place(to).map(v => v + .5)
      const at = (share: number): [number, number] => [mix(from.x, x, share) * cell, mix(from.y, y, share) * cell]
      ctx.strokeStyle = ORANGE; ctx.lineCap = 'round'; ctx.lineWidth = cell * .42 * (1 - tail)
      ctx.beginPath(); ctx.moveTo(...at(tail)); ctx.lineTo(...at(head)); ctx.stroke()
    }
  }

  private drawBase(image: HTMLImageElement | null) {
    const ctx = this.base.getContext('2d')!, { pixels } = this, cell = pixels / 8, theme = BOARD_COLORS[settings.value.board]
    if (image) ctx.drawImage(image, 0, 0, pixels, pixels)
    else for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 ? theme.dark : theme.light
      ctx.fillRect(x * cell, y * cell, cell, cell)
    }
    if (!settings.value.coordinates) return
    const white = this.orientation === 'white'
    ctx.font = `700 ${Math.max(9, cell * .2)}px "Archivo Variable", sans-serif`
    for (let i = 0; i < 8; i++) {
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'
      ctx.fillStyle = i % 2 ? theme.dark : theme.light
      ctx.fillText('abcdefgh'[white ? i : 7 - i], i * cell + cell * .05, pixels - cell * .06)
      ctx.textBaseline = 'top'; ctx.textAlign = 'right'
      ctx.fillStyle = i % 2 ? theme.light : theme.dark
      ctx.fillText(String(white ? 8 - i : i + 1), pixels - cell * .05, i * cell + cell * .06)
    }
  }
}

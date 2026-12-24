import type { Color, Piece, Role, Square } from '../../shared/board'
import { settings } from '../settings'
import { animate, clamp, easeOut, mix } from '../scene/ticker'
import { BOARD_COLORS, loadImage, makeSprites, spriteKey, type Sprites } from './theme'
import type { Show } from './shows'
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

const LAND = 170, FADE = 160
const ORANGE = '#f0480f'

/** The marks on the square of a highly rated move: where they are centred on it, and their height, in squares. */
const MARK = { x: .83, y: .24, height: .5 }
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
  /** A piece the effects are holding above the board. */
  private lifted: Square | null = null
  private sprites: Sprites = new Map()
  /** A highly rated move that has just landed. */
  private showing: { square: Square; brilliant: boolean; show: Show | null; attacks: Square[]; started: number } | null = null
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

  lift(square: Square | null) { this.lifted = square; this.redraw() }

  /** Draws the marks for a move that has just landed, with `show` around them. `attacks` are the squares its piece attacks. */
  celebrate(square: Square, brilliant: boolean, show: Show | null, attacks: Square[]) {
    this.showing = { square, brilliant, show, attacks, started: performance.now() }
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
    const moving = this.motions.length > 0 || this.fades.length > 0 || this.lands.size > 0 || this.showing !== null
    if (!moving && !this.dirty) return false
    this.dirty = false
    this.draw(now)
    return true
  }

  private draw(now: number) {
    const { ctx, pixels } = this, cell = pixels / 8
    ctx.drawImage(this.base, 0, 0)
    this.drawMarks(cell)
    const showing = this.showing, show = showing?.show, [sx, sy] = showing ? this.place(showing.square) : [0, 0], age = showing ? now - showing.started : 0
    const frame = { ctx, cell, x: sx, y: sy, age, place: (square: Square) => this.place(square), attacks: showing?.attacks ?? [] }
    show?.under?.(frame)

    const moving = new Set(this.motions.map(m => m.square))
    for (const [square, piece] of this.pieces) {
      if (square === this.hidden || square === this.lifted || moving.has(square)) continue
      const [x, y] = this.place(square)
      const landed = this.lands.get(square)
      let scale = 1
      if (landed !== undefined) {
        const t = clamp((now - landed) / LAND)
        // Pressed into the board, then back up.
        scale = 1 + .09 * (1 - easeOut(t)) - .05 * Math.sin(Math.PI * t)
        if (t >= 1) this.lands.delete(square)
      }
      const hop = show?.hop && square !== showing!.square ? show.hop(age, Math.hypot(x - sx, y - sy)) : 0
      if (hop > .01) {
        ctx.fillStyle = `rgba(30,18,6,${.34 - hop * .2})`
        ctx.beginPath(); ctx.ellipse((x + .5) * cell, (y + .84) * cell, cell * (.32 - hop * .1), cell * (.1 - hop * .03), 0, 0, Math.PI * 2); ctx.fill()
      }
      this.stamp(piece.color, piece.role, x, y - hop * .8, scale + hop * .22)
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
    show?.over?.(frame)
    this.drawGrade(cell, age)
    if (showing && age > Math.max(showing.show?.length ?? 0, (showing.show?.marks ?? 0) + 520)) this.showing = null
  }

  /** The marks of a highly rated move, on its square. */
  private drawGrade(cell: number, age: number) {
    const { showing, marks: { grade } } = this
    if (!grade) return
    const [x, y] = this.place(grade.square), since = showing ? age - (showing.show?.marks ?? 0) : Infinity
    drawLogoMarks(this.ctx, (x + MARK.x) * cell, (y + MARK.y) * cell, MARK.height * cell, ORANGE, grade.brilliant ? [clamp(since / 260), clamp((since - 130) / 260)] : [clamp(since / 240)])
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

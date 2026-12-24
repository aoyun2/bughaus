import type { Color, Piece, Role, Square } from '../../shared/board'
import { settings } from '../settings'
import { animate, clamp, easeOut, mix } from '../scene/ticker'
import { BOARD_COLORS, loadImage, makeSprites, spriteKey, type Sprites } from './theme'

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
  /** The square of a brilliant move, which stays gold until the next move. */
  gold: Square | null
}
export const NO_MARKS: Marks = { last: [], check: null, selected: null, dests: [], premove: [], over: null, offered: [], gold: null }

interface Motion { square: Square; piece: Piece; fromX: number; fromY: number; started: number; duration: number; drop: boolean; scale: number }
/** A piece that is going: it stays until `until`, and then fades, or is gone at once when the effects take it from there. */
interface Fade { square: Square; piece: Piece; until: number; carried: boolean }

/** Where the player let go of a piece, in squares from the board's top left corner, and its size there. */
export interface LetGo { x: number; y: number; scale: number }

const LAND = 170, FADE = 160, SETTLE = 95, GLIDE = 420
const ORANGE = '#f0480f', YELLOW = '255,203,46'
/** Times in a ripple, in ms: to cross one square, between two rings, for a square to light up and go dark, and the hold at the end. */
export const CROSS = 72
const BETWEEN = 250, LIGHT = 45, DARK = 105, STAY = 800, LEAVE = 260

/** Rings of lit squares going out from a piece. */
export interface Ripple {
  at: Square
  rings: number
  /** How many squares out a ring fades to nothing. */
  reach: number
  /** How strongly a ring colours the squares next to the piece, from 0 to 1. */
  light: number
  /** Squares that stay lit once the first ring gets to them. */
  keep: Square[]
}
interface Rippling extends Ripple { started: number; clear: number }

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
  /** Pieces on their way through the air. */
  private awaited = new Set<Square>()
  private hidden: Square | null = null
  /** A piece the effects are holding above the board. */
  private lifted: Square | null = null
  private sprites: Sprites = new Map()
  private ripples: Rippling[] = []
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

  /** Replaces the position. Pieces glide to their new squares when `glide` is set. */
  setPieces(pieces: Iterable<[Square, Piece]>, glide = false) {
    const next = new Map([...pieces].map(([square, piece]) => [square, { ...piece }])), old = new Map(this.pieces), now = performance.now()
    this.pieces = next
    this.motions = []; this.fades = []; this.lands.clear(); this.awaited.clear()
    if (glide && settings.value.speed) {
      const same = (a: Piece, b: Piece) => a.color === b.color && a.role === b.role
      const moved = [...next].filter(([square, piece]) => { const was = old.get(square); if (!was || !same(was, piece)) return true; old.delete(square); return false })
      for (const [square, piece] of moved) {
        const [x, y] = this.place(square), far = ([other]: [Square, Piece]) => { const [ox, oy] = this.place(other); return Math.hypot(ox - x, oy - y) }
        const from = [...old].filter(([, other]) => same(other, piece)).sort((a, b) => far(a) - far(b))[0]
        if (from) old.delete(from[0])
        const [fromX, fromY] = from ? this.place(from[0]) : [x, y]
        this.motions.push({ square, piece, fromX, fromY, started: now, duration: GLIDE, drop: !from, scale: 1.3 })
      }
      for (const [square, piece] of old) this.fades.push({ square, piece, until: now, carried: false })
    }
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
   * Changes the position with animation. `moves` slide and `placed` land. A piece in `taken` stays until the one that
   * takes it arrives. Then it fades, unless it is `carried` off by the effects. A piece that is `awaited` is not shown
   * until `arrive` is called. `held` says where the player let go of the piece that moved. Returns the ms until a piece
   * is taken.
   */
  play(next: Iterable<[Square, Piece]>, change: { moves: { from: Square; to: Square }[]; placed: Square[]; taken: Square[]; held: LetGo | null; carried?: boolean; awaited?: boolean }): number {
    const now = performance.now(), { speed } = settings.value, contact = change.held ? SETTLE * .6 : change.moves.length ? speed * .55 : 0
    for (const square of change.taken) {
      const piece = this.pieces.get(square)
      if (piece && speed) this.fades.push({ square, piece, until: now + contact, carried: change.carried === true })
    }
    this.pieces = new Map([...next].map(([square, piece]) => [square, { ...piece }]))
    for (const square of this.awaited) if (!this.pieces.has(square) || change.taken.includes(square)) this.awaited.delete(square)
    this.motions = this.motions.filter(m => this.pieces.get(m.square)?.role === m.piece.role && !change.taken.includes(m.square))
    for (const { from, to } of change.moves) {
      const piece = this.pieces.get(to)
      if (!piece) continue
      if (!speed) { this.lands.set(to, now); continue }
      const [fromX, fromY] = this.place(from), [x, y] = this.place(to), held = to === change.moves[0].to ? change.held : null
      this.motions.push(held ? this.settling(to, piece, held, now) : { square: to, piece, fromX, fromY, started: now, duration: speed * (.85 + .05 * Math.hypot(x - fromX, y - fromY)), drop: false, scale: 1 })
    }
    for (const to of change.placed) {
      const piece = this.pieces.get(to)
      if (!piece) continue
      if (change.awaited) { this.awaited.add(to); continue }
      if (!speed) { this.lands.set(to, now); continue }
      const [x, y] = this.place(to)
      this.motions.push(change.held ? this.settling(to, piece, change.held, now) : { square: to, piece, fromX: x, fromY: y, started: now, duration: speed, drop: true, scale: 1.55 })
    }
    // The next move puts the lit squares out.
    for (const ripple of this.ripples) ripple.clear = Math.min(ripple.clear, now - ripple.started)
    this.redraw()
    return contact
  }

  private settling(square: Square, piece: Piece, { x, y, scale }: LetGo, started: number): Motion {
    return { square, piece, fromX: x, fromY: y, started, duration: SETTLE, drop: false, scale }
  }

  /** Shows a piece that was awaited, as it lands. */
  arrive(square: Square) {
    if (!this.awaited.delete(square)) return
    this.lands.set(square, performance.now())
    this.redraw()
  }

  lift(square: Square | null) { this.lifted = square; this.redraw() }

  /**
   * Lights the squares in rings going out from a piece, under the pieces, which rise a little as a ring passes. The squares
   * in `keep` stay lit. Returns when the first ring gets to each of those, and when they go dark, in ms.
   */
  ripple(ripple: Ripple): { arrivals: number[]; lasts: number } {
    const arrivals = ripple.keep.map(square => this.away(ripple.at, square) * CROSS), lasts = Math.max(0, ...arrivals) + STAY
    this.ripples.push({ ...ripple, started: performance.now(), clear: lasts })
    this.redraw()
    return { arrivals, lasts }
  }

  /** Which ring around `a` the square `b` is in. */
  private away(a: Square, b: Square) { return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))) }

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
    const moving = this.motions.length > 0 || this.fades.length > 0 || this.lands.size > 0 || this.ripples.length > 0
    if (!moving && !this.dirty) return false
    this.dirty = false
    this.draw(now)
    return true
  }

  private draw(now: number) {
    const { ctx, pixels } = this, cell = pixels / 8
    ctx.drawImage(this.base, 0, 0)
    this.drawMarks(cell)
    this.drawRipples(now, cell)

    const moving = new Set(this.motions.map(m => m.square))
    for (const [square, piece] of this.pieces) {
      if (square === this.hidden || square === this.lifted || moving.has(square) || this.awaited.has(square)) continue
      const [x, y] = this.place(square)
      const landed = this.lands.get(square)
      let scale = 1
      if (landed !== undefined) {
        const t = clamp((now - landed) / LAND)
        // Pressed into the board, then back up.
        scale = 1 + .09 * (1 - easeOut(t)) - .05 * Math.sin(Math.PI * t)
        if (t >= 1) this.lands.delete(square)
      }
      const hit = this.struck(square, now)
      this.stamp(piece.color, piece.role, x + Math.sin(hit * 26) * .07 * (1 - hit), y, scale + .09 * this.lit(square, now) + .16 * Math.sin(Math.PI * hit) * (1 - hit))
    }
    for (const { square, piece, until, carried } of this.fades) {
      const t = clamp((now - until) / FADE), [x, y] = this.place(square)
      if (carried && t > 0) continue
      ctx.globalAlpha = 1 - t
      this.stamp(piece.color, piece.role, x, y, 1 - .25 * t)
      ctx.globalAlpha = 1
    }
    this.fades = this.fades.filter(({ until, carried }) => now - until < (carried ? 0 : FADE))
    for (const m of this.motions) {
      const t = clamp((now - m.started) / m.duration), e = easeOut(t), [x, y] = this.place(m.square)
      const lift = mix(m.scale, 1, e) + (m.drop || m.scale !== 1 ? 0 : .17 * Math.sin(Math.PI * t))
      const at = [mix(m.fromX, x, e), mix(m.fromY, y, e)] as const, height = lift - 1
      if (height > .01) {
        // Its shadow falls farther away, and wider, the higher the piece is.
        ctx.fillStyle = `rgba(22,20,15,${Math.min(.26, height * 1.8)})`
        ctx.beginPath(); ctx.ellipse((at[0] + .5) * cell, (at[1] + .84 + height * .5) * cell, (.3 + height * .3) * cell, (.1 + height * .12) * cell, 0, 0, Math.PI * 2); ctx.fill()
      }
      if (m.drop) ctx.globalAlpha = clamp(t * 4)
      this.stamp(m.piece.color, m.piece.role, at[0], at[1] - height * .5, lift)
      ctx.globalAlpha = 1
      if (t >= 1) this.lands.set(m.square, now - LAND / 3)
    }
    this.motions = this.motions.filter(m => now - m.started < m.duration)
  }

  /** How far a piece on a square that stays lit is through its jolt, from 0 to 1. */
  private struck(square: Square, now: number) {
    const ripple = this.ripples.find(({ keep }) => keep.includes(square))
    return ripple ? clamp((now - ripple.started - this.away(ripple.at, square) * CROSS) / 420) : 0
  }

  /** How strongly the rings light a square, from 0 to 1. */
  private lit(square: Square, now: number) {
    let most = 0
    for (const { at, rings, reach, light, started } of this.ripples) {
      const away = this.away(at, square), near = light * clamp(1 - (away - 1) / reach) ** .7
      if (square !== at && near > 0) for (let ring = 0; ring < rings; ring++) {
        const age = now - started - away * CROSS - ring * BETWEEN
        if (age > 0) most = Math.max(most, near * (age < LIGHT ? age / LIGHT : 1 - clamp((age - LIGHT) / DARK)))
      }
    }
    return most
  }

  private drawRipples(now: number, cell: number) {
    if (!this.ripples.length) return
    for (let square = 0 as Square; square < 64; square++) {
      const light = this.lit(square, now)
      if (light > 0) this.fill(square, `rgba(${YELLOW},${light})`, cell)
    }
    for (const ripple of this.ripples) for (const square of ripple.keep) {
      // A square fills from its middle, and empties the same way.
      const age = now - ripple.started, leave = clamp((age - ripple.clear) / LEAVE), t = clamp((age - this.away(ripple.at, square) * CROSS) / 150)
      const size = cell * easeOut(t) * (1 - easeOut(leave)), [x, y] = this.place(square)
      this.ctx.fillStyle = ORANGE
      if (size > 0) this.ctx.fillRect((x + .5) * cell - size / 2, (y + .5) * cell - size / 2, size, size)
    }
    this.ripples = this.ripples.filter(({ started, clear, reach, rings }) => now - started < Math.max(clear + LEAVE, (reach + 1) * CROSS + rings * BETWEEN + LIGHT + DARK))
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
    if (lastMove) for (const square of new Set(marks.last)) this.fill(square, `rgba(${YELLOW},.5)`, cell)
    if (marks.gold !== null) this.fill(marks.gold, '#ffcb2e', cell)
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

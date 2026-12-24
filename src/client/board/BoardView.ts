import type { Color, Piece, Role, Square } from '../../shared/board'
import type { Reason } from '../../shared/reason'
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
const INK = '#16140f', ORANGE = '#f0480f'
/** Times in the picture of a move's reason, in ms: a stroke crossing the board, the gap to the next, and the hold at the end. */
const STROKE = 170, NEXT = 130, STAY = 760, LEAVE = 220

/** A reason being shown: when its attacks start and when it clears. */
interface Story extends Reason { started: number; strike: number; clear: number }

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
  private story: Story | null = null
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
      const [fromX, fromY] = this.place(from), held = to === change.moves[0].to ? change.held : null
      this.motions.push(held ? this.settling(to, piece, held, now) : { square: to, piece, fromX, fromY, started: now, duration: speed, drop: false, scale: 1 })
    }
    for (const to of change.placed) {
      const piece = this.pieces.get(to)
      if (!piece) continue
      if (change.awaited) { this.awaited.add(to); continue }
      if (!speed) { this.lands.set(to, now); continue }
      const [x, y] = this.place(to)
      this.motions.push(change.held ? this.settling(to, piece, change.held, now) : { square: to, piece, fromX: x, fromY: y, started: now, duration: speed, drop: true, scale: 1.55 })
    }
    // The next move makes the reason for this one out of date.
    if (this.story) this.story.clear = Math.min(this.story.clear, now - this.story.started)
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
   * Shows why a move is strong, under the pieces. The pieces that could take it lunge at it, along black strokes. Then orange
   * ones go out to what it attacks, and each target jolts as it is hit. A mated king's squares fill in around it.
   * Returns how long it lasts, in ms.
   */
  explain(reason: Reason): number {
    const strike = reason.takers.length ? 420 : 90, clear = strike + STROKE + NEXT * Math.max(0, reason.hits.length - 1) + reason.net.length * 60 + STAY
    this.story = { ...reason, started: performance.now(), strike, clear }
    this.redraw()
    return clear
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
    const moving = this.motions.length > 0 || this.fades.length > 0 || this.lands.size > 0 || this.story !== null
    if (!moving && !this.dirty) return false
    this.dirty = false
    this.draw(now)
    return true
  }

  private draw(now: number) {
    const { ctx, pixels } = this, cell = pixels / 8
    ctx.drawImage(this.base, 0, 0)
    this.drawMarks(cell)
    this.drawStory(now, cell)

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
      const hit = this.struck(square, now), [dx, dy] = this.lunge(square, now)
      this.stamp(piece.color, piece.role, x + dx + Math.sin(hit * 26) * .07 * (1 - hit), y + dy, scale + .16 * Math.sin(Math.PI * hit) * (1 - hit))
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
      const lift = mix(m.scale, 1, e) + (m.drop || m.scale !== 1 ? 0 : .1 * Math.sin(Math.PI * t))
      if (m.drop) ctx.globalAlpha = clamp(t * 4)
      this.stamp(m.piece.color, m.piece.role, mix(m.fromX, x, e), mix(m.fromY, y, e), lift)
      ctx.globalAlpha = 1
      if (t >= 1) this.lands.set(m.square, now - LAND / 3)
    }
    this.motions = this.motions.filter(m => now - m.started < m.duration)
  }

  /** How far a piece is through being struck, from 0 to 1. */
  private struck(square: Square, now: number) {
    const i = this.story?.hits.findIndex(({ to }) => to === square) ?? -1
    return i < 0 ? 0 : clamp((now - this.story!.started - this.story!.strike - i * NEXT - STROKE) / 420)
  }

  /** A piece that could take the one that moved makes a grab for it and goes back. */
  private lunge(square: Square, now: number): [number, number] {
    const { story } = this
    if (!story?.takers.includes(square)) return [0, 0]
    const t = clamp((now - story.started - 60) / (story.strike - 60)), reach = Math.sin(Math.PI * easeOut(t)) * .34
    const [x, y] = this.place(square), [ax, ay] = this.place(story.at), length = Math.hypot(ax - x, ay - y)
    return [(ax - x) / length * reach, (ay - y) / length * reach]
  }

  private drawStory(now: number, cell: number) {
    const { story } = this
    if (!story) return
    const age = now - story.started, leave = clamp((age - story.clear) / LEAVE)
    if (leave >= 1) { this.story = null; return }
    const { ctx } = this, middle = (square: Square) => this.place(square).map(v => v + .5) as [number, number]
    // Targets first, so that the strokes lie on top of them.
    const tile = (square: Square, t: number) => {
      const size = cell * easeOut(clamp(t)) * (1 - easeOut(leave)), [x, y] = middle(square)
      if (size > 0) { ctx.fillStyle = ORANGE; ctx.fillRect(x * cell - size / 2, y * cell - size / 2, size, size) }
    }
    story.hits.forEach(({ to }, i) => tile(to, (age - story.strike - i * NEXT - STROKE * .8) / 130))
    story.net.forEach((square, i) => tile(square, (age - story.strike - STROKE - i * 60) / 130))

    /** A stroke like the logo's: thin where it starts, full at its head. It leaves by running out at the head. */
    const stroke = (from: Square, to: Square, color: string, t: number, gone: number, stop: number) => {
      const [x0, y0] = middle(from), [x1, y1] = middle(to), length = Math.hypot(x1 - x0, y1 - y0), begin = .1, end = Math.max(begin + .1, length - stop)
      const head = mix(begin, end, easeOut(clamp(t))), tail = mix(begin, end, easeOut(clamp(gone)))
      if (t <= 0 || gone >= 1 || head - tail < .01) return
      const at = (d: number, side: number): [number, number] => [(x0 + (x1 - x0) * d / length - (y1 - y0) / length * side) * cell, (y0 + (y1 - y0) * d / length + (x1 - x0) / length * side) * cell]
      ctx.fillStyle = color
      ctx.beginPath(); ctx.moveTo(...at(tail, .035)); ctx.lineTo(...at(head, .1)); ctx.lineTo(...at(head, -.1)); ctx.lineTo(...at(tail, -.035)); ctx.fill()
      ctx.beginPath(); ctx.arc(...at(head, 0), .1 * cell, 0, Math.PI * 2); ctx.arc(...at(tail, 0), .035 * cell, 0, Math.PI * 2); ctx.fill()
    }
    for (const from of story.takers) stroke(from, story.at, INK, age / STROKE, Math.max(leave, (age - story.strike + 60) / 200), .3)
    story.hits.forEach(({ from, to }, i) => stroke(from, to, ORANGE, (age - story.strike - i * NEXT) / STROKE, leave, .3))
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

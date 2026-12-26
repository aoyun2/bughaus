import type { Color, Piece, Role, Square } from '../../shared/board'
import { HILL } from '../../shared/match'
import type { Ray, Reason } from '../../shared/reason'
import { settings } from '../settings'
import { animate, clamp, easeOut, mix } from '../scene/ticker'
import { BOARD_COLORS, loadImage, makeSprites, markColors, spriteKey, type Sprites } from './theme'

export interface Marks {
  last: Square[]
  check: Square | null
  selected: Square | null
  dests: Square[]
  /** The queued move is shown in blue. */
  premove: Square[]
  /** The piece of a queued drop. */
  coming: (Piece & { square: Square }) | null
  /** Square under a dragged piece. */
  over: Square | null
  /** Pieces that may be chosen, as when promoting from the partner's board. */
  offered: Square[]
  /** The square of a brilliant move, which stays gold until the next move. */
  gold: Square | null
}
export const NO_MARKS: Marks = { last: [], check: null, selected: null, dests: [], premove: [], coming: null, over: null, offered: [], gold: null }

/** A piece on its way. `rise` is how far it leaves the board in the middle of a move, as a share of its size. */
interface Motion { square: Square; piece: Piece; fromX: number; fromY: number; started: number; duration: number; drop: boolean; scale: number; rise: number }
/** A piece that is being taken: it stands on its square until `until`. */
interface Leaving { square: Square; piece: Piece; until: number }
/** Something heavy that hit a square. The pieces around it hop, as far away as `reach`. */
interface Blow { square: Square; started: number; reach: number }

/** Where the player let go of a piece, in squares from the board's top left corner, and its size there. */
export interface LetGo { x: number; y: number; scale: number }

const LAND = 190, SETTLE = 60, GLIDE = 260, FLASH = 90
/** Pieces gather speed and stop dead, so that they hit the board. */
const strike = (t: number) => t ** 2.1
const RED = '#e23b2a'
/** Times for the light along attacks, in ms: to cross one square, before the attacks from other pieces, between two pulses, and the hold at the end. */
const CROSS = 62, OTHERS = 260, AGAIN = 420, STAY = 900, LEAVE = 260

/** Times for a mated king falling over, in ms: its sway, the fall, two bounces, and the wave that the blow sends over the board. */
const SWAY = 300, FALL = 270, BOUNCE = 260, WAVE = 58, HOP = 230

/** A mated king. It lies on its square until the position changes. `side` is the way it falls, 1 for the right. */
interface Fallen { square: Square; side: 1 | -1; started: number; wave: boolean }

/** Light going along the directions a piece attacks in. `starts` are when each ray sets out. */
interface Lights { at: Square; rays: Ray[]; starts: number[]; started: number; clear: number }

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
  private leaving: Leaving[] = []
  private blows: Blow[] = []
  private lands = new Map<Square, number>()
  /** Pieces on their way through the air. */
  private awaited = new Set<Square>()
  private hidden: Square | null = null
  /** A piece the effects are holding above the board. */
  private lifted: Square | null = null
  private sprites: Sprites = new Map()
  private lights: Lights | null = null
  private fallen: Fallen | null = null
  private pixels = 0
  /** The size last asked for, which `pixels` takes on once its pieces have loaded. */
  private wanted = 0
  private look = ''
  private dirty = true

  constructor() {
    this.canvas.className = 'board-canvas'
    this.canvas.setAttribute('role', 'img')
    // An empty canvas is black, so it stays out of sight until the first drawing.
    this.canvas.style.visibility = 'hidden'
    // A phone short of memory can throw a canvas away.
    this.canvas.addEventListener('contextrestored', () => { this.look = ''; if (this.wanted) void this.resize(this.wanted) })
  }

  /** Sets the drawing resolution, in device pixels per side, and the theme. */
  async resize(pixels: number) {
    // A multiple of eight keeps square edges on whole pixels.
    pixels = Math.max(8, Math.round(pixels / 8) * 8)
    const { board, pieces, coordinates } = settings.value, look = [pixels, board, pieces, coordinates, this.orientation].join()
    this.wanted = pixels
    if (look === this.look) return
    this.look = look
    const loaded = await Promise.all([
      makeSprites(pieces, pixels / 8),
      BOARD_COLORS[board].image ? loadImage(import.meta.env.BASE_URL + BOARD_COLORS[board].image!.slice(1)).catch(() => null) : null,
    ]).catch(() => null)
    if (look !== this.look) return
    if (!loaded) { this.look = ''; return }
    const [sprites, image] = loaded
    this.sprites = sprites
    this.pixels = this.canvas.width = this.canvas.height = this.base.width = this.base.height = pixels
    this.drawBase(image)
    // Setting a canvas's size blanks it, so it is drawn again before the screen updates.
    this.draw(performance.now())
    this.canvas.style.visibility = ''
    this.redraw()
  }

  setOrientation(color: Color) {
    if (color === this.orientation) return
    this.orientation = color
    if (this.wanted) void this.resize(this.wanted)
  }

  /** Replaces the position. Pieces glide to their new squares when `glide` is set. */
  setPieces(pieces: Iterable<[Square, Piece]>, glide = false) {
    const next = new Map([...pieces].map(([square, piece]) => [square, { ...piece }])), old = new Map(this.pieces), now = performance.now()
    this.pieces = next
    this.motions = []; this.leaving = []; this.blows = []; this.lands.clear(); this.awaited.clear()
    this.fallen = null
    if (glide && settings.value.speed) {
      const same = (a: Piece, b: Piece) => a.color === b.color && a.role === b.role
      const moved = [...next].filter(([square, piece]) => { const was = old.get(square); if (!was || !same(was, piece)) return true; old.delete(square); return false })
      for (const [square, piece] of moved) {
        const [x, y] = this.place(square), far = ([other]: [Square, Piece]) => { const [ox, oy] = this.place(other); return Math.hypot(ox - x, oy - y) }
        const from = [...old].filter(([, other]) => same(other, piece)).sort((a, b) => far(a) - far(b))[0]
        if (from) old.delete(from[0])
        const [fromX, fromY] = from ? this.place(from[0]) : [x, y]
        this.motions.push({ square, piece, fromX, fromY, started: now, duration: GLIDE, drop: !from, scale: 1.3, rise: .1 })
      }
    }
    this.redraw()
  }

  /** Shows the four middle squares, for games that a king can win there. */
  setHill(shown: boolean) { if (this.hill === shown) return; this.hill = shown; this.redraw() }
  private hill = false
  setMarks(marks: Marks) { this.marks = marks; this.redraw() }

  /** Hides a piece while it is being dragged. */
  hide(square: Square | null) {
    if (square === this.hidden) return
    this.hidden = square
    this.redraw()
  }

  /**
   * Changes the position with animation. `moves` slide and `placed` land. A piece in `taken` stays until the one that
   * takes it arrives. A piece that is `awaited` is not shown until `arrive` is called. `held` says where the player let go of the piece that moved. Returns the ms until a piece
   * is taken.
   */
  play(next: Iterable<[Square, Piece]>, change: { moves: { from: Square; to: Square }[]; placed: Square[]; taken: Square[]; held: LetGo | null; awaited?: boolean }): number {
    const now = performance.now(), { speed } = settings.value, taking = change.taken.length > 0
    const last = change.moves[0], away = last ? Math.hypot(...[0, 1].map(i => this.place(last.from)[i] - this.place(last.to)[i])) : 0
    // A capture starts with a jump, so it takes a little longer and lands harder.
    const duration = speed * (.85 + .06 * away) * (taking ? 1.35 : 1), contact = !speed ? 0 : change.held ? SETTLE * .7 : last ? duration * .9 : change.placed.length && !change.awaited ? speed : 0
    for (const square of change.taken) {
      const piece = this.pieces.get(square)
      if (piece && speed) this.leaving.push({ square, piece, until: now + contact })
    }
    this.pieces = new Map([...next].map(([square, piece]) => [square, { ...piece }]))
    if (this.lifted !== null && change.taken.includes(this.lifted)) this.lifted = null
    for (const square of this.awaited) if (!this.pieces.has(square) || change.taken.includes(square)) this.awaited.delete(square)
    this.motions = this.motions.filter(m => this.pieces.get(m.square)?.role === m.piece.role && !change.taken.includes(m.square))
    for (const { from, to } of change.moves) {
      const piece = this.pieces.get(to)
      if (!piece) continue
      if (!speed) { this.lands.set(to, now); continue }
      const [fromX, fromY] = this.place(from), held = to === change.moves[0].to ? change.held : null
      this.motions.push(held ? this.settling(to, piece, held, now) : { square: to, piece, fromX, fromY, started: now, duration, drop: false, scale: 1, rise: taking ? .42 : .05 })
    }
    for (const to of change.placed) {
      const piece = this.pieces.get(to)
      if (!piece) continue
      if (change.awaited) { this.awaited.add(to); continue }
      if (!speed) { this.lands.set(to, now); continue }
      const [x, y] = this.place(to)
      this.motions.push(change.held ? this.settling(to, piece, change.held, now) : { square: to, piece, fromX: x, fromY: y, started: now, duration: speed * 1.2, drop: true, scale: 1.9, rise: 0 })
    }
    // The next move puts the lit squares out.
    if (this.lights) this.lights.clear = Math.min(this.lights.clear, now - this.lights.started)
    this.redraw()
    return contact
  }

  private settling(square: Square, piece: Piece, { x, y, scale }: LetGo, started: number): Motion {
    return { square, piece, fromX: x, fromY: y, started, duration: SETTLE, drop: false, scale, rise: 0 }
  }

  /** Shows a piece that was awaited, as it lands. */
  arrive(square: Square) {
    if (!this.awaited.delete(square)) return
    this.lands.set(square, performance.now())
    this.redraw()
  }

  /** Something lands hard on a square. The square flashes and the pieces near it hop. */
  hit(square: Square, reach: number) {
    this.blows.push({ square, started: performance.now(), reach })
    this.redraw()
  }

  /** Sets up the pieces with a slam each. `delays` says when each one lands, in ms from now. */
  deal(delays: Map<Square, number>) {
    const now = performance.now(), duration = 190
    this.motions = [...this.pieces].map(([square, piece]) => {
      const [x, y] = this.place(square)
      return { square, piece, fromX: x, fromY: y, started: now + Math.max(0, (delays.get(square) ?? 0) - duration), duration, drop: true, scale: 2.3, rise: 0 }
    })
    this.redraw()
  }

  lift(square: Square | null) { this.lifted = square; this.redraw() }

  /**
   * Shows why a move is strong. Light runs square by square along every direction the piece attacks in. Where it matters the
   * squares stay lit, and the target turns red as the light gets to it; through a pin, it goes on to the piece behind.
   * Attacks by other pieces follow. Returns when the light gets to each target, and when all of it goes, in ms.
   */
  explain({ at, rays }: Reason): { arrivals: number[]; lasts: number } {
    let later = 0
    const starts = rays.map(({ from }) => (from === at ? 0 : OTHERS + CROSS * 1.5 * later++)), seen = new Map<Square, number>()
    rays.forEach(({ path, targets }, i) => { for (const target of targets) seen.set(target, Math.min(seen.get(target) ?? Infinity, starts[i] + (path.indexOf(target) + 1) * CROSS)) })
    const arrivals = [...seen.values()].sort((a, b) => a - b), lasts = Math.max(300, ...arrivals) + STAY
    this.lights = { at, rays, starts, started: performance.now(), clear: lasts }
    this.redraw()
    return { arrivals, lasts }
  }

  /** Lets a mated king fall over, `wait` ms from now. Returns when it hits the board, in ms. */
  topple(square: Square, wait: number): number {
    // Over the longer side, so that it falls into the board.
    if (this.lights) this.lights.clear = Math.max(this.lights.clear, wait + SWAY + FALL + STAY)
    this.fallen = { square, side: this.place(square)[0] < 4 ? 1 : -1, started: performance.now() + wait, wave: settings.value.effects === 'full' }
    this.redraw()
    return wait + SWAY + FALL
  }

  /** How far over the king is, from 0 upright to 1 lying down. It leans the other way first. */
  private tilt(now: number) {
    const age = now - this.fallen!.started
    if (age <= 0) return 0
    if (age < SWAY) return -.13 * Math.sin(Math.PI * age / SWAY)
    if (age < SWAY + FALL) return ((age - SWAY) / FALL) ** 2.4
    const bounce = (age - SWAY - FALL) / BOUNCE
    return 1 - (bounce < 1 ? .1 * Math.sin(Math.PI * bounce) : bounce < 1.6 ? .03 * Math.sin(Math.PI * (bounce - 1) / .6) : 0)
  }

  /** How strongly a blow is passing a square, from 0 to 1. */
  private shaken(square: Square, now: number) {
    const { fallen } = this, blows = fallen?.wave ? [...this.blows, { square: fallen.square, started: fallen.started + SWAY + FALL, reach: 10 }] : this.blows
    return Math.max(0, ...blows.map(({ square: at, started, reach }) => {
      const away = Math.max(Math.abs((square & 7) - (at & 7)), Math.abs((square >> 3) - (at >> 3))), t = (now - started - (away - 1) * WAVE) / HOP
      return !away || t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t) * Math.max(0, 1 - away / reach)
    }))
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
    const moving = this.motions.length > 0 || this.leaving.length > 0 || this.blows.length > 0 || this.lands.size > 0 || this.lights !== null || (this.fallen !== null && now < this.fallen.started + SWAY + FALL + WAVE * 8 + HOP)
    if (!moving && !this.dirty) return false
    this.dirty = false
    this.draw(now)
    return true
  }

  private draw(now: number) {
    const { ctx, pixels } = this, cell = pixels / 8
    ctx.drawImage(this.base, 0, 0)
    this.drawMarks(cell)
    this.blows = this.blows.filter(({ started, reach }) => now - started < HOP + reach * WAVE)
    for (const { square, started } of this.blows) if (now - started < FLASH) this.fill(square, '#fff', cell)
    if (this.fallen) for (let square = 0 as Square; square < 64; square++) {
      const light = this.shaken(square, now) ** 3
      if (light > 0) this.fill(square, this.lit(light * .95), cell)
    }
    this.drawLights(now, cell)

    const { coming } = this.marks
    if (coming && !this.pieces.has(coming.square)) {
      ctx.globalAlpha = .5
      this.stamp(coming.color, coming.role, ...this.place(coming.square), 1)
      ctx.globalAlpha = 1
    }

    const moving = new Set(this.motions.map(m => m.square))
    for (const [square, piece] of this.pieces) {
      if (square === this.hidden || square === this.lifted || moving.has(square) || this.awaited.has(square)) continue
      const [x, y] = this.place(square)
      const landed = this.lands.get(square)
      let scale = 1
      if (landed !== undefined) {
        const t = clamp((now - landed) / LAND)
        // Squashed by the landing, then back up past its size and to rest.
        scale = 1 - .2 * Math.exp(-5 * t) * Math.cos(10 * t)
        if (t >= 1) this.lands.delete(square)
      }
      const hit = this.struck(square, now), hop = this.shaken(square, now)
      if (square === this.fallen?.square && now > this.fallen.started) this.drawFallen(piece, x, y, now, cell)
      else this.stamp(piece.color, piece.role, x + Math.sin(hit * 26) * .07 * (1 - hit), y - hop * .16, scale + .16 * Math.sin(Math.PI * hit) * (1 - hit) + hop * .07)
    }
    this.leaving = this.leaving.filter(({ until }) => now < until)
    for (const { square, piece } of this.leaving) this.stamp(piece.color, piece.role, ...this.place(square), 1)
    for (const m of this.motions) {
      // A piece that will be set down is not there yet. One that slides is: a frame's time can be from before the move.
      if (m.drop && now < m.started) continue
      const t = clamp((now - m.started) / m.duration), e = strike(t), [x, y] = this.place(m.square)
      const lift = mix(m.scale, 1, e) + m.rise * Math.sin(Math.PI * e)
      const at = [mix(m.fromX, x, e), mix(m.fromY, y, e)] as const, height = lift - 1
      if (height > .01) {
        // Its shadow falls farther away, and wider, the higher the piece is.
        ctx.fillStyle = `rgba(22,20,15,${Math.min(.26, height * 1.8)})`
        ctx.beginPath(); ctx.ellipse((at[0] + .5) * cell, (at[1] + .84 + height * .5) * cell, (.3 + height * .3) * cell, (.1 + height * .12) * cell, 0, 0, Math.PI * 2); ctx.fill()
      }
      this.stamp(m.piece.color, m.piece.role, at[0], at[1] - height * .5, lift)
      if (t >= 1) this.lands.set(m.square, now)
    }
    this.motions = this.motions.filter(m => now - m.started < m.duration)
  }

  /** When the light gets to a target, in ms from the start. */
  private arrival(square: Square) {
    const { rays, starts } = this.lights!
    return Math.min(...rays.map(({ path, targets }, i) => (targets.includes(square) ? starts[i] + (path.indexOf(square) + 1) * CROSS : Infinity)))
  }

  /** How far a target is through its jolt, from 0 to 1. */
  private struck(square: Square, now: number) {
    const { lights } = this
    return lights?.rays.some(({ targets }) => targets.includes(square)) ? clamp((now - lights.started - this.arrival(square)) / 420) : 0
  }

  private drawLights(now: number, cell: number) {
    const { lights } = this
    if (!lights) return
    const age = now - lights.started, leave = clamp((age - lights.clear) / LEAVE)
    if (leave >= 1) { this.lights = null; return }
    /** A pulse passing a square that it reached `since` ms ago. */
    const pulse = (since: number) => (since <= 0 ? 0 : since < 45 ? since / 45 : 1 - clamp((since - 45) / 230))
    const lit = new Map<Square, number>(), targets = new Set<Square>()
    lights.rays.forEach(({ from, path, targets: ends }, i) => {
      const matters = ends.length > 0
      for (const [n, square] of (from === lights.at ? path : [from, ...path]).entries()) {
        const since = age - lights.starts[i] - (from === lights.at ? n + 1 : n) * CROSS
        const light = matters ? Math.max(pulse(since), pulse(since - AGAIN), .58 * clamp(since / 60)) : .6 * pulse(since) * (1 - n / 10)
        lit.set(square, Math.max(lit.get(square) ?? 0, light))
      }
      for (const end of ends) targets.add(end)
    })
    for (const [square, light] of lit) if (light > 0 && square !== lights.at) this.fill(square, this.lit(light * (1 - leave)), cell)
    for (const square of targets) {
      // A target fills from its middle, and empties the same way.
      const size = cell * easeOut(clamp((age - this.arrival(square)) / 150)) * (1 - easeOut(leave)), [x, y] = this.place(square)
      this.ctx.fillStyle = RED
      if (size > 0) this.ctx.fillRect((x + .5) * cell - size / 2, (y + .5) * cell - size / 2, size, size)
    }
  }

  /** The king turns on the edge of its base, and comes to rest in the middle of its square. */
  private drawFallen(piece: Piece, x: number, y: number, now: number, cell: number) {
    const { ctx } = this, { side } = this.fallen!, tilt = this.tilt(now), edge = .27 * side * Math.sign(tilt || 1), sprite = this.sprites.get(spriteKey(piece.color, piece.role))
    if (!sprite) return
    const rest = clamp(tilt)
    ctx.save()
    ctx.translate((x + .5 + edge - rest * side * .62) * cell, (y + .9 - rest * .12) * cell)
    ctx.rotate(tilt * side * Math.PI * .47)
    ctx.drawImage(sprite, (-.5 - edge) * cell, -.9 * cell, cell, cell)
    ctx.restore()
  }

  private stamp(color: Color, role: Role, x: number, y: number, scale: number) {
    const sprite = this.sprites.get(spriteKey(color, role))
    if (!sprite) return
    const cell = this.pixels / 8, size = cell * scale, inset = (cell - size) / 2
    this.ctx.drawImage(sprite, x * cell + inset, y * cell + inset, size, size)
  }

  /** The light on a square, from 0 to 1. */
  private lit(light: number) { const { light: color, strength } = markColors(settings.value.board); return `rgba(${color},${light * strength})` }

  private fill(square: Square, color: string, cell: number) {
    const [x, y] = this.place(square)
    this.ctx.fillStyle = color
    this.ctx.fillRect(x * cell, y * cell, cell, cell)
  }

  private drawMarks(cell: number) {
    const { ctx, marks } = this, { lastMove, dests, board } = settings.value, colors = markColors(board)
    if (this.hill) {
      for (const square of HILL) this.fill(square, 'rgba(226,59,42,.3)', cell)
      ctx.strokeStyle = '#e23b2a'; ctx.lineWidth = cell * .07; ctx.strokeRect(cell * 3, cell * 3, cell * 2, cell * 2)
    }
    if (lastMove) for (const square of new Set(marks.last)) this.fill(square, colors.last, cell)
    if (marks.gold !== null) this.fill(marks.gold, colors.gold, cell)
    if (marks.selected !== null) this.fill(marks.selected, colors.selected, cell)
    for (const square of marks.premove) this.fill(square, colors.premove, cell)
    for (const square of marks.offered) this.fill(square, colors.offered, cell)
    if (marks.check !== null) this.fill(marks.check, '#e23b2a', cell)
    if (dests) for (const square of marks.dests) {
      const [x, y] = this.place(square)
      ctx.fillStyle = colors.dest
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
    if (marks.over !== null) this.fill(marks.over, colors.over, cell)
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

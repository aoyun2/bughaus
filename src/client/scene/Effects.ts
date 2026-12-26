import { INKED, MARKS } from '../logo'
import { settings } from '../settings'
import type { Point } from './camera'
import { animate, clamp, easeOut, mix } from './ticker'

const RED = '#e3241b'
const BARS = MARKS.bars.map(bar => new Path2D(bar))
/** Their outlines in ink. */
const EDGES = { bars: INKED.bars.map(path => new Path2D(path)), dots: INKED.dots.map(path => new Path2D(path)) }
/** A little longer than either bar. */
const BAR = 55
const easeIn = (t: number) => t * t * t

/** Something drawn for a set time. `t` runs from 0 to 1. */
interface Act { started: number; duration: number; draw: (t: number) => void; done?: () => void }

/** The four screen corners of a board square. */
export type Quad = [Point, Point, Point, Point]

const centre = (quad: Quad): Point => ({ x: quad.reduce((s, p) => s + p.x, 0) / 4, y: quad.reduce((s, p) => s + p.y, 0) / 4 })
const across = (quad: Quad) => Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y)

/**
 * Effects over the whole stage, on one canvas in screen space so pieces can fly from board to board. The canvas is
 * hidden and costs nothing when no effect is running.
 */
export class Effects {
  readonly canvas = document.createElement('canvas')
  private ctx = this.canvas.getContext('2d')!
  private acts: Act[] = []
  private width = 0
  private height = 0

  constructor() {
    this.canvas.className = 'effects-canvas'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.hidden = true
  }

  resize(width: number, height: number) {
    const ratio = Math.min(2, devicePixelRatio)
    this.width = width; this.height = height
    this.canvas.width = width * ratio; this.canvas.height = height * ratio
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  }

  /** Ends everything at once, for when what it was drawn over moves. What the ends would show in turn is not drawn either. */
  clear() {
    for (const act of this.acts.splice(0)) act.done?.()
    this.acts = []
  }

  /**
   * A captured piece, in three beats that run into each other. The blow sends it up off the board towards the player.
   * It is thrown down at its place in the reserve, gathering speed. There it lands larger than the place and is
   * stamped flat into it, and `done` runs at that moment. `from` and `to` are its square and its place, `push` is the way the
   * blow went, `hit` is when it lands in ms from now, and `high` is how large it gets. A promoted piece turns into a pawn at
   * the top.
   */
  knock(sprites: [CanvasImageSource, CanvasImageSource], from: Point, size: number, to: Point, toSize: number, push: Point, hit: number, high: number, done: () => void) {
    if (settings.value.effects === 'off' || document.hidden) return done()
    const UP = 250, STAMP = 70, side = to.x < from.x ? -1 : 1, over = 1.75
    const far = Math.hypot(to.x - from.x, to.y - from.y), thrown = clamp(far * .62, 190, 300), whole = hit + UP + thrown + STAMP
    // It goes up the way it was pushed, clear of the piece that took it.
    const top = { x: from.x + push.x * size * .7, y: from.y - size * 1.5 + push.y * size * .3 }
    this.act(whole, t => {
      const age = t * whole - hit
      if (age < 0) return
      // `up` is the height it has reached, `down` is how far it is through the throw. It never stands still between the two.
      const { ctx } = this, up = 1 - (1 - clamp(age / UP)) ** 3, down = clamp((age - UP * .82) / (thrown + UP * .18)) ** 2.6, stamp = clamp((age - UP - thrown) / STAMP) ** 2
      const x = mix(mix(from.x, top.x, up), to.x, down), y = mix(mix(from.y, top.y, up), to.y, down)
      const s = mix(mix(size * mix(1.15, high, up), toSize * over, down), toSize, stamp)
      // It rocks on the way up, so that its shape can be read, and turns once on the way down, to land upright.
      const turn = Math.sin(age / 42) * .34 * Math.exp(-age / 190) * (1 - down) + side * Math.PI * 2 * down
      if (down < .6) {
        // The shadow stays on the square it left, and gets smaller as the piece is thrown.
        const left = 1 - down / .6
        ctx.fillStyle = `rgba(22,20,15,${.32 * up * left})`
        ctx.beginPath(); ctx.ellipse(from.x, from.y + size * .3, size * .5 * left, size * .17 * left, 0, 0, Math.PI * 2); ctx.fill()
      }
      ctx.save()
      ctx.translate(x, y); ctx.rotate(stamp > 0 ? 0 : turn)
      ctx.shadowColor = '#0006'; ctx.shadowBlur = size * .22 * up; ctx.shadowOffsetY = size * .3 * up * (1 - down)
      ctx.drawImage(sprites[age > UP * .8 ? 1 : 0], -s / 2, -s / 2, s, s)
      ctx.restore()
    }, done)
  }

  /**
   * Carries a piece through the air, from where it stands to where it will stand, and calls `done` as it arrives. It
   * keeps its size and angle at both ends, so nothing jumps. `sprites` are how it looks when it leaves and arrives,
   * `wait` holds it back, and `share` shortens the flight.
   */
  fly(sprites: [CanvasImageSource, CanvasImageSource], from: Point, size: number, to: Point, toSize: number, done: () => void, wait = 0, share = 1) {
    if (settings.value.effects === 'off' || document.hidden) return done()
    const distance = Math.hypot(to.x - from.x, to.y - from.y), lift = Math.min(150, distance * .32), turn = clamp((to.x - from.x) / 260, -1, 1) * .5, time = clamp(distance * .55, 190, 340) * share
    this.act(wait + time, whole => {
      const t = clamp((whole * (wait + time) - wait) / time)
      if (whole * (wait + time) < wait) return
      const e = t ** 1.9, x = mix(from.x, to.x, e), y = mix(from.y, to.y, e) - Math.sin(Math.PI * e) * lift, s = mix(size, toSize, e) * (1 + .55 * Math.sin(Math.PI * e)), { ctx } = this
      ctx.save()
      ctx.translate(x, y); ctx.rotate(Math.sin(Math.PI * e) * turn)
      ctx.drawImage(sprites[t < .5 ? 0 : 1], -s / 2, -s / 2, s, s)
      ctx.restore()
    }, done)
  }

  /** Lifts a piece off its square, by `height`, and slams it down after `hit` ms. `slam` runs at the impact. */
  slam(quad: Quad, piece: string, hit: number, height: number, slam: () => void) {
    const at = centre(quad), size = across(quad), sprite = new Image()
    sprite.src = piece
    let struck = false
    const strike = () => { if (!struck) { struck = true; slam() } }
    this.act(hit + 160, t => {
      const ms = t * (hit + 160), since = ms - hit, { ctx } = this
      if (since >= 0) strike()
      const lift = since < 0 ? 1 + height * easeOut(clamp(ms / (hit * .6))) * (1 - clamp((ms - hit + 95) / 95) ** 3) : 1 + .12 * Math.exp(-since / 50) * Math.cos(since / 30)
      const s = size * lift, up = (lift - 1) * size * .45
      ctx.save()
      ctx.shadowColor = '#0007'; ctx.shadowBlur = up; ctx.shadowOffsetY = up * .9
      if (sprite.complete) ctx.drawImage(sprite, at.x - s / 2, at.y - s / 2 - up, s, s)
      ctx.restore()
    }, strike)
  }

  /**
   * The logo's marks for a highly rated move, about as tall as a piece, at the corner of its square. A dot pops up, its
   * bar is drawn out of it, and the second follows. They bounce once together, then the bars run out through their tops
   * and the dots close after `stay` ms. They lie in the plane of the board. `clear` are points on screen that
   * the marks do not go towards.
   */
  marks(quad: Quad, brilliant: boolean, stay: number, clear: Point[]) {
    const tall = brilliant ? 1.02 : .8, count = brilliant ? 2 : 1, length = stay + 420
    const at = centre(quad), size = across(quad)
    // The first corner that is on screen and is not towards one of those points: top right, top left, bottom right, bottom left.
    const corners = ([[1, -1], [-1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => {
      const middle = { x: at.x + x * size * .56, y: at.y + (y < 0 ? -.75 : .95) * size }, angle = Math.atan2(middle.y - at.y, middle.x - at.x)
      const near = Math.min(Math.PI, ...clear.map(p => Math.abs(Math.atan2(Math.sin(Math.atan2(p.y - at.y, p.x - at.x) - angle), Math.cos(Math.atan2(p.y - at.y, p.x - at.x) - angle)))))
      const seen = middle.x > size * .3 && middle.x < this.width - size * .3 && middle.y > size * .5 && middle.y < this.height - size * .5
      return { x, y, room: seen ? near : -1 }
    })
    const corner = corners.find(({ room }) => room > .8) ?? corners.reduce((a, b) => (b.room > a.room ? b : a))
    this.act(length, t => {
      const age = t * length, { ctx } = this
      ctx.save()
      // From here on, one unit is one square and (0, 0) is the square's top left corner.
      ctx.transform(quad[1].x - quad[0].x, quad[1].y - quad[0].y, quad[3].x - quad[0].x, quad[3].y - quad[0].y, quad[0].x, quad[0].y)
      ctx.lineCap = 'round'
      const unit = tall / MARKS.height, hop = Math.sin(Math.PI * clamp((age - 480) / 230)) * .09
      ctx.translate(corner.x > 0 ? 1.06 : -.06, (corner.y < 0 ? .3 : 1.72) - hop); ctx.scale(unit, unit); ctx.translate(count === 2 ? -MARKS.width / 2 : -15, -MARKS.height)
      for (let i = 0; i < count; i++) this.mark(i, age - i * 95, stay)
      ctx.restore()
    })
  }

  private mark(i: number, age: number, stay: number) {
    const { ctx } = this, [x, y] = MARKS.dots[i], out = age - stay
    if (age <= 0) return
    const spring = (at: number, beat: number) => (at <= 0 ? 0 : 1 - Math.exp(-at / (beat * 1.5)) * Math.cos(at / beat))
    const dot = MARKS.dot * spring(age, 42) * (1 - easeIn(clamp((out - 60) / 190)))
    // The bar is drawn upwards out of the dot, then stretches past its length, thinner, and settles.
    const drawn = clamp(spring(age - 70, 62)), stretch = age - 70 < 62 * Math.PI / 2 ? 1 : spring(age - 70, 62), leave = easeIn(clamp(out / 230)), foot = i ? [43, 58] : [15, 57]
    ctx.save()
    ctx.translate(foot[0], foot[1]); ctx.rotate(Math.sin(age / 58) * .1 * Math.exp(-age / 210)); ctx.scale(1 / Math.sqrt(stretch), stretch); ctx.translate(-foot[0], -foot[1] - leave * 16)
    ctx.strokeStyle = ctx.fillStyle = RED; ctx.lineWidth = MARKS.weight * 1.5 * (1 - leave * .55)
    // A wide smooth line shows only inside the outline that was drawn in ink. The path runs from the top down, so what is left of it shortens from its end.
    if (age > 70 && leave < 1) { ctx.clip(EDGES.bars[i]); ctx.setLineDash([BAR * drawn * (1 - leave), BAR * 2]); ctx.lineDashOffset = -BAR * (1 - drawn); ctx.stroke(BARS[i]) }
    ctx.restore()
    if (dot > .1 && out < 250) { ctx.save(); ctx.fillStyle = RED; ctx.translate(x, y); ctx.scale(dot * 1.12 / MARKS.dot, dot * 1.12 / MARKS.dot); ctx.translate(-x, -y); ctx.fill(EDGES.dots[i]); ctx.restore() }
  }

  private act(duration: number, draw: Act['draw'], done?: () => void) {
    this.acts.push({ started: performance.now(), duration, draw, done })
    this.run()
  }

  private run() {
    this.canvas.hidden = false
    animate(this.frame)
  }

  private frame = (now: number) => {
    const { ctx } = this
    ctx.clearRect(0, 0, this.width, this.height)
    const ended: Act[] = []
    for (const act of this.acts) {
      const t = clamp((now - act.started) / act.duration)
      act.draw(t)
      if (t >= 1) ended.push(act)
    }
    this.acts = this.acts.filter(act => !ended.includes(act))
    for (const act of ended) act.done?.()

    if (this.acts.length) return true
    this.canvas.hidden = true
    return false
  }
}

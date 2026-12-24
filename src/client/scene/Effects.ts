import { MARKS } from '../logo'
import { settings } from '../settings'
import type { Point } from './camera'
import { animate, clamp, easeInOut, easeOut, mix } from './ticker'

const YELLOW = '#ffcb2e', ORANGE = '#f0480f'
const BARS = MARKS.bars.map(bar => new Path2D(bar))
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

  clear() {
    for (const act of this.acts.splice(0)) act.done?.()
  }

  /**
   * Carries a piece through the air, from where it stands to where it will stand, and calls `done` as it arrives. It
   * keeps its size and angle at both ends, so nothing jumps. `sprites` are how it looks when it leaves and arrives,
   * `wait` holds it back, and `share` shortens the flight.
   */
  fly(sprites: [CanvasImageSource, CanvasImageSource], from: Point, size: number, to: Point, toSize: number, done: () => void, wait = 0, share = 1) {
    if (settings.value.effects === 'off' || document.hidden) return done()
    const distance = Math.hypot(to.x - from.x, to.y - from.y), lift = Math.min(150, distance * .32), turn = clamp((to.x - from.x) / 260, -1, 1) * .5, time = clamp(distance * .9, 300, 560) * share
    this.act(wait + time, whole => {
      const t = clamp((whole * (wait + time) - wait) / time)
      if (whole * (wait + time) < wait) return
      const e = easeInOut(t), x = mix(from.x, to.x, e), y = mix(from.y, to.y, e) - Math.sin(Math.PI * e) * lift, s = mix(size, toSize, e) * (1 + .28 * Math.sin(Math.PI * e)), { ctx } = this
      ctx.save()
      ctx.translate(x, y); ctx.rotate(Math.sin(Math.PI * e) * turn)
      const changed = sprites[0] === sprites[1] ? 0 : clamp((t - .4) / .2)
      for (const [sprite, alpha] of [[sprites[0], 1 - changed], [sprites[1], changed]] as const) if (alpha > 0) { ctx.globalAlpha = alpha; ctx.drawImage(sprite, -s / 2, -s / 2, s, s) }
      ctx.restore()
    }, done)
  }

  /** A ring where a piece is taken or dropped. */
  impact(quad: Quad, strength: number) {
    if (settings.value.effects !== 'full') return
    const { x, y } = centre(quad), size = across(quad)
    this.act(260, t => this.ring(x, y, size * mix(.45, .95, easeOut(t)), `rgba(255,250,238,${.45 * (1 - t) * strength})`, 2 * (1 - t) + .5))
  }

  /** Lifts a piece off its square, by `height`, and slams it down after `hit` ms. `slam` runs at the impact. */
  slam(quad: Quad, piece: string, hit: number, height: number, slam: () => void) {
    const at = centre(quad), size = across(quad), sprite = new Image()
    sprite.src = piece
    let struck = false
    this.act(hit + 160, t => {
      const ms = t * (hit + 160), since = ms - hit, { ctx } = this
      if (since >= 0 && !struck) { struck = true; slam() }
      const lift = since < 0 ? 1 + height * easeOut(clamp(ms / (hit * .6))) * (1 - clamp((ms - hit + 95) / 95) ** 3) : 1 + .12 * Math.exp(-since / 50) * Math.cos(since / 30)
      const s = size * lift, up = (lift - 1) * size * .45
      ctx.save()
      ctx.shadowColor = '#0007'; ctx.shadowBlur = up; ctx.shadowOffsetY = up * .9
      if (sprite.complete) ctx.drawImage(sprite, at.x - s / 2, at.y - s / 2 - up, s, s)
      ctx.restore()
    })
  }

  /**
   * The logo's marks for a highly rated move, about as tall as a piece, at the corner of its square. A dot pops up, its
   * bar is drawn out of it, and the second follows. They bounce once together, then the bars run out through their tops
   * and the dots close. A brilliant move also throws a few strokes like the logo's out of its square. All of it lies in
   * the plane of the board.
   */
  marks(quad: Quad, brilliant: boolean) {
    const tall = brilliant ? 1.02 : .8, count = brilliant ? 2 : 1, stay = brilliant ? 860 : 640, length = stay + 420
    // At the right edge of the screen they go to the other corner.
    const right = quad[1].x + across(quad) * .5 < this.width
    this.act(length, t => {
      const age = t * length, { ctx } = this
      ctx.save()
      // From here on, one unit is one square and (0, 0) is the square's top left corner.
      ctx.transform(quad[1].x - quad[0].x, quad[1].y - quad[0].y, quad[3].x - quad[0].x, quad[3].y - quad[0].y, quad[0].x, quad[0].y)
      ctx.lineCap = 'round'
      if (brilliant) this.strokes(age)
      const unit = tall / MARKS.height, hop = Math.sin(Math.PI * clamp((age - 480) / 230)) * .09
      ctx.translate(right ? 1.06 : -.06, .3 - hop); ctx.scale(unit, unit); ctx.translate(count === 2 ? -MARKS.width / 2 : -15, -MARKS.height)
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
    ctx.strokeStyle = ctx.fillStyle = ORANGE; ctx.lineWidth = MARKS.weight * 1.15 * (1 - leave * .55)
    // The path runs from the top down, so what is left of it shortens from its end.
    if (age > 70 && leave < 1) { ctx.setLineDash([BAR * drawn * (1 - leave), BAR * 2]); ctx.lineDashOffset = -BAR * (1 - drawn); ctx.stroke(BARS[i]) }
    ctx.restore()
    if (dot > .1 && out < 250) { ctx.fillStyle = ORANGE; ctx.beginPath(); ctx.arc(x, y, dot * 1.12, 0, Math.PI * 2); ctx.fill() }
  }

  /** Strokes thrown out around a square: each grows from its inner end and is gone from there too. */
  private strokes(age: number) {
    const { ctx } = this, count = 10
    for (let i = 0; i < count; i++) {
      const t = clamp((age - (i % 2) * 40) / 430), long = i % 2 ? .62 : 1
      if (t <= 0 || t >= 1) continue
      const angle = (i + .5) / count * Math.PI * 2, head = .68 + easeOut(clamp(t * 1.5)) * .5 * long, tail = .68 + easeInOut(clamp(t * 1.25 - .25)) * .5 * long
      ctx.strokeStyle = i % 2 ? ORANGE : YELLOW; ctx.lineWidth = .085 * (1 - t * .5)
      ctx.beginPath(); ctx.moveTo(.5 + Math.cos(angle) * tail, .5 + Math.sin(angle) * tail); ctx.lineTo(.5 + Math.cos(angle) * Math.max(head, tail + .001), .5 + Math.sin(angle) * Math.max(head, tail + .001)); ctx.stroke()
    }
  }

  /** The king's square breaks out in a shock when it is mated. */
  mate(quad: Quad) {
    const { effects } = settings.value
    if (effects === 'off') return
    const c = centre(quad), size = across(quad)
    this.act(800, t => this.ring(c.x, c.y, size * mix(.4, effects === 'full' ? 7 : 2.5, easeOut(t)), `rgba(211,48,27,${.75 * (1 - t)})`, 7 * (1 - t) + 1))
    if (effects !== 'full') return
    this.act(1000, t => { if (t > .12) this.ring(c.x, c.y, size * mix(.4, 5, easeOut((t - .12) / .88)), `rgba(211,48,27,${.5 * (1 - t)})`, 3 * (1 - t) + .5) })
  }

  /** The winners' pieces are thrown in the air. */
  celebrate(images: CanvasImageSource[]) {
    if (settings.value.effects !== 'full' || !images.length) return
    const size = clamp(this.width * .085, 30, 60)
    for (let i = 0; i < 26; i++) {
      const image = images[i % images.length], side = i % 2, x0 = side ? this.width + size : -size, vx = (side ? -1 : 1) * this.width * (.16 + Math.random() * .5)
      const y0 = this.height * (.75 + Math.random() * .2), vy = -this.height * (1 + Math.random() * .55), g = this.height * 1.75, spin = (Math.random() - .5) * 11
      this.act(2300 + Math.random() * 500, t => {
        const s = t * 2.5
        this.ctx.save(); this.ctx.translate(x0 + vx * s, y0 + vy * s + g * s * s / 2); this.ctx.rotate(spin * s)
        this.ctx.drawImage(image, -size / 2, -size / 2, size, size)
        this.ctx.restore()
      })
    }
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

  private ring(x: number, y: number, radius: number, color: string, width: number) {
    const { ctx } = this
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke()
  }
}

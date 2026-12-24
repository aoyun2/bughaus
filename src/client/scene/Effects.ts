import { settings } from '../settings'
import type { Point } from './camera'
import { animate, clamp, easeInOut, easeOut, mix } from './ticker'

const PEN = '#e0361f'
/** Splinters in the colours of the board. */
const CHIPS = ['#f0d9b5', '#b58863', '#fbf1df', '#8c6242']

interface Spark { x: number; y: number; vx: number; vy: number; life: number; age: number; size: number; color: string; gravity: number; spin: number; chip: boolean }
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
  private sparks: Spark[] = []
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
    this.sparks = []
    for (const act of this.acts.splice(0)) act.done?.()
  }

  /** A captured piece arcs from its square to the reserve it joins. `done` runs on arrival, or at once with effects off. */
  fly(sprite: CanvasImageSource, from: Point, size: number, to: Point, toSize: number, done: () => void) {
    if (settings.value.effects === 'off' || document.hidden) return done()
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    const lift = Math.min(150, distance * .32), turn = (to.x > from.x ? 1 : -1) * .5
    this.act(clamp(distance * .9, 320, 620), t => {
      const e = easeInOut(t), x = mix(from.x, to.x, e), y = mix(from.y, to.y, e) - Math.sin(Math.PI * e) * lift
      const s = mix(size, toSize, e) * (1 + .28 * Math.sin(Math.PI * e))
      const { ctx } = this
      ctx.save()
      ctx.translate(x, y); ctx.rotate(Math.sin(Math.PI * e) * turn)
      ctx.drawImage(sprite, -s / 2, -s / 2, s, s)
      ctx.restore()
    }, done)
  }

  /** Dust where a piece is taken or dropped. */
  impact(quad: Quad, strength: number) {
    if (settings.value.effects !== 'full') return
    const { x, y } = centre(quad), size = across(quad)
    this.burst(x, y, Math.round(7 * strength), size * 3.2, CHIPS, size * .07, 520)
    this.act(260, t => this.ring(x, y, size * mix(.45, .95, easeOut(t)), `rgba(255,250,238,${.45 * (1 - t) * strength})`, 2 * (1 - t) + .5))
  }

  /** A red pen circles the move and writes its mark, as an annotator would. */
  grade(quad: Quad, brilliant: boolean) {
    const { effects } = settings.value
    if (effects === 'off') return
    const c = centre(quad), size = across(quad), length = brilliant ? 2300 : 1800
    this.act(length, t => this.annotate(quad, brilliant ? 2 : 1, t * length))
    if (effects === 'full') this.burst(c.x, c.y, brilliant ? 26 : 10, size * (brilliant ? 8 : 5.5), CHIPS, size * .13, brilliant ? 1100 : 800, true)
  }

  /** The king's square breaks out in a shock when it is mated. */
  mate(quad: Quad) {
    const { effects } = settings.value
    if (effects === 'off') return
    const c = centre(quad), size = across(quad)
    this.act(800, t => this.ring(c.x, c.y, size * mix(.4, effects === 'full' ? 7 : 2.5, easeOut(t)), `rgba(207,42,30,${.75 * (1 - t)})`, 7 * (1 - t) + 1))
    if (effects !== 'full') return
    this.act(1000, t => { if (t > .12) this.ring(c.x, c.y, size * mix(.4, 5, easeOut((t - .12) / .88)), `rgba(207,42,30,${.5 * (1 - t)})`, 3 * (1 - t) + .5) })
    this.burst(c.x, c.y, 40, size * 9, CHIPS, size * .1, 1000)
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

  private burst(x: number, y: number, count: number, speed: number, colors: string[], size: number, life: number, chip = false) {
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2 + Math.random() * .5, v = speed * (.35 + Math.random() * .65)
      this.sparks.push({
        x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, life: life / 1000 * (.6 + Math.random() * .4), age: 0,
        size: size * (.5 + Math.random() * .8), color: colors[i % colors.length], gravity: speed * .9, spin: chip ? (Math.random() - .5) * 14 : 0, chip,
      })
    }
    this.run()
  }

  private run() {
    this.canvas.hidden = false
    animate(this.frame)
  }

  private frame = (now: number, dt: number) => {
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

    for (const s of this.sparks) {
      s.age += dt
      if (s.age < 0) continue
      const drag = Math.exp(-(s.chip ? 2.1 : 3.6) * dt)
      s.vx *= drag; s.vy = s.vy * drag + s.gravity * dt * (s.chip ? .55 : .35)
      s.x += s.vx * dt; s.y += s.vy * dt
      const left = 1 - s.age / s.life
      if (left <= 0) continue
      ctx.globalAlpha = Math.min(1, left * 2)
      ctx.fillStyle = s.color
      if (s.chip) {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.age * s.spin * .6); ctx.scale(1, Math.cos(s.age * s.spin))
        ctx.fillRect(-s.size / 2, -s.size / 2, s.size, s.size)
        ctx.restore()
      } else { ctx.beginPath(); ctx.arc(s.x, s.y, s.size * left, 0, Math.PI * 2); ctx.fill() }
    }
    ctx.globalAlpha = 1
    this.sparks = this.sparks.filter(s => s.age < s.life && s.y < this.height + 40)
    if (this.acts.length || this.sparks.length) return true
    this.canvas.hidden = true
    return false
  }

  private ring(x: number, y: number, radius: number, color: string, width: number) {
    const { ctx } = this
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke()
  }

  /** Draws part of a path, as a pen would. `amount` runs from 0 to 1. */
  private stroke(path: Path2D, length: number, amount: number) {
    if (amount <= 0) return
    this.ctx.setLineDash([length * amount, length * 2])
    this.ctx.stroke(path)
  }

  private annotate(quad: Quad, marks: number, ms: number) {
    const { ctx } = this, c = centre(quad), size = across(quad), r = size * .56, total = marks === 2 ? 2300 : 1800
    ctx.save()
    ctx.globalAlpha = 1 - clamp((ms - (total - 260)) / 260)
    ctx.strokeStyle = PEN; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2.5, size * .068)
    // One loose turn that overshoots its start, as a quick circle does.
    const loop = new Path2D()
    for (let i = 0; i <= 44; i++) {
      const angle = -2.2 + i / 44 * 6.9, wobble = 1 + .045 * Math.sin(angle * 2 + .6) + i / 44 * .07
      loop[i ? 'lineTo' : 'moveTo'](c.x + Math.cos(angle) * r * wobble * 1.04, c.y + Math.sin(angle) * r * wobble * .98)
    }
    this.stroke(loop, r * 7.4, easeInOut(clamp(ms / 300)))
    // The marks go above and to the right, or to the left at the edge of the stage.
    const side = c.x + size * 1.35 > this.width ? -1 : 1, x = c.x + side * size * .78, y = c.y - size * .72
    ctx.lineWidth = Math.max(3.5, size * .11)
    for (let i = 0; i < marks; i++) {
      const at = x + (i - (marks - 1) / 2) * size * .27, start = 300 + i * 150, bar = new Path2D()
      bar.moveTo(at + size * .06, y - size * .36); bar.lineTo(at - size * .015, y + size * .13)
      this.stroke(bar, size * .5, easeOut(clamp((ms - start) / 90)))
      if (ms > start + 110) { ctx.setLineDash([]); ctx.beginPath(); ctx.arc(at - size * .045, y + size * .33, ctx.lineWidth * .58, 0, Math.PI * 2); ctx.fillStyle = PEN; ctx.fill() }
    }
    ctx.restore()
  }
}

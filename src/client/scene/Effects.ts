import { settings } from '../settings'
import type { Point } from './camera'
import { animate, clamp, easeInOut, easeOut, mix, spring } from './ticker'

const AMBER = '#f2a93b'
const LEAVES = ['#f2a93b', '#f7c873', '#8cc79b', '#d9772f', '#efebdd']

interface Spark { x: number; y: number; vx: number; vy: number; life: number; age: number; size: number; color: string; gravity: number; spin: number; leaf: boolean }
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
    this.burst(x, y, Math.round(7 * strength), size * 3.2, ['#efebdd', '#d9b98a', '#a6b3a8'], size * .07, 520)
    this.act(260, t => this.ring(x, y, size * mix(.45, .95, easeOut(t)), `rgba(239,235,221,${.45 * (1 - t) * strength})`, 2 * (1 - t) + .5))
  }

  /** Light round the square and a burst of leaves for a move the engine rates highly. */
  grade(quad: Quad, brilliant: boolean) {
    const { effects } = settings.value
    if (effects === 'off') return
    const c = centre(quad), size = across(quad), full = effects === 'full'
    this.act(full ? 900 : 650, t => this.trace(quad, t))
    this.badge(quad, brilliant ? '!!' : '!', full ? 1900 : 1500)
    if (!full) return
    this.act(560, t => this.ring(c.x, c.y, size * mix(.5, brilliant ? 2.4 : 1.6, easeOut(t)), `rgba(247,200,115,${.7 * (1 - t)})`, 5 * (1 - t)))
    this.burst(c.x, c.y, brilliant ? 30 : 11, size * (brilliant ? 8.5 : 6), LEAVES, size * .12, brilliant ? 1500 : 1000, true)
    if (brilliant) this.act(420, t => this.wash(c, `rgba(242,169,59,${.2 * (1 - t) ** 2})`))
  }

  /** The king's square breaks out in a shock when it is mated. */
  mate(quad: Quad) {
    const { effects } = settings.value
    if (effects === 'off') return
    const c = centre(quad), size = across(quad)
    this.act(800, t => this.ring(c.x, c.y, size * mix(.4, effects === 'full' ? 7 : 2.5, easeOut(t)), `rgba(232,128,106,${.75 * (1 - t)})`, 7 * (1 - t) + 1))
    if (effects !== 'full') return
    this.act(1000, t => { if (t > .12) this.ring(c.x, c.y, size * mix(.4, 5, easeOut((t - .12) / .88)), `rgba(247,200,115,${.5 * (1 - t)})`, 3 * (1 - t) + .5) })
    this.act(380, t => this.wash(c, `rgba(255,120,100,${.24 * (1 - t) ** 2})`))
    this.burst(c.x, c.y, 40, size * 9, ['#e8806a', '#efebdd', '#f2a93b'], size * .1, 1000)
  }

  /** Leaves thrown up from both sides of the stage for the winning team. */
  celebrate() {
    if (settings.value.effects !== 'full') return
    for (const side of [0, 1]) for (let i = 0; i < 46; i++) {
      const angle = -Math.PI / 2 + (side ? -1 : 1) * (.25 + Math.random() * .55), speed = this.height * (.7 + Math.random() * .75)
      this.sparks.push({
        x: side ? this.width + 8 : -8, y: this.height * (.62 + Math.random() * .2), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: 2.1 + Math.random() * 1.2, age: -Math.random() * .22, size: 5 + Math.random() * 5, color: LEAVES[i % LEAVES.length], gravity: this.height * 1.05,
        spin: (Math.random() - .5) * 16, leaf: true,
      })
    }
    this.run()
  }

  private act(duration: number, draw: Act['draw'], done?: () => void) {
    this.acts.push({ started: performance.now(), duration, draw, done })
    this.run()
  }

  private burst(x: number, y: number, count: number, speed: number, colors: string[], size: number, life: number, leaf = false) {
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2 + Math.random() * .5, v = speed * (.35 + Math.random() * .65)
      this.sparks.push({
        x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, life: life / 1000 * (.6 + Math.random() * .4), age: 0,
        size: size * (.5 + Math.random() * .8), color: colors[i % colors.length], gravity: speed * .9, spin: leaf ? (Math.random() - .5) * 14 : 0, leaf,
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
      const drag = Math.exp(-(s.leaf ? 2.1 : 3.6) * dt)
      s.vx *= drag; s.vy = s.vy * drag + s.gravity * dt * (s.leaf ? .55 : .35)
      s.x += s.vx * dt; s.y += s.vy * dt
      const left = 1 - s.age / s.life
      if (left <= 0) continue
      ctx.globalAlpha = Math.min(1, left * 2)
      ctx.fillStyle = s.color
      if (s.leaf) {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.age * s.spin * .6); ctx.scale(1, Math.cos(s.age * s.spin))
        ctx.beginPath(); ctx.moveTo(-s.size, 0); ctx.quadraticCurveTo(0, -s.size * .85, s.size, 0); ctx.quadraticCurveTo(0, s.size * .85, -s.size, 0); ctx.fill()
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

  private wash({ x, y }: Point, color: string) {
    const { ctx } = this, reach = Math.max(this.width, this.height) * .7
    const glow = ctx.createRadialGradient(x, y, 0, x, y, reach)
    glow.addColorStop(0, color); glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = glow; ctx.fillRect(0, 0, this.width, this.height)
  }

  /** An amber line runs round the square's edge, then spreads and fades. */
  private trace(quad: Quad, t: number) {
    const { ctx } = this, c = centre(quad), drawn = easeOut(clamp(t / .45)), out = clamp((t - .5) / .5), grow = 1 + .16 * easeOut(out)
    const sides = quad.map((p, i) => Math.hypot(quad[(i + 1) % 4].x - p.x, quad[(i + 1) % 4].y - p.y)), length = sides.reduce((a, b) => a + b) * grow
    ctx.save()
    ctx.globalAlpha = 1 - out
    ctx.beginPath()
    quad.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](c.x + (p.x - c.x) * grow, c.y + (p.y - c.y) * grow))
    ctx.closePath()
    ctx.setLineDash([length * drawn, length])
    ctx.strokeStyle = AMBER; ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2.5, across(quad) * .08); ctx.stroke()
    ctx.restore()
  }

  private badge(quad: Quad, mark: string, duration: number) {
    const at = quad[1], half = Math.max(10, across(quad) * .23)
    this.act(duration, t => {
      const { ctx } = this, grown = spring(clamp(t * duration / 620)), out = clamp((t - .82) / .18)
      ctx.save()
      ctx.translate(at.x - half * .3, at.y + half * .3); ctx.scale(grown, grown); ctx.rotate((1 - grown) * -.5 + .1); ctx.globalAlpha = 1 - out
      ctx.fillStyle = '#b86f12'; ctx.beginPath(); ctx.roundRect(-half, -half + half * .22, half * 2, half * 2, half * .5); ctx.fill()
      ctx.fillStyle = AMBER; ctx.beginPath(); ctx.roundRect(-half, -half, half * 2, half * 2, half * .5); ctx.fill()
      ctx.fillStyle = '#241503'; ctx.font = `800 ${half * 1.5}px "Bricolage Grotesque Variable", sans-serif`
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(mark, 0, half * .1)
      ctx.restore()
    })
  }
}

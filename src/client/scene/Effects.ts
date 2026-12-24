import { drawMark } from '../logo'
import { settings } from '../settings'
import type { Point } from './camera'
import { animate, clamp, easeInOut, easeOut, mix } from './ticker'

const BLUE = '#1b57e0', DEEP = '#0a3bb0', YELLOW = '#ffd02f'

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

  /** A ring where a piece is taken or dropped. */
  impact(quad: Quad, strength: number) {
    if (settings.value.effects !== 'full') return
    const { x, y } = centre(quad), size = across(quad)
    this.act(260, t => this.ring(x, y, size * mix(.45, .95, easeOut(t)), `rgba(255,250,238,${.45 * (1 - t) * strength})`, 2 * (1 - t) + .5))
  }

  /**
   * A comic-book burst for a highly rated move. For a brilliant one the light drops, lines close in on the piece, it
   * is lifted and slammed down, and a jagged star breaks out behind it with "!!". The star then shrinks into the
   * badge that `badge` leaves on the board. `slam` runs at the moment of impact. Without `wide`, nothing is drawn
   * beyond the star.
   */
  grade(quad: Quad, brilliant: boolean, wide: boolean, piece: string, badge: () => void, slam: () => void) {
    const { effects } = settings.value
    if (effects === 'off') return badge()
    const at = centre(quad), size = across(quad), sprite = new Image(), full = effects === 'full', hit = full && brilliant ? 330 : 90, length = full && brilliant ? 1750 : 1150
    sprite.src = piece
    const star = jagged(brilliant ? 15 : 11), corner = { x: (quad[1].x - at.x) * .86, y: (quad[1].y - at.y) * .84 }, side = at.x > this.width / 2 ? -1 : 1, tilt = side * .16
    let struck = false
    this.act(length, t => {
      const ms = t * length, { ctx } = this
      if (full && brilliant && wide) this.focus(at, size, ms, hit)
      if (ms >= hit && !struck) {
        struck = true
        slam()
      }
      const since = ms - hit, leave = easeInOut(clamp((ms - (length - 330)) / 330))
      if (since >= 0) {
        // Out past its size and back, then away to the corner of the square.
        const grown = 1 + 1.9 * Math.exp(-since / 70) * Math.cos(since / 46) - 1.9 * Math.exp(-since / 26), reach = size * (brilliant ? 2.45 : 1.15)
        const r = Math.max(0, mix(reach * clamp(since / 70) * grown, size * .25, leave)), x = at.x + corner.x * leave, y = at.y + corner.y * leave
        if (full && brilliant && wide) for (const lag of [0, 90]) if (since > lag) {
          const k = clamp((since - lag) / 520)
          ctx.globalAlpha = 1 - k
          this.ring(at.x, at.y, size * mix(.8, 7, easeOut(k)), lag ? YELLOW : '#ffffff', size * .22 * (1 - k) + 1)
          ctx.globalAlpha = 1
        }
        ctx.save()
        ctx.translate(x, y); ctx.rotate(tilt + since / 9000 * (1 - leave))
        if (brilliant) this.star(star, r * 1.14, DEEP, .16)
        this.star(star, r, brilliant ? BLUE : '#ffffff')
        this.dots(star, r, brilliant ? DEEP : BLUE)
        ctx.restore()
        this.marks(brilliant ? 2 : 1, { x: mix(at.x + side * size * (brilliant ? 1.02 : .62), x, leave), y: mix(at.y - size * (brilliant ? 1.12 : .6), y, leave) }, mix(size * (brilliant ? 2.15 : .85), size * .31, leave), tilt * (1 - leave), since, brilliant ? YELLOW : BLUE)
      }
      // The piece itself, drawn over its star.
      if (full && brilliant) {
        const lift = ms < hit ? 1 + .95 * easeOut(clamp(ms / 190)) * (1 - clamp((ms - 230) / 100) ** 3) : 1 + .16 * Math.exp(-since / 90) * Math.cos(since / 45)
        const s = size * lift, up = (lift - 1) * size * .45
        ctx.save()
        ctx.shadowColor = `rgba(0,0,0,${.5 * (1 - leave)})`; ctx.shadowBlur = 6 + up; ctx.shadowOffsetY = up * .9
        if (sprite.complete) ctx.drawImage(sprite, at.x - s / 2, at.y - s / 2 - up, s, s)
        ctx.restore()
      }
    }, badge)
  }

  /** The light drops everywhere but the square, and comic-book lines close in on it. */
  private focus(at: Point, size: number, ms: number, hit: number) {
    const { ctx, width, height } = this, dark = .5 * clamp(ms / 120) * (1 - clamp((ms - hit - 380) / 420))
    if (dark <= 0) return
    const far = Math.hypot(width, height), glow = ctx.createRadialGradient(at.x, at.y, size * .7, at.x, at.y, size * 4.5)
    glow.addColorStop(0, 'rgba(22,20,15,0)'); glow.addColorStop(1, `rgba(22,20,15,${dark})`)
    ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height)
    const lines = clamp(ms / 160) * (1 - clamp((ms - hit) / 160))
    if (lines <= 0) return
    ctx.fillStyle = `rgba(255,255,255,${.85 * lines})`
    ctx.beginPath()
    for (let i = 0; i < 44; i++) {
      // Uneven, but the same from frame to frame.
      const jitter = Math.sin(i * 12.9898) * 43758.5453, noise = jitter - Math.floor(jitter), angle = (i + noise * .7) / 44 * Math.PI * 2, thick = .008 + noise * .022
      const near = size * (mix(5.5, 2, easeOut(clamp(ms / hit))) + noise * 1.6)
      ctx.moveTo(at.x + Math.cos(angle) * near, at.y + Math.sin(angle) * near)
      ctx.lineTo(at.x + Math.cos(angle - thick) * far, at.y + Math.sin(angle - thick) * far)
      ctx.lineTo(at.x + Math.cos(angle + thick) * far, at.y + Math.sin(angle + thick) * far)
    }
    ctx.fill()
  }

  private star(path: Path2D, radius: number, color: string, turn = 0) {
    const { ctx } = this
    ctx.save()
    ctx.rotate(turn); ctx.scale(radius, radius)
    ctx.fillStyle = color; ctx.fill(path)
    ctx.restore()
  }

  /** Halftone: printed dots that grow towards the points of the star. */
  private dots(path: Path2D, radius: number, color: string) {
    const { ctx } = this, step = .115
    if (radius < 14) return
    ctx.save()
    ctx.scale(radius, radius); ctx.clip(path)
    ctx.fillStyle = color
    ctx.beginPath()
    for (let row = -9; row <= 9; row++) for (let column = -9; column <= 9; column++) {
      const x = (column + (row & 1) / 2) * step, y = row * step * .87, d = Math.hypot(x, y), r = step * .5 * clamp((d - .42) / .5)
      if (r > .004) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2) }
    }
    ctx.fill()
    ctx.restore()
  }

  /** The logo's exclamation marks. The second lands just after the first. */
  private marks(count: 1 | 2, at: Point, size: number, angle: number, since: number, color: string) {
    const { ctx } = this
    ctx.save()
    ctx.translate(at.x, clamp(at.y, size * .55, this.height)); ctx.rotate(angle)
    for (const i of count === 2 ? [0, 1] as const : [0] as const) {
      const age = since - i * 75
      if (age <= 0) continue
      ctx.globalAlpha = clamp(age / 40)
      drawMark(ctx, 0, 0, size * (1 + 1.5 * Math.exp(-age / 45)), color, i, count === 1)
    }
    ctx.restore()
  }

  /** The king's square breaks out in a shock when it is mated. */
  mate(quad: Quad) {
    const { effects } = settings.value
    if (effects === 'off') return
    const c = centre(quad), size = across(quad)
    this.act(800, t => this.ring(c.x, c.y, size * mix(.4, effects === 'full' ? 7 : 2.5, easeOut(t)), `rgba(255,86,54,${.75 * (1 - t)})`, 7 * (1 - t) + 1))
    if (effects !== 'full') return
    this.act(1000, t => { if (t > .12) this.ring(c.x, c.y, size * mix(.4, 5, easeOut((t - .12) / .88)), `rgba(255,86,54,${.5 * (1 - t)})`, 3 * (1 - t) + .5) })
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

/** A star with uneven points, of radius 1. */
function jagged(points: number): Path2D {
  const path = new Path2D()
  for (let i = 0; i < points * 2; i++) {
    const angle = i / (points * 2) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? .62 : [1, .84, .95, .8, .98][(i / 2) % 5]
    path[i ? 'lineTo' : 'moveTo'](Math.cos(angle) * r, Math.sin(angle) * r)
  }
  path.closePath()
  return path
}

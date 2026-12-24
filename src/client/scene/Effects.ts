import { BADGE, drawBadge } from '../board/BoardView'
import { settings } from '../settings'
import type { Point } from './camera'
import { animate, clamp, easeInOut, easeOut, mix } from './ticker'

const BLUE = '#1b57e0'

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
   * Marks a highly rated move in the logo's own terms. A brilliant one lifts the piece and slams it down, which sends a
   * ring of halftone dots across the squares around it. Then a round badge opens at the corner of the square, the
   * exclamation marks are drawn on it, and it shrinks to `corner`, where the board keeps it. `slam` runs at the impact
   * and `done` when the board should take over the badge.
   */
  grade(quad: Quad, corner: Point, brilliant: boolean, piece: string, slam: () => void, done: () => void) {
    const { effects } = settings.value
    if (effects === 'off') return done()
    const at = centre(quad), size = across(quad), sprite = new Image(), show = effects === 'full' && brilliant, hit = show ? 300 : 60, length = hit + (brilliant ? 1300 : 900)
    sprite.src = piece
    const out = { x: Math.sign(corner.x - at.x), y: Math.sign(corner.y - at.y) }, large = size * (brilliant ? .62 : .42)
    let struck = false
    this.act(length, t => {
      const ms = t * length, since = ms - hit, { ctx } = this
      if (since >= 0 && !struck) { struck = true; slam() }
      if (show && since >= 0) this.halftone(at, size, clamp(since / 460))
      if (show && since < 160) {
        const lift = since < 0 ? 1 + .8 * easeOut(clamp(ms / 180)) * (1 - clamp((ms - 200) / 100) ** 3) : 1 + .12 * Math.exp(-since / 50) * Math.cos(since / 30)
        const s = size * lift, up = (lift - 1) * size * .45
        ctx.save()
        ctx.shadowColor = '#0007'; ctx.shadowBlur = up; ctx.shadowOffsetY = up * .9
        if (sprite.complete) ctx.drawImage(sprite, at.x - s / 2, at.y - s / 2 - up, s, s)
        ctx.restore()
      }
      if (since < 0) return
      const leave = easeInOut(clamp((ms - (length - 260)) / 260)), open = clamp(since / 170), r = mix(large * (easeOut(open) + Math.sin(open * Math.PI) * .16), size * BADGE, leave)
      const x = clamp(corner.x + out.x * size * .4 * (1 - leave), r, this.width - r), y = clamp(corner.y + out.y * size * .4 * (1 - leave), r, this.height - r)
      drawBadge(ctx, x, y, r, brilliant, brilliant ? [clamp((since - 110) / 240), clamp((since - 230) / 240)] : [clamp((since - 90) / 240)])
    }, done)
  }

  /** Dots like the ones printed on the home page, swelling and shrinking as a wave passes outwards from a square. */
  private halftone(at: Point, size: number, t: number) {
    if (t >= 1) return
    const { ctx } = this, step = size / 4, reach = 10, front = mix(1.5, reach, easeOut(t))
    ctx.fillStyle = BLUE
    ctx.beginPath()
    for (let row = -reach; row <= reach; row++) for (let column = -reach; column <= reach; column++) {
      if (Math.abs(row) <= 2 && Math.abs(column) <= 2) continue
      const x = at.x + (column + (row & 1) / 2) * step, y = at.y + row * step, r = step * .42 * (1 - t) * Math.max(0, 1 - Math.abs(Math.hypot(row, column) - front) / 2.6)
      if (r > .4) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2) }
    }
    ctx.fill()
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

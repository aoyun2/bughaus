import { mix } from './ticker'

/** Maps a flat panel's own pixels to the screen, perspective included: x' = (ax + by + c) / (gx + hy + i). */
export type Projection = readonly [number, number, number, number, number, number, number, number, number]
export interface Point { x: number; y: number }

/** Where a board rests: its centre and width on screen in px, and how it is turned, in radians. */
export interface Slot { x: number; y: number; size: number; yaw: number; pitch: number; /** A turn within the panel's own surface. */ roll?: number }

/** The same place in the scene, in px at depth 0. */
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll?: number }

/** Wide enough for a tilted board's far edge to look farther away. */
const FOV = 44 * Math.PI / 180

/**
 * A perspective camera over the stage. Scene units are pixels at depth 0. Every panel gets one complete projective
 * matrix, so nothing depends on nested 3D contexts, and the same matrix read backwards turns touches into squares.
 */
export class Camera {
  /** Camera offset from pointer movement, as a share of the viewing distance. */
  sway: Point = { x: 0, y: 0 }
  private distance = 1000
  private centre: Point = { x: 0, y: 0 }

  /** `centre` is the point of the screen straight ahead of the eye. Boards below it are seen from above. */
  resize(width: number, height: number, centre: Point = { x: width / 2, y: height / 2 }) {
    this.centre = centre
    this.distance = Math.max(width, height) / 2 / Math.tan(FOV / 2)
  }

  /** How a square lying flat on a `width` by `height` px plane appears by itself, given its place there. */
  onPlane(pose: Pose, width: number, height: number, square: { x: number; y: number; size: number }): Slot {
    const { right, down } = axes(pose), [x, y, z] = along(pose, right, square.x + square.size / 2 - width / 2, down, square.y + square.size / 2 - height / 2)
    const scale = this.distance / (this.distance - z)
    return { x: this.centre.x + x * scale, y: this.centre.y + y * scale, size: square.size * scale, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll }
  }

  /** The scene position at which a panel `width` px wide appears as `slot` describes. */
  pose(slot: Slot, width: number): Pose {
    const depth = this.distance * width / slot.size
    const scale = depth / this.distance
    return { x: (slot.x - this.centre.x) * scale, y: (slot.y - this.centre.y) * scale, z: this.distance - depth, yaw: slot.yaw, pitch: slot.pitch, roll: slot.roll }
  }

  /** Projection of a `width` by `height` px panel centred on `pose`. `origin` moves the panel within its own plane. */
  project(pose: Pose, width: number, height: number, origin: Point = { x: 0, y: 0 }): Projection {
    const { right, down } = axes(pose)
    return this.face(along(pose, right, origin.x - width / 2, down, origin.y - height / 2), right, down)
  }

  /** Projection of the plane through `at` spanned by `right` and `down`. */
  private face(at: number[], right: number[], down: number[]): Projection {
    // The eye moves by the sway and keeps looking at the scene's centre.
    const d = this.distance, ex = this.sway.x * d, ey = this.sway.y * d
    const turnX = Math.atan2(ex, d), turnY = Math.atan2(ey, Math.hypot(ex, d))
    const view = ([x, y, z]: number[], point: boolean) => {
      const px = point ? x - ex : x, py = point ? y - ey : y, pz = point ? d - z : -z
      const x1 = px * Math.cos(turnX) + pz * Math.sin(turnX), z1 = -px * Math.sin(turnX) + pz * Math.cos(turnX)
      return [x1, py * Math.cos(turnY) + z1 * Math.sin(turnY), -py * Math.sin(turnY) + z1 * Math.cos(turnY)]
    }
    const [r, w, t] = [view(right, false), view(down, false), view(at, true)]
    const { x: cx, y: cyy } = this.centre
    const row = (axis: 0 | 1, c: number) => [r, w, t].map(v => d * v[axis] + c * v[2])
    const [a, b, c] = row(0, cx), [e, f, g] = row(1, cyy), k = t[2]
    return [a / k, b / k, c / k, e / k, f / k, g / k, r[2] / k, w[2] / k, 1]
  }
}

/** A pose's directions across its face. */
function axes({ yaw, pitch, roll = 0 }: Pose) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
  const right = [cy, 0, -sy], down = [sy * sp, cp, cy * sp], c = Math.cos(roll), s = Math.sin(roll)
  return { right: right.map((v, i) => v * c + down[i] * s), down: down.map((v, i) => v * c - right[i] * s) }
}

const along = ({ x, y, z }: Pose, a: number[], m: number, b: number[], n: number) => [x, y, z].map((v, i) => v + a[i] * m + b[i] * n)

/** What a plane's projection does to something that lies on it at `at` and is turned by `angle` around `centre`. */
export function turned([a, b, c, d, e, f, g, h, i]: Projection, at: Point, centre: Point, angle: number): Projection {
  const p = Math.cos(angle), q = Math.sin(angle), dx = at.x - centre.x, dy = at.y - centre.y, x = centre.x + p * dx - q * dy, y = centre.y + q * dx + p * dy
  return [a * p + b * q, b * p - a * q, a * x + b * y + c, d * p + e * q, e * p - d * q, d * x + e * y + f, g * p + h * q, h * p - g * q, g * x + h * y + i]
}

export const cssMatrix = ([a, b, c, d, e, f, g, h, i]: Projection) =>
  `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].map(n => +n.toFixed(8)).join(',')})`

export function toScreen([a, b, c, d, e, f, g, h, i]: Projection, { x, y }: Point): Point {
  const w = g * x + h * y + i
  return { x: (a * x + b * y + c) / w, y: (d * x + e * y + f) / w }
}

export function toPanel([a, b, c, d, e, f, g, h, i]: Projection, { x, y }: Point): Point {
  const A = e * i - f * h, B = c * h - b * i, C = b * f - c * e
  const D = f * g - d * i, E = a * i - c * g, F = c * d - a * f
  const G = d * h - e * g, H = b * g - a * h, I = a * e - b * d
  const w = G * x + H * y + I
  return { x: (A * x + B * y + C) / w, y: (D * x + E * y + F) / w }
}

/** Between two places as they appear on screen, so a board in motion grows and shrinks evenly. */
export const mixSlot = (a: Slot, b: Slot, t: number): Slot => ({
  x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), size: mix(a.size, b.size, t), yaw: mix(a.yaw, b.yaw, t), pitch: mix(a.pitch, b.pitch, t), roll: mix(a.roll ?? 0, b.roll ?? 0, t),
})

import { getStroke } from 'perfect-freehand'

/** A line drawn by hand: the points it goes through, as "x,y x,y". It curves through them, or goes straight from one to the next after a "!". */
export type Stroke = string

/** The same drawing is made this many times, a little differently, and shown in turn, so that the lines shake as in drawn animation. */
export const TAKES = 3

/** Repeatable noise from -1 to 1. */
const noise = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1 }

const drawn = new Map<string, string>()
/** The outline of a marker line `size` wide. It gets thinner where the hand is fast, and no two takes are the same. */
export function mark(stroke: Stroke, take: number, size: number): string {
  const key = `${take}/${size}/${stroke}`, known = drawn.get(key)
  if (known !== undefined) return known
  const straight = stroke.startsWith('!'), points: number[][] = []
  const at = stroke.slice(straight ? 1 : 0).split(' ').map(pair => pair.split(',').map(Number)).map(([x, y], i) => [x + noise(i * 7 + take * 31 + x) * size * .13, y + noise(i * 13 + take * 17 + y) * size * .13])
  at.forEach((from, i) => {
    const to = at[i + 1], before = at[i - 1] ?? from, after = at[i + 2] ?? to
    if (!to) return points.push(from)
    // A Catmull-Rom curve, which goes through every point.
    for (let n = 0; n < 6; n++) { const t = n / 6; points.push([0, 1].map(k => (straight ? from[k] + (to[k] - from[k]) * t : .5 * (2 * from[k] + (to[k] - before[k]) * t + (2 * before[k] - 5 * from[k] + 4 * to[k] - after[k]) * t ** 2 + (3 * from[k] - before[k] - 3 * to[k] + after[k]) * t ** 3)))) }
  })
  const edge = getStroke(points, { size, thinning: .3, smoothing: .6, streamline: .2, simulatePressure: true, last: true })
  const path = edge.length ? `M${edge.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}z` : ''
  drawn.set(key, path)
  return path
}

/** Goes back and forth to fill an area, as with a marker. */
export const scribble = (x: number, y: number, width: number, height: number, gap = 1.6): Stroke => {
  const rows = Math.max(2, Math.round(height / gap))
  return Array.from({ length: rows + 1 }, (_, i) => { const t = i / rows, half = width / 2 * Math.sqrt(Math.max(.12, 1 - (2 * t - 1) ** 2)); return `${(x + (i % 2 ? half : -half)).toFixed(1)},${(y - height / 2 + t * height).toFixed(1)}` }).join(' ')
}
/** A loop that does not quite close. */
export const loop = (x: number, y: number, rx: number, ry = rx, from = -1.9): Stroke =>
  Array.from({ length: 12 }, (_, i) => { const a = from + i / 11 * 6.75, r = 1 + i * .008; return `${(x + Math.cos(a) * rx * r).toFixed(1)},${(y + Math.sin(a) * ry * r).toFixed(1)}` }).join(' ')

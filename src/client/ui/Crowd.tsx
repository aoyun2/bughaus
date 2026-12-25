import { useEffect, useRef, useState } from 'preact/hooks'
import { unpackFaces, type Guest } from '../../shared/protocol'
import sheetUrl from '../art/parts.webp'
import { loadImage } from '../board/theme'
import { animate } from '../scene/ticker'
import { paint } from './Critter'

/** A character's width in the crowd, in px, and how far apart they stand as shares of it. */
const LARGE = 58, SMALL = 21, ACROSS = .7, DEEP = .4
/** The crowd gets denser rather than higher than this, in px, for as long as its characters are not too small. */
const HIGH = 230
/** How long a hop takes and how long a name is shown, in ms. */
const HOP = 460, NAMED = 1800
const calm = matchMedia('(prefers-reduced-motion: reduce)')

interface Fan { face: number; name?: string; /** When it last jumped, and whether it is dropping in. */ since: number; fresh: boolean }
interface Rows { size: number; columns: number; rows: number; height: number }

/** The largest characters with which this many people fit. */
function arrange(count: number, width: number): Rows {
  for (let size = LARGE; ; size--) {
    // Every other row has one fewer, so that each looks out between two in front.
    const columns = Math.max(2, Math.floor((width - size) / (size * ACROSS)) + 1), pairs = Math.floor(count / (columns * 2 - 1)), rest = count - pairs * (columns * 2 - 1)
    const rows = pairs * 2 + (rest > columns ? 2 : rest > 0 ? 1 : 0), height = size * (1.2 + (rows - 1) * DEEP)
    if (height <= HIGH || size <= SMALL) return { size, columns, rows, height }
  }
}

/** Where the character with this number stands. The first stand in front. */
function placeOf(i: number, { size, columns, height }: Rows, width: number) {
  const pair = Math.floor(i / (columns * 2 - 1)), rest = i % (columns * 2 - 1), odd = rest >= columns, row = pair * 2 + Number(odd)
  const wide = size * ACROSS * (columns - 1)
  // Nobody stands quite in line.
  const stray = ((Math.imul(i + 1, 0x9e3779b1) >>> 0) / 2 ** 32 - .5) * size * .16
  return { x: (width - wide) / 2 + ((odd ? rest - columns + .5 : rest) * size * ACROSS) + stray, y: height - size * .04 - row * size * DEEP + stray * .5 }
}

/** Keeps everyone who is still here in their place, and puts newcomers in the places of those who have gone. */
function settle(before: Fan[], now: Guest[], more: number[], at: number): Fan[] {
  const coming = [...now, ...more.map((face): Partial<Guest> & { face: number } => ({ face }))], waiting = new Map<number, { name?: string }[]>()
  for (const { face, name } of coming) waiting.set(face, [...waiting.get(face) ?? [], { name }])
  const kept: (Fan | null)[] = before.map(fan => { const same = waiting.get(fan.face), next = same?.shift(); return next ? { ...fan, name: next.name ?? fan.name } : null })
  const fresh: Fan[] = [...waiting].flatMap(([face, all]) => all.map(({ name }) => ({ face, name, since: before.length ? at : -1e9, fresh: true })))
  const filled = kept.map(fan => fan ?? fresh.shift() ?? null)
  return [...filled.filter(fan => fan !== null), ...fresh]
}

/** Everyone on the home page in one picture, however many they are. It is a single canvas, on which each character is drawn once and then copied. */
export function Crowd({ people, more }: { people: Guest[]; more: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), fans = useRef<Fan[]>([]), movers = useRef(new Set<number>()), drawn = useRef({ cell: 0, sprites: new Map<number, HTMLCanvasElement>() }), hop = useRef<(i: number) => void>(() => {}), [width, resize] = useState(0), [named, call] = useState<{ x: number; y: number; name: string } | null>(null)
  useEffect(() => {
    const node = canvas.current!.parentElement!, watch = new ResizeObserver(() => resize(node.clientWidth))
    watch.observe(node)
    return () => watch.disconnect()
  }, [])
  const count = people.length + Math.floor(more.length / 3), rows = arrange(count, width || 360)

  useEffect(() => {
    if (!width) return
    const node = canvas.current!, ctx = node.getContext('2d')!, ratio = Math.min(3, devicePixelRatio), { size, height } = rows, cell = Math.ceil(size * ratio)
    if (drawn.current.cell !== cell) drawn.current = { cell, sprites: new Map() }
    const { sprites } = drawn.current, all = fans.current = settle(fans.current, people, unpackFaces(more), performance.now()), places = all.map((_, i) => placeOf(i, rows, width))
    let sheet: HTMLImageElement | null = null, ended = false
    node.width = width * ratio; node.height = height * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    const sprite = (face: number) => {
      let made = sprites.get(face)
      if (!made) {
        made = Object.assign(document.createElement('canvas'), { width: cell, height: cell })
        const to = made.getContext('2d')!
        to.scale(cell / 47, cell / 47); to.translate(1, 3)
        paint(to, sheet!, face)
        sprites.set(face, made)
      }
      return made
    }
    /** Draws everyone who stands in a part of the picture, from back to front. */
    const show = (now: number, left = 0, top = 0, right = width, bottom = height) => {
      ctx.save(); ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip(); ctx.clearRect(left, top, right - left, bottom - top)
      for (let i = all.length - 1; i >= 0; i--) {
        const { x, y } = places[i], fan = all[i], t = calm.matches ? 1 : (now - fan.since) / HOP
        if (x + size < left || x - size > right || y < top || y - size * 2.8 > bottom) continue
        const up = t >= 1 ? 0 : fan.fresh ? (1 - Math.min(1, t * 1.7)) ** 2 * size * 1.6 : Math.sin(Math.PI * t) * size * .34, wide = t >= 1 ? 1 : 1 + Math.sin(Math.PI * Math.max(0, t * 2 - 1)) * .14
        ctx.drawImage(sprite(fan.face), x - size * wide / 2, y - up - size / wide, size * wide, size / wide)
      }
      ctx.restore()
    }
    let whole = true
    const frame = (now: number) => {
      if (ended || !sheet) return false
      const moving = [...movers.current].filter(i => i < all.length)
      // Only the places around those who move are drawn again, unless many do.
      if (whole || moving.length > 14) show(now)
      else for (const i of moving) { const { x, y } = places[i]; show(now, x - size * .75, y - size * 2.7, x + size * .75, y + size * .1) }
      whole = false
      for (const i of movers.current) if (!all[i] || now - all[i].since >= HOP) { if (all[i]) all[i].fresh = false; movers.current.delete(i) }
      return movers.current.size > 0
    }
    all.forEach((fan, i) => { if (performance.now() - fan.since < HOP) movers.current.add(i) })
    hop.current = i => { all[i].since = performance.now(); all[i].fresh = false; movers.current.add(i); animate(frame) }
    void loadImage(sheetUrl).then(image => { sheet = image; animate(frame) })
    // Now and then somebody hops.
    const fidget = setInterval(() => { if (all.length && !document.hidden && !calm.matches) hop.current(Math.floor(Math.random() * all.length)) }, 700)
    return () => { ended = true; clearInterval(fidget) }
  }, [people, more, width, rows.size])

  useEffect(() => { if (!named) return; const timer = setTimeout(() => call(null), NAMED); return () => clearTimeout(timer) }, [named])
  /** The character in front at a point hops and says its name. */
  const touch = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect(), x = event.clientX - box.x, y = event.clientY - box.y
    const i = fans.current.findIndex((_, i) => { const at = placeOf(i, rows, width); return Math.abs(at.x - x) < rows.size * .34 && y < at.y && y > at.y - rows.size * .9 }), fan = fans.current[i]
    if (!fan) return
    hop.current(i)
    const at = placeOf(i, rows, width)
    call(fan.name ? { name: fan.name, x: Math.min(width - 60, Math.max(60, at.x)), y: at.y - rows.size } : null)
  }
  return <div class="crowd-picture">
    <canvas ref={canvas} role="img" aria-label={`${count} people`} style={{ height: `${rows.height}px` }} onPointerDown={touch} />
    {named && <span class="bubble" key={`${named.name}${named.x}`} style={{ left: `${named.x}px`, top: `${named.y}px` }}>{named.name}</span>}
  </div>
}

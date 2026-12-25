import { useEffect, useRef, useState } from 'preact/hooks'
import { unpackFaces, type Guest } from '../../shared/protocol'
import sheetUrl from '../art/parts.webp'
import { loadImage } from '../board/theme'
import { animate } from '../scene/ticker'
import { paint } from './Critter'

/** The width of a character, in px, from alone to one of very many. */
const LARGE = 104, SMALL = 20
/** How far apart they stand, side by side and one behind the other, as shares of their width. */
const ACROSS = .7, DEEP = .32
/** The room above them for those who hop or drop in, as a share of their width. */
const ABOVE = 1.2
/** How long a hop takes and how long a name is shown, in ms. */
const HOP = 560, NAMED = 1800
const calm = matchMedia('(prefers-reduced-motion: reduce)')

interface Fan { face: number; name?: string; /** When it last jumped, and whether it is dropping in. */ since: number; fresh: boolean; /** Whether it is being squashed by a tap. */ pressed?: boolean; /** Which of the moves it does. */ move: number }
interface Rows { size: number; columns: number; apart: number; height: number; /** How many there is room for. */ room: number }

/** The largest characters with which this many people fit at the bottom of the screen. Past the smallest, only some of them are shown. */
function arrange(count: number, width: number, height: number): Rows {
  for (let size = Math.min(LARGE, height * .96); ; size--) {
    const columns = Math.max(2, Math.floor((width - size * .6) / (size * ACROSS)) + 1), rows = 1 + Math.max(0, Math.floor((height - size * 1.02) / (size * DEEP)))
    // Every other row has one fewer, so that each looks out between two in front.
    const room = rows * columns - Math.floor(rows / 2)
    // A few people spread out a little, and more of them close up.
    if (count <= room || size <= SMALL) return { size, columns: Math.min(columns, count), apart: size * (count < columns ? Math.min(1.15, (width - size) / Math.max(1, count - 1) / size) : ACROSS), height, room }
  }
}

/** Where people stand when they fit in one row: the first below the number of people online, the next ones to the right of them, and the rest to the left. Null when they do not fit. */
function queue(count: number, size: number, width: number, start: number): number[] | null {
  const step = size * .9, edge = size * .55, first = Math.max(edge, Math.min(width - edge, start + size * .5))
  const right = Math.floor((width - edge - first) / step) + 1, left = Math.floor((first - edge) / step)
  return count > right + left ? null : Array.from({ length: count }, (_, i) => first + step * (i < right ? i : right - 1 - i))
}

/** Where the character with this number stands. The first stand in front. */
function placeOf(i: number, { size, columns, apart, height }: Rows, width: number, spots: number[] | null) {
  const two = Math.max(1, columns * 2 - 1), pair = Math.floor(i / two), rest = i % two, odd = rest >= columns, row = pair * 2 + Number(odd)
  // Nobody stands quite in line.
  const stray = ((Math.imul(i + 1, 0x9e3779b1) >>> 0) / 2 ** 32 - .5) * size * .16
  if (spots) return { x: spots[i] + stray * .4, y: height - Math.abs(stray) * .5 }
  return { x: (width - apart * (columns - 1)) / 2 + (odd ? rest - columns + .5 : rest) * apart + stray, y: height - row * size * DEEP - Math.abs(stray) * .5 }
}

/** Keeps everyone who is still here in their place, and puts newcomers in the places of those who have gone. */
function settle(before: Fan[], now: Guest[], more: number[], at: number): Fan[] {
  const coming = [...now, ...more.map((face): Partial<Guest> & { face: number } => ({ face }))], waiting = new Map<number, { name?: string }[]>()
  for (const { face, name } of coming) waiting.set(face, [...waiting.get(face) ?? [], { name }])
  const kept: (Fan | null)[] = before.map(fan => { const same = waiting.get(fan.face), next = same?.shift(); return next ? { ...fan, name: next.name ?? fan.name } : null })
  const fresh: Fan[] = [...waiting].flatMap(([face, all]) => all.map(({ name }) => ({ face, name, since: before.length ? at : -1e9, fresh: true, move: 0 })))
  const filled = kept.map(fan => fan ?? fresh.shift() ?? null)
  return [...filled.filter(fan => fan !== null), ...fresh]
}

/** Everyone on the home page, standing along the bottom edge of the screen, however many they are. It is a single canvas, on which each character is drawn once and then copied. */
export function Crowd({ people, more }: { people: Guest[]; more: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), fans = useRef<Fan[]>([]), movers = useRef(new Set<number>()), drawn = useRef({ cell: 0, sprites: new Map<number, HTMLCanvasElement>() }), hop = useRef<(i: number, pressed?: boolean) => void>(() => {}), [{ width, high, start }, resize] = useState({ width: 0, high: 0, start: 0 }), [named, call] = useState<{ x: number; y: number; name: string } | null>(null)
  useEffect(() => {
    const node = canvas.current!.parentElement!, watch = new ResizeObserver(() => resize({ width: node.clientWidth, high: node.clientHeight, start: document.querySelector('.now')?.getBoundingClientRect().left ?? 0 }))
    watch.observe(node)
    return () => watch.disconnect()
  }, [])
  const count = people.length + Math.floor(more.length / 3), rows = arrange(count, width || 360, high || 80), spots = queue(count, rows.size, width || 360, start)

  useEffect(() => {
    if (!width) return
    const node = canvas.current!, ctx = node.getContext('2d')!, ratio = Math.min(3, devicePixelRatio), { size, height } = rows, above = size * ABOVE, cell = Math.ceil(size * ratio)
    if (drawn.current.cell !== cell) drawn.current = { cell, sprites: new Map() }
    const { sprites } = drawn.current, all = fans.current = settle(fans.current, people, unpackFaces(more), performance.now()).slice(0, rows.room), places = all.map((_, i) => placeOf(i, rows, width, spots))
    let sheet: HTMLImageElement | null = null, ended = false
    node.width = width * ratio; node.height = (height + above) * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, above * ratio)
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
    const show = (now: number, left = 0, top = -above, right = width, bottom = height) => {
      ctx.save(); ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip(); ctx.clearRect(left, top, right - left, bottom - top)
      for (let i = all.length - 1; i >= 0; i--) {
        const { x, y } = places[i], fan = all[i], t = calm.matches ? 1 : (now - fan.since) / HOP
        if (x + size < left || x - size > right || y < top || y - size * 2.8 > bottom) continue
        const still = t >= 1, wave = still ? 0 : Math.sin(Math.PI * t)
        let up = 0, wide = 1, turn = 0
        if (still) { /* It stands. */ }
        else if (fan.pressed) wide = 1 + Math.sin(Math.PI * t * (2 + fan.move % 3)) * (1 - t) * (.42 + fan.move * .05), turn = fan.move % 2 ? Math.sin(Math.PI * 2 * t) * (1 - t) * .14 : 0
        else if (fan.fresh) up = (1 - Math.min(1, t * 1.7)) ** 2 * size * .4
        else if (fan.move === 0) { up = wave * size * .34; wide = 1 + Math.sin(Math.PI * Math.max(0, t * 2 - 1)) * .14 }
        else if (fan.move === 1) turn = Math.sin(Math.PI * 2 * t) * .2
        else if (fan.move === 2) wide = 1 + wave * .22
        else if (fan.move === 3) { up = Math.abs(Math.sin(Math.PI * 2 * t)) * size * .15; turn = Math.sin(Math.PI * 2 * t) * -.1 }
        else { turn = wave * .26; wide = 1 - wave * .06 }
        ctx.save(); ctx.translate(x, y - up); ctx.rotate(turn)
        ctx.drawImage(sprite(fan.face), -size * wide / 2, -size / wide, size * wide, size / wide)
        ctx.restore()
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
    hop.current = (i, pressed = false) => { all[i].pressed = pressed; all[i].since = performance.now(); all[i].move = (all[i].move + 1 + Math.floor(Math.random() * 4)) % 5; all[i].fresh = false; movers.current.add(i); animate(frame) }
    void loadImage(sheetUrl).then(image => { sheet = image; animate(frame) })
    // Now and then somebody moves.
    const fidget = setInterval(() => { if (all.length && !document.hidden && !calm.matches) hop.current(Math.floor(Math.random() * all.length)) }, 900)
    return () => { ended = true; clearInterval(fidget) }
  }, [people, more, width, high, start])

  useEffect(() => { if (!named) return; const timer = setTimeout(() => call(null), NAMED); return () => clearTimeout(timer) }, [named])
  /** The character in front at a point is squashed and says its name. */
  const touch = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect(), x = event.clientX - box.x, y = event.clientY - box.bottom + rows.height
    const i = fans.current.findIndex((_, i) => { const at = placeOf(i, rows, width, spots); return Math.abs(at.x - x) < rows.size * .34 && y < at.y && y > at.y - rows.size }), fan = fans.current[i]
    if (!fan) return
    hop.current(i, true)
    // The name goes over its feet, where it covers neither a face nor the buttons above. It stays on the screen.
    const at = placeOf(i, rows, width, spots), half = (fan.name?.length ?? 0) * 4.6 + 20
    call(fan.name ? { name: fan.name, x: Math.min(width - half, Math.max(half, at.x)), y: at.y } : null)
  }
  return <div class="fans">
    <canvas ref={canvas} style={{ height: `${rows.height + rows.size * ABOVE}px` }} role="img" aria-label={people.flatMap(p => p.name || []).slice(0, 20).join(', ')} onPointerDown={touch} />
    {named && <span class="bubble name-tag" key={`${named.name}${named.x}`} style={{ left: `${named.x}px`, top: `${named.y}px` }}>{named.name}</span>}
  </div>
}

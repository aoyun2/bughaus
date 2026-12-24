import { expect, it } from 'vitest'
import { Camera } from '../src/client/scene/camera'
import { arrange, outline, type Rect } from '../src/client/scene/layout'

const none = { top: 0, right: 0, bottom: 0, left: 0 }
const meets = (a: Rect, b: Rect) => a.x < b.x + b.width - .5 && b.x < a.x + a.width - .5 && a.y < b.y + b.height - .5 && b.y < a.y + a.height - .5
const within = (a: Rect, width: number, height: number, name: string) => {
  expect(a.x, `${name} left`).toBeGreaterThanOrEqual(-.5)
  expect(a.y, `${name} top`).toBeGreaterThanOrEqual(-.5)
  expect(a.x + a.width, `${name} right`).toBeLessThanOrEqual(width + .5)
  expect(a.y + a.height, `${name} bottom`).toBeLessThanOrEqual(height + .5)
}

it.each([
  [320, 568], [375, 550], [360, 640], [390, 664], [360, 740], [390, 844], [430, 932], [820, 1180],
  [568, 320], [750, 342], [932, 430], [1180, 820], [1280, 720], [1440, 900], [1920, 1080], [2560, 1300],
])('keeps everything apart and on a %i by %i screen', (width, height) => {
  const { front, back, top, bottom, eye, bar, chat, partner } = arrange('play', width, height, none), camera = new Camera()
  camera.resize(width, height, eye)
  const half = front.size / 2, all: [string, Rect][] = [
    ['own board', { x: front.x - half, y: front.y - half, width: front.size, height: front.size }], ['above', top!], ['below', bottom!], ['bar', bar!],
    ['partner panel', outline(camera, partner!.pose, partner!.width, partner!.height)], ...(chat ? [['chat', chat] as [string, Rect]] : []),
  ]
  for (const [name, r] of all) within(r, width, height, name)
  for (const [i, [a, ra]] of all.entries()) for (const [b, rb] of all.slice(i + 1)) expect(meets(ra, rb), `${a} meets ${b}`).toBe(false)

  const { board } = partner!, square = { ...board, width: board.size, height: board.size }, inner: [string, Rect][] = [['board', square], ['first player', partner!.top], ['second player', partner!.bottom]]
  for (const [name, r] of inner) within(r, partner!.width, partner!.height, `panel: ${name}`)
  for (const [i, [a, ra]] of inner.entries()) for (const [b, rb] of inner.slice(i + 1)) expect(meets(ra, rb), `panel: ${a} meets ${b}`).toBe(false)
  // The player's own board is plainly the larger one.
  expect(front.size / back.size).toBeGreaterThan(1.15)
  expect(back.size).toBeGreaterThan(100)
})

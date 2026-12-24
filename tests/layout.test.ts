import { expect, it } from 'vitest'
import { Camera } from '../src/client/scene/camera'
import { arrange, around, corners, outline, type Rect, type Table } from '../src/client/scene/layout'

const none = { top: 0, right: 0, bottom: 0, left: 0 }
const meets = (a: Rect, b: Rect) => a.x < b.x + b.width - .5 && b.x < a.x + a.width - .5 && a.y < b.y + b.height - .5 && b.y < a.y + a.height - .5
const within = (a: Rect, width: number, height: number, name: string) => {
  expect(a.x, `${name} left`).toBeGreaterThanOrEqual(-.5)
  expect(a.y, `${name} top`).toBeGreaterThanOrEqual(-.5)
  expect(a.x + a.width, `${name} right`).toBeLessThanOrEqual(width + .5)
  expect(a.y + a.height, `${name} bottom`).toBeLessThanOrEqual(height + .5)
}
const parts = (name: string, { board, top, bottom }: Table): [string, Rect][] => [[`${name} board`, { x: board.x, y: board.y, width: board.size, height: board.size }], [`${name} top`, top], [`${name} bottom`, bottom]]
const apart = (all: [string, Rect][], width: number, height: number) => {
  for (const [name, r] of all) within(r, width, height, name)
  for (const [i, [a, ra]] of all.entries()) for (const [b, rb] of all.slice(i + 1)) expect(meets(ra, rb), `${a} meets ${b}`).toBe(false)
}

it.each([
  [320, 568], [375, 550], [360, 640], [390, 664], [360, 740], [390, 844], [430, 932], [820, 1180],
  [568, 320], [750, 342], [844, 390], [932, 430], [1180, 820], [1280, 720], [1440, 900], [1920, 1080], [2560, 1300],
])('keeps everything apart and on a %i by %i screen', (width, height) => {
  const { front, back, own, eye, bar, talk, plane, partner, leans } = arrange('play', width, height, none), camera = new Camera()
  camera.resize(width, height, eye)
  const rest: [string, Rect][] = [['bar', bar!], ...(talk ? [['talk', talk] as [string, Rect]] : [])], beside: [string, Rect][] = partner!.side ? [['chat', partner!.side]] : []
  apart([...parts('own', own!), ['plane', outline(camera, plane!.pose, plane!.width, plane!.height)], ...(leans ? [] : rest)], width, height)
  apart([...parts('partner', partner!), ...beside, ...(leans ? rest : [])], plane!.width, plane!.height)
  // The player's own board is plainly the larger one, and neither is too small to follow.
  expect(front.size / back.size).toBeGreaterThan(1.12)
  expect(back.size).toBeGreaterThan(140)
})

it.each([[390, 180], [360, 160], [820, 300], [860, 560], [1200, 800], [1600, 980]])('shows both boards whole on a %i by %i home page', (width, height) => {
  const { eye, plane, own, partner } = arrange('menu', width, height, none), camera = new Camera()
  camera.resize(width, height, eye)
  within(around([own!, partner!].flatMap(t => corners(camera.project(plane!.pose, plane!.width, plane!.height), t))), width, height, 'boards')
})

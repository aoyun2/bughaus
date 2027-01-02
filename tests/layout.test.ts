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
const parts = (name: string, { board, top, bottom, hands }: Table): [string, Rect][] => [[`${name} board`, { x: board.x, y: board.y, width: board.size, height: board.size }], [`${name} top`, top], [`${name} bottom`, bottom], ...(hands ? [[`${name} hand above`, hands.top], [`${name} hand below`, hands.bottom]] as [string, Rect][] : [])]
const apart = (all: [string, Rect][], width: number, height: number) => {
  for (const [name, r] of all) within(r, width, height, name)
  for (const [i, [a, ra]] of all.entries()) for (const [b, rb] of all.slice(i + 1)) expect(meets(ra, rb), `${a} meets ${b}`).toBe(false)
}

it.each([
  [320, 568], [375, 550], [360, 640], [390, 664], [360, 740], [390, 844], [430, 932], [820, 1180],
  [568, 320], [750, 342], [844, 390], [932, 430], [1180, 820], [1280, 720], [1440, 900], [1920, 1080], [2560, 1300],
  [540, 720], [600, 960], [700, 700], [768, 1024], [900, 560], [1000, 900], [1024, 600], [1024, 768], [1280, 620],
])('keeps everything apart and on a %i by %i screen', (width, height) => { for (const boards of [2, 3] as const) {
  const { front, backs, own, eye, bar, talk, tell, side, plane, others, ways, leans } = arrange('play', width, height, none, boards), camera = new Camera()
  camera.resize(width, height, eye)
  const on = outline(camera, plane!.pose, plane!.width, plane!.height), shift = ([name, r]: [string, Rect]): [string, Rect] => [name, { ...r, x: r.x + on.x, y: r.y + on.y }]
  const panels: [string, Rect][] = [['bar', bar!], ...(talk ? [['talk', talk] as [string, Rect]] : []), ...(tell ? [['tell', tell] as [string, Rect]] : []), ...(side ? [['chat', side] as [string, Rect]] : [])]
  const arrows = ways.map(({ x, y, size }, i): [string, Rect] => [`arrow ${i}`, { x: x - size / 2, y: y - size / 2, width: size, height: size }])
  // In a game the plane is straight, so that what lies on it can be measured on the screen.
  within(on, width, height, 'plane')
  apart([...parts('own', own!), ...[...others.flatMap((table, i) => parts(`other ${i}`, table)), ...arrows].map(shift), ...(leans ? panels.map(shift) : panels)], width, height)
  if (boards === 3) {
    // Whoever gives pieces is at the left of whoever gets them, and an arrow shows both.
    expect(others[0].board.x).toBeLessThan(others[1].board.x)
    // In a window about as high as it is wide their boards are next to each other, and there is no space for the arrows.
    expect(ways).toHaveLength(width === height ? 0 : 2)
  }
  // The chat has room for messages, the pieces to ask for and a line to type.
  if (side) { expect(side.width).toBeGreaterThanOrEqual(108); expect(side.height).toBeGreaterThanOrEqual(130) }
  // The player's own board is plainly the larger one, and none of the others is too small to follow.
  expect(backs).toHaveLength(boards - 1)
  for (const back of backs) {
    expect(front.size).toBeGreaterThan(back.size * 1.15)
    expect(back.size).toBeGreaterThanOrEqual(boards === 2 ? 140 : width < 340 || height < 340 ? 70 : 95)
  }
}})

it.each([[390, 180], [360, 160], [820, 300], [860, 560], [1200, 800], [1600, 980]])('shows both boards whole on a %i by %i home page', (width, height) => {
  const { eye, plane, own, others: [partner] } = arrange('menu', width, height, none), camera = new Camera()
  camera.resize(width, height, eye)
  within(around([own!, partner].flatMap(t => corners(camera.project(plane!.pose, plane!.width, plane!.height), t))), width, height, 'boards')
})

it.each([
  [320, 568], [375, 550], [390, 664], [390, 844], [820, 1180], [568, 320], [750, 342], [932, 430], [1180, 820], [1280, 720], [1440, 900], [2560, 1300],
  [540, 720], [700, 700], [768, 1024], [900, 560], [1024, 600], [1024, 768], [1280, 620],
])('shows someone who watches every board at one size on a %i by %i screen', (width, height) => { for (const boards of [2, 3] as const) {
  const { front, backs, own, others, watch } = arrange('play', width, height, none, boards, true), { column, moves } = watch!
  apart([...[own!, ...others].flatMap((table, i) => parts(`board ${i}`, table)), ...moves.map((r, i): [string, Rect] => [`moves ${i}`, r]), ['chat', column]], width, height)
  for (const back of backs) expect(back.size).toBeCloseTo(front.size)
  expect(front.size).toBeGreaterThanOrEqual(width < 340 || height < 340 ? 105 : 140)
  expect(column.width).toBeGreaterThanOrEqual(110)
  expect(column.height).toBeGreaterThanOrEqual(175)
}})

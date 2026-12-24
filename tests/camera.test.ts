import { expect, it } from 'vitest'
import { Camera, toPanel, toScreen } from '../src/client/scene/camera'

const camera = new Camera()
camera.resize(1200, 800)

it('shows a panel facing the camera at its slot, undistorted', () => {
  const p = camera.project(camera.pose({ x: 400, y: 380, size: 500, yaw: 0, pitch: 0 }, 500), 500, 500)
  const a = toScreen(p, { x: 0, y: 0 }), b = toScreen(p, { x: 500, y: 500 })
  expect([a.x, a.y, b.x, b.y].map(Math.round)).toEqual([150, 130, 650, 630])
})

it('scales a distant panel to the size asked for', () => {
  const p = camera.project(camera.pose({ x: 900, y: 300, size: 200, yaw: 0, pitch: 0 }, 500), 500, 500)
  expect(Math.round(toScreen(p, { x: 500, y: 0 }).x - toScreen(p, { x: 0, y: 0 }).x)).toBe(200)
})

it('turns away from the viewer with yaw', () => {
  const p = camera.project(camera.pose({ x: 600, y: 400, size: 400, yaw: -.3, pitch: 0 }, 400), 400, 400)
  const side = (x: number) => toScreen(p, { x, y: 400 }).y - toScreen(p, { x, y: 0 }).y
  expect(side(400)).toBeGreaterThan(side(0))
})

it('reads touches back exactly, with sway and tilt', () => {
  camera.sway = { x: .02, y: -.015 }
  const p = camera.project(camera.pose({ x: 850, y: 300, size: 260, yaw: -.35, pitch: .2 }, 480), 480, 480)
  for (const [x, y] of [[0, 0], [480, 0], [123, 321], [470, 460]]) {
    const back = toPanel(p, toScreen(p, { x, y }))
    expect(back.x).toBeCloseTo(x, 5)
    expect(back.y).toBeCloseTo(y, 5)
  }
})

it('keeps the centre of the scene still while the camera sways', () => {
  camera.sway = { x: .025, y: .016 }
  const p = camera.project(camera.pose({ x: 600, y: 400, size: 400, yaw: 0, pitch: 0 }, 400), 400, 400)
  const c = toScreen(p, { x: 200, y: 200 })
  expect(c.x).toBeCloseTo(600, 3)
  expect(c.y).toBeCloseTo(400, 3)
})

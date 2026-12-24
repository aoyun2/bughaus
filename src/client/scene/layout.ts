import { Camera, toScreen, type Point, type Pose, type Slot } from './camera'

export interface Rect { x: number; y: number; width: number; height: number }

/** A board with its two players beside it: a block each, which together are as tall as the board. */
export interface Table {
  board: { x: number; y: number; size: number }
  top: Rect
  bottom: Rect
  /** Text size for names, in px. Everything about a player is sized from it. */
  text: number
  /** Whether the blocks show names and clocks as well as pieces. */
  named: boolean
}

export interface Layout {
  /** The player's own board, which faces the screen. */
  front: Slot
  back: Slot
  /** The point of the screen straight ahead of the eye. */
  eye: Point
  /** The player's table, in screen px. */
  own: Table | null
  /** A flat surface tilted by `pose`. The partner's table lies on it, and beside the board on a wide screen the talk panel and bar do too. */
  plane: { pose: Pose; width: number; height: number } | null
  /** The partner's table, in the plane's px. */
  partner: Table | null
  /** Whether the talk panel and the bar lie on the plane, in its px, rather than on the screen. */
  leans: boolean
  /** Where the talk panel stays open, when there is room for it. */
  talk: Rect | null
  /** Where the latest lines of chat are shown when only a little room is left over. */
  feed: Rect | null
  bar: Rect | null
}

export interface Insets { top: number; right: number; bottom: number; left: number }

/** `menu` shows both boards on the home page; `away` keeps them out of sight below the page; `play` is the game. */
export type Scene = 'menu' | 'away' | 'play'

const TILT = .17, GAP = 8

export function arrange(scene: Scene, width: number, height: number, insets: Insets): Layout {
  if (scene === 'menu') return menu(width, height)
  const play = width > height * 1.2 && width >= 560 ? wide(width, height, insets) : tall(width, height, insets)
  if (scene === 'play') return play
  const below = (slot: Slot): Slot => ({ ...slot, y: height + slot.size })
  return { ...play, front: below(play.front), back: below(play.back) }
}

/** Both tables side by side, as on a wide screen, at the bottom of the box the page gives them, with room above for effects. Their blocks only hold pieces. */
function menu(width: number, height: number): Layout {
  const small = .86, narrow = .16, between = .05, size = Math.min((width - GAP * 2) / ((1 + narrow) * (1 + small) + between), height * .86)
  const own = size * (1 + narrow) + GAP, partner = own * small, x = (width - own - size * between - partner) / 2, top = height - size
  return build(width, height, table(x, top, size, size * narrow, .5, false), { x: x + own + size * between, y: top + size * (1 - small) / 2, width: partner, height: size * small }, { yaw: -TILT * 1.5, pitch: 0 }, (w, h) => {
    const across = Math.min(h, (w - GAP) / (1 + narrow))
    return { partner: table((w - across * (1 + narrow) - GAP) / 2, (h - across) / 2, across, across * narrow, .5, false), talk: null, bar: null }
  })
}

/** Places a board of `size` px and its players. `share` is the upper player's part of the column. */
function table(x: number, y: number, size: number, column: number, share: number, named = true): Table {
  const side = { x: x + size + GAP, width: column }, upper = (size - GAP) * share
  return { board: { x, y, size }, top: { ...side, y, height: upper }, bottom: { ...side, y: y + upper + GAP, height: size - GAP - upper }, text: Math.min(column / 5, size / 15, 21), named }
}

/** A plane turned by `yaw` and `pitch`, sized so that it fills `room` on the screen. */
function lean(camera: Camera, eye: Point, room: Rect, yaw: number, pitch: number) {
  let { width, height } = room
  const at = middle(room), pose: Pose = { x: at.x - eye.x, y: at.y - eye.y, z: 0, yaw, pitch }
  for (let i = 0; i < 10; i++) {
    const box = outline(camera, pose, width, height)
    width *= room.width / box.width; height *= room.height / box.height
    pose.x += at.x - box.x - box.width / 2; pose.y += at.y - box.y - box.height / 2
  }
  return { pose, width, height }
}

/** The part of the screen a plane covers. */
export function outline(camera: Camera, pose: Pose, width: number, height: number): Rect {
  const face = camera.project(pose, width, height), points = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => toScreen(face, { x, y }))
  const xs = points.map(p => p.x), ys = points.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

const middle = ({ x, y, width, height }: Rect): Point => ({ x: x + width / 2, y: y + height / 2 })

type OnPlane = Pick<Layout, 'talk' | 'bar'> & { partner: Table }

function build(width: number, height: number, own: Table, room: Rect, turn: { yaw: number; pitch: number }, inside: (width: number, height: number) => OnPlane, flat?: Pick<Layout, 'feed' | 'bar'>): Layout {
  const eye = middle(room), camera = new Camera(), { board } = own
  camera.resize(width, height, eye)
  const plane = lean(camera, eye, room, turn.yaw, turn.pitch), { partner, talk, bar } = inside(plane.width, plane.height)
  return {
    eye, own, plane, partner, leans: !flat, talk, feed: flat?.feed ?? null, bar: flat?.bar ?? bar,
    front: { x: board.x + board.size / 2, y: board.y + board.size / 2, size: board.size, yaw: 0, pitch: 0 },
    back: camera.onPlane(plane.pose, plane.width, plane.height, partner.board),
  }
}

/** Upright: the partner's table above, facing down a little like a screen overhead, and the player's own below it. */
function tall(width: number, height: number, insets: Insets): Layout {
  const edge = 8, gap = 10, span = Math.min(width, 720) - edge * 2, x = (width - span) / 2, barHeight = 50, top = insets.top + edge
  const barTop = height - Math.max(insets.bottom, edge) - barHeight, room = barTop - gap - top - gap
  const column = Math.max(62, span * .18), outer = Math.floor(Math.min(span - column - GAP, room * .575))
  // The partner's table is limited by width on long screens. What is left then shows the latest chat.
  const beside = Math.max(80, span * .26), left = room - outer, high = Math.min(left, span - beside - GAP, outer * .84), spare = left - high, feed = spare >= 60 ? spare - gap : 0
  const lead = feed ? 0 : spare / 2, own = table((width - outer - GAP - column) / 2, barTop - gap - (feed ? feed + gap : 0) - outer, outer, column, .42)
  return build(width, height, own, { x, y: top + lead, width: span, height: high }, { yaw: 0, pitch: -TILT }, (w, h) => {
    const size = Math.min(h, w - beside - GAP)
    return { partner: table((w - size - GAP - beside) / 2, (h - size) / 2, size, beside, .5), talk: null, bar: null }
  }, { feed: feed ? { x, y: barTop - gap - feed, width: span, height: feed } : null, bar: { x, y: barTop, width: span, height: barHeight } })
}

/** Landscape and desktop: the player's table at the left, and at the right a tilted plane with the partner's table, talk and the bar. */
function wide(width: number, height: number, insets: Insets): Layout {
  const compact = height < 560, edge = compact ? 8 : 22, gap = compact ? 8 : 14
  const left = insets.left + edge, right = width - insets.right - edge, y = insets.top + edge, room = height - insets.bottom - edge - y
  const column = compact ? 66 : 112, side = Math.max(compact ? 250 : 340, Math.min(480, (right - left) * .35)), between = compact ? 14 : 34
  const outer = Math.floor(Math.min(room, right - left - side - column - GAP - between)), across = outer + GAP + column + between + side
  const x = Math.max(left, (width + insets.left - insets.right - across) / 2), own = table(x, y + (room - outer) / 2, outer, column, .42)
  return build(width, height, own, { x: x + across - side, y, width: side, height: room }, { yaw: -TILT, pitch: 0 }, (w, h) => {
    const barHeight = compact ? 46 : 52, beside = compact ? 58 : 88, size = Math.min(h - barHeight - gap, w - beside - GAP, compact ? Infinity : h * .5)
    const talkTop = size + gap, talkHeight = h - barHeight - gap - talkTop, bar = { x: 0, y: h - barHeight, width: w, height: barHeight }
    return { partner: table((w - size - GAP - beside) / 2, 0, size, beside, .5), talk: !compact && talkHeight >= 190 ? { x: 0, y: talkTop, width: w, height: talkHeight } : null, bar }
  })
}

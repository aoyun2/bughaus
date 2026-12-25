import type { BoardCount } from '../../shared/seats'
import { Camera, toScreen, turned, type Point, type Pose, type Projection, type Slot } from './camera'

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * A board with its two players, each in a row that continues the board's grid past its last rank. The first five columns
 * hold the five kinds of piece, one to a column, and the name and clock have the rest.
 */
export interface Table {
  board: { x: number; y: number; size: number }
  top: Rect
  bottom: Rect
  /** The space between the rows beside the board, when the rows are longer than the board is wide. */
  side: Rect | null
  /** How far it is turned on the plane around the middle of its board, in radians. */
  turn?: number
}

export interface Layout {
  /** The player's own board, which faces the screen. */
  front: Slot
  /** The other boards, from left to right. */
  backs: Slot[]
  /** The point of the screen straight ahead of the eye. */
  eye: Point
  /** The player's table, in screen px, or in the plane's px when the tables are `joined`. */
  own: Table | null
  /** A flat surface tilted by `pose`. The other tables lie on it, and beside the board on a wide screen the talk panel and bar do too. */
  plane: { pose: Pose; width: number; height: number } | null
  /** The teammates' tables, in the plane's px. */
  others: Table[]
  /** Whether every table lies on the plane. */
  joined: boolean
  /** Whether the talk panel and the bar lie on the plane, in its px, rather than on the screen. */
  leans: boolean
  /** A smaller place for talk, on the plane by the other tables, where a panel does not fit. */
  side: Rect | null
  /** Where the talk panel stays open, when there is room for it. */
  talk: Rect | null
  bar: Rect | null
}

export interface Insets { top: number; right: number; bottom: number; left: number }

/** `menu` shows both boards on the home page, and `play` is a room, before and during a game. */
export type Scene = 'menu' | 'play'

const TILT = .17
/** A row's height, as a share of the board's side. */
const ROW = .13
/** The least height of a row, which holds a nameplate and pieces. */
const LEAST = 36
/** The largest board that fits with its two rows in this height, and the height of a row. */
const fit = (width: number, height: number): [size: number, row: number] => {
  const size = Math.floor(Math.min(width, height / (1 + 2 * ROW), height - 2 * LEAST))
  return [size, Math.max(LEAST, size * ROW)]
}

export function arrange(scene: Scene, width: number, height: number, insets: Insets, boards: BoardCount = 2): Layout {
  if (scene === 'menu') return menu(width, height)
  return width > height * 1.2 && width >= 560 ? (height < 560 ? low : wide)(width, height, insets, boards) : tall(width, height, insets, boards)
}

/**
 * Both boards on one table, seen from the corner where the front one's player sits, so that the captured pieces beside the
 * boards are in view. The partner's board stands farther back, and each is turned its own way, as boards on a table are.
 */
function menu(width: number, height: number): Layout {
  const flat = width > height * 1.5, eye = { x: width / 2, y: height / 2 }, camera = new Camera(), back = .34, gap = 1.03
  camera.resize(width, height, eye)
  const pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: flat ? .66 : .6, roll: 0 }, plane = (size: number) => ({ pose, width: size * (1 + gap), height: size * (1 + 2 * ROW + back) })
  const tables = (size: number): [Table, Table] => [{ ...table(0, size * back, size, size, size * ROW), turn: -.1 }, { ...table(size * gap, 0, size, size, size * ROW), turn: .13 }]
  let size = Math.min(width, height)
  for (let i = 0; i < 12; i++) {
    const { width: w, height: h } = plane(size), base = camera.project(pose, w, h), box = around(tables(size).flatMap(t => corners(base, t)))
    size *= Math.min(width * .95 / box.width, height * .88 / box.height)
    // There is room above and below for the characters, who stand at the ends of the boards.
    pose.x += width / 2 - box.x - box.width / 2; pose.y += height * .55 - box.y - box.height / 2
  }
  const [own, partner] = tables(size), { width: w, height: h } = plane(size), on = ({ board, turn }: Table) => ({ ...camera.onPlane(pose, w, h, board), roll: turn })
  return { eye, own, plane: plane(size), others: [partner], joined: true, leans: true, side: null, talk: null, bar: null, front: on(own), backs: [on(partner)] }
}

export const centreOf = ({ board: { x, y, size } }: Table): Point => ({ x: x + size / 2, y: y + size / 2 })

/** Where the corners of a table, with its rows, are on the screen. */
export function corners(plane: Projection, t: Table): Point[] {
  const { x, y, width } = t.top, height = t.bottom.y + t.bottom.height - y, face = turned(plane, { x, y }, centreOf(t), t.turn ?? 0)
  return [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => toScreen(face, { x, y }))
}

/** The rectangle around some points. */
export function around(points: Point[]): Rect {
  const xs = points.map(p => p.x), ys = points.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/** Places a board of `size` px between two rows, `width` px long and `row` px high. */
function table(x: number, y: number, size: number, width: number, row: number): Table {
  const side = width - size
  return {
    board: { x, y: y + row, size }, top: { x, y, width, height: row }, bottom: { x, y: y + row + size, width, height: row },
    side: side > 1 ? { x: x + size, y: y + row, width: side, height: size } : null,
  }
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
  const face = camera.project(pose, width, height)
  return around([[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => toScreen(face, { x, y })))
}

const middle = ({ x, y, width, height }: Rect): Point => ({ x: x + width / 2, y: y + height / 2 })

type OnPlane = Pick<Layout, 'others' | 'side' | 'talk' | 'bar'>

function build(width: number, height: number, own: Table, room: Rect, turn: { yaw: number; pitch: number }, inside: (width: number, height: number) => OnPlane, flatBar?: Rect): Layout {
  const eye = middle(room), camera = new Camera(), { board } = own
  camera.resize(width, height, eye)
  const plane = lean(camera, eye, room, turn.yaw, turn.pitch), { others, side, talk, bar } = inside(plane.width, plane.height)
  return {
    eye, own, plane, others, joined: false, leans: !flatBar, side, talk, bar: flatBar ?? bar,
    front: { x: board.x + board.size / 2, y: board.y + board.size / 2, size: board.size, yaw: 0, pitch: 0 },
    backs: others.map(({ board }) => camera.onPlane(plane.pose, plane.width, plane.height, board)),
  }
}

/** Two tables next to each other in the middle of a space, as large as they fit. Every table in it is the same size. */
function pair(width: number, height: number, gap: number, y = 0): [tables: Table[], high: number] {
  const [size, row] = fit((width - gap) / 2, height), x = (width - size * 2 - gap) / 2
  return [[0, 1].map(i => table(x + i * (size + gap), y, size, size, row)), size + row * 2]
}

/** Where something goes that is as wide as two tables. */
const under = ([one, two]: Table[]) => ({ x: one.top.x, width: two.top.x + two.top.width - one.top.x })

/** The least height for the buttons that ask a teammate for a piece. */
const ASKS = 54

/**
 * Upright: the partner's table above, facing down a little like a screen overhead, and the player's own below it. Both are
 * the same width. The space beside the player's board holds the buttons, and the space beside the partner's holds the chat.
 * With two teammates, their tables share that width, and the chat goes below them where there is room.
 */
function tall(width: number, height: number, insets: Insets, boards: BoardCount): Layout {
  const edge = Math.round(Math.min(24, width * .037, height * .022)), gap = Math.max(14, height * .024), rail = Math.min(76, Math.max(50, width * .145))
  const top = insets.top + edge, room = height - Math.max(insets.bottom, edge) - top, size = Math.floor(Math.min(width - edge * 2 - rail, (room - gap) * .58 / (1 + 2 * ROW)))
  // A phone with height to spare gets higher rows, which are easier to pick a piece from.
  const row = Math.min(56, Math.max(size * ROW, 40, (room - size * 1.95) / 5)), across = size + rail, x = (width - across) / 2
  // What the chat gets beside the partner's board.
  const beside = Math.min(146, Math.max(126, across * .385))
  const most = boards === 2 ? (across - beside) * (1 + 2 * ROW) + 10 : (across - 10) / 2 + Math.max(LEAST, (across - 10) / 2 * ROW) * 2 + 150, high = Math.min(room - gap - size - row * 2, most), spare = room - gap - size - row * 2 - high
  const own = table(x, top + spare * .7 + high + gap, size, across, row)
  return build(width, height, own, { x, y: top + spare * .3, width: across, height: high }, { yaw: 0, pitch: -TILT }, (w, h) => {
    if (boards === 3) {
      const [others, high] = pair(w, h, 10), left = h - high - 10, roomy = left >= ASKS
      return { others: roomy ? others : pair(w, h, 10, (h - high) / 2)[0], side: roomy ? { ...under(others), y: high + 10, height: left } : null, talk: null, bar: null }
    }
    const size = Math.min(w - beside, h - Math.min(LEAST * 2, h * .29), h / (1 + 2 * ROW)), row = Math.min(44, (h - size) / 2)
    const partner = table(0, (h - size) / 2 - row, size, w, row)
    return { others: [partner], side: partner.side, talk: null, bar: null }
  }, own.side!)
}

/** The largest a partner's board may be beside the player's own. */
const MATE = .86

/** A phone on its side: the same two panels as upright, next to each other. The buttons are beside the player's board, and the chat is beside the partner's or below two of them. */
function low(width: number, height: number, insets: Insets, boards: BoardCount): Layout {
  const edge = 10, gap = 18, rail = 62, left = insets.left + edge, space = width - insets.right - edge - left, y = insets.top + edge, room = height - insets.bottom - edge - y
  const size = Math.min(fit(Infinity, room)[0], space - rail - gap - 270), row = Math.min(46, (room - size) / 2), back = Math.min(space - size - rail - gap, boards === 2 ? size * MATE + 146 : size * 2)
  const x = left + (space - size - rail - gap - back) / 2, own = table(x, y + (room - size) / 2 - row, size, size + rail, row)
  return build(width, height, own, { x: x + size + rail + gap, y, width: back, height: room }, { yaw: -TILT, pitch: 0 }, (w, h) => {
    if (boards === 3) {
      const [others, high] = pair(w, h - ASKS - 10, 10)
      return { others, side: { ...under(others), y: high + 10, height: h - high - 10 }, talk: null, bar: null }
    }
    const [size, row] = fit(Math.min(own.board.size * MATE, w - Math.min(146, Math.max(110, w * .36))), h), partner = table(0, (h - size) / 2 - row, size, w, row)
    return { others: [partner], side: partner.side, talk: null, bar: null }
  }, own.side!)
}

/** Desktop: the player's table at the left, and at the right a tilted plane with the other tables, talk and the bar. */
function wide(width: number, height: number, insets: Insets, boards: BoardCount): Layout {
  const edge = 30, gap = 18
  const left = insets.left + edge, right = width - insets.right - edge, y = insets.top + edge, room = height - insets.bottom - edge - y
  const barHeight = 54, talk = Math.max(216, Math.min(400, room * .39)) + gap, between = 40
  // The right side is as wide as the partner's board can be.
  const partner = fit(Infinity, room - barHeight - gap - talk)[0]
  const side = boards === 2 ? Math.max(272, Math.min(480, (right - left) * .36, Math.max(partner, 390)))
    : Math.min(partner * 2 + gap, Math.max((right - left) * .45, right - left - between - fit(Infinity, room)[0]))
  const [size, row] = fit(right - left - side - between, room), across = size + between + side
  const x = Math.max(left, (width + insets.left - insets.right - across) / 2), own = table(x, y + (room - size) / 2 - row, size, size, row)
  return build(width, height, own, { x: x + across - side, y, width: side, height: room }, { yaw: -TILT, pitch: 0 }, (w, h) => {
    const [size, row] = fit(w, h - barHeight - gap - talk), [others, high] = boards === 3 ? pair(w, h - barHeight - gap - talk, gap) : [[table((w - size) / 2, 0, size, size, row)], size + row * 2], talkTop = high + gap
    return {
      others, side: null, bar: { x: 0, y: h - barHeight, width: w, height: barHeight },
      talk: { x: 0, y: talkTop, width: w, height: h - barHeight - gap - talkTop },
    }
  })
}

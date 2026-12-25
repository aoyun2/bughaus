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
  /** Text size for names, in px. */
  text: number
  /** Whether the name stands above the clock instead of beside it. */
  stacked: boolean
  /** How far it is turned on the plane around the middle of its board, in radians. */
  turn?: number
}

export interface Layout {
  /** The player's own board, which faces the screen. */
  front: Slot
  back: Slot
  /** The point of the screen straight ahead of the eye. */
  eye: Point
  /** The player's table, in screen px, or in the plane's px when the tables are `joined`. */
  own: Table | null
  /** A flat surface tilted by `pose`. The partner's table lies on it, and beside the board on a wide screen the talk panel and bar do too. */
  plane: { pose: Pose; width: number; height: number } | null
  /** The partner's table, in the plane's px. */
  partner: Table | null
  /** Whether both tables lie on the plane. */
  joined: boolean
  /** Whether the talk panel and the bar lie on the plane, in its px, rather than on the screen. */
  leans: boolean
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
/** The least height that holds a name above a clock. */
const LEAST = 37
/** The largest board that fits with its two rows in this height, and the height of a row. */
const fit = (width: number, height: number): [size: number, row: number] => {
  const size = Math.floor(Math.min(width, height / (1 + 2 * ROW), height - 2 * LEAST))
  return [size, Math.max(LEAST, size * ROW)]
}

export function arrange(scene: Scene, width: number, height: number, insets: Insets): Layout {
  if (scene === 'menu') return menu(width, height)
  return width > height * 1.2 && width >= 560 ? wide(width, height, insets) : tall(width, height, insets)
}

/**
 * Both boards on one table, seen from the corner where the front one's player sits, so that the captured pieces beside the
 * boards are in view. The partner's board stands farther back, and each is turned its own way, as boards on a table are.
 */
function menu(width: number, height: number): Layout {
  const flat = width > height * 1.5, eye = { x: width / 2, y: height / 2 }, camera = new Camera(), back = .06, gap = 1.09
  camera.resize(width, height, eye)
  const pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: flat ? .46 : .42, roll: 0 }, plane = (size: number) => ({ pose, width: size * (1 + gap), height: size * (1 + 2 * ROW + back) })
  const tables = (size: number): [Table, Table] => [{ ...table(0, size * back, size, size, size * ROW, true), turn: -.07 }, { ...table(size * gap, 0, size, size, size * ROW, true), turn: .045 }]
  let size = Math.min(width, height)
  for (let i = 0; i < 12; i++) {
    const { width: w, height: h } = plane(size), base = camera.project(pose, w, h), box = around(tables(size).flatMap(t => corners(base, t)))
    size *= Math.min(width * .95 / box.width, height * .83 / box.height)
    // There is room above and below for the characters, who stand at the ends of the boards.
    pose.x += width / 2 - box.x - box.width / 2; pose.y += height * .55 - box.y - box.height / 2
  }
  const [own, partner] = tables(size), { width: w, height: h } = plane(size), on = ({ board, turn }: Table) => ({ ...camera.onPlane(pose, w, h, board), roll: turn })
  return { eye, own, plane: plane(size), partner, joined: true, leans: true, talk: null, bar: null, front: on(own), back: on(partner) }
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
function table(x: number, y: number, size: number, width: number, row: number, stacked: boolean): Table {
  const plate = width - size * 5 / 8, side = width - size
  return {
    board: { x, y: y + row, size }, top: { x, y, width, height: row }, bottom: { x, y: y + row + size, width, height: row },
    side: side > 1 ? { x: x + size, y: y + row, width: side, height: size } : null,
    text: Math.max(11.5, stacked ? Math.min(row * .32, plate / 6.6, 19) : Math.min(row * .4, plate / 9, 19)), stacked,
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

type OnPlane = Pick<Layout, 'talk' | 'bar'> & { partner: Table }

function build(width: number, height: number, own: Table, room: Rect, turn: { yaw: number; pitch: number }, inside: (width: number, height: number) => OnPlane, flatBar?: Rect): Layout {
  const eye = middle(room), camera = new Camera(), { board } = own
  camera.resize(width, height, eye)
  const plane = lean(camera, eye, room, turn.yaw, turn.pitch), { partner, talk, bar } = inside(plane.width, plane.height)
  return {
    eye, own, plane, partner, joined: false, leans: !flatBar, talk, bar: flatBar ?? bar,
    front: { x: board.x + board.size / 2, y: board.y + board.size / 2, size: board.size, yaw: 0, pitch: 0 },
    back: camera.onPlane(plane.pose, plane.width, plane.height, partner.board),
  }
}

/**
 * Upright: the partner's table above, facing down a little like a screen overhead, and the player's own below it. Both are
 * the same width. The space beside the player's board holds the buttons, and the space beside the partner's holds the chat.
 */
function tall(width: number, height: number, insets: Insets): Layout {
  const edge = Math.round(Math.min(24, width * .037, height * .022)), gap = Math.max(14, height * .024), rail = Math.min(76, Math.max(50, width * .145))
  const top = insets.top + edge, room = height - Math.max(insets.bottom, edge) - top, size = Math.floor(Math.min(width - edge * 2 - rail, (room - gap) * .58 / (1 + 2 * ROW)))
  // A phone with height to spare gets higher rows, which are easier to pick a piece from.
  const row = Math.min(56, Math.max(size * ROW, 40, (room - size * 1.95) / 5)), across = size + rail, x = (width - across) / 2
  const most = (across - 126) * (1 + 2 * ROW) + 10, high = Math.min(room - gap - size - row * 2, most), spare = room - gap - size - row * 2 - high
  const own = table(x, top + spare * .7 + high + gap, size, across, row, true)
  return build(width, height, own, { x, y: top + spare * .3, width: across, height: high }, { yaw: 0, pitch: -TILT }, (w, h) => {
    const size = Math.min(w - 126, h - 56, h / (1 + 2 * ROW)), row = Math.min(44, (h - size) / 2)
    return { partner: table(0, (h - size) / 2 - row, size, w, row, false), talk: null, bar: null }
  }, own.side!)
}

/** Landscape and desktop: the player's table at the left, and at the right a tilted plane with the partner's table, talk and the bar. */
function wide(width: number, height: number, insets: Insets): Layout {
  const compact = height < 560, edge = compact ? 10 : 30, gap = compact ? 10 : 18
  const left = insets.left + edge, right = width - insets.right - edge, y = insets.top + edge, room = height - insets.bottom - edge - y
  const barHeight = compact ? 46 : 54, talk = compact ? 0 : 216 + gap, between = compact ? 18 : 40
  // The right side is as wide as the partner's board can be.
  const side = Math.max(compact ? 226 : 272, Math.min(480, (right - left) * .36, fit(Infinity, room - barHeight - gap - talk)[0]))
  const [size, row] = fit(right - left - side - between, room), across = size + between + side
  const x = Math.max(left, (width + insets.left - insets.right - across) / 2), own = table(x, y + (room - size) / 2 - row, size, size, row, true)
  return build(width, height, own, { x: x + across - side, y, width: side, height: room }, { yaw: -TILT, pitch: 0 }, (w, h) => {
    const [size, row] = fit(w, h - barHeight - gap - talk), talkTop = size + row * 2 + gap
    return {
      partner: table((w - size) / 2, 0, size, size, row, true), bar: { x: 0, y: h - barHeight, width: w, height: barHeight },
      talk: compact ? null : { x: 0, y: talkTop, width: w, height: h - barHeight - gap - talkTop },
    }
  })
}

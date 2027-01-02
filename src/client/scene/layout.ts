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
  /** Where the pieces they hold are, when that is not next to their names. */
  hands?: { top: Rect; bottom: Rect }
  /** How far it is turned on the plane around the middle of its board, in radians. */
  turn?: number
}

/** A place for an arrow between two tables: its middle, its size, and the direction towards the player's own table, in degrees clockwise from the right. */
export interface Way { x: number; y: number; size: number; turn: number }

export interface Layout {
  /** The player's own board, which faces the screen. */
  front: Slot
  /** The other boards, from left to right. */
  backs: Slot[]
  /** The point of the screen straight ahead of the eye. */
  eye: Point
  /** The player's table, in screen px, or in the plane's px when the tables are `joined`. */
  own: Table | null
  /** A flat surface placed by `pose`. The other tables lie on it, and beside the board on a wide screen the talk panel and bar do too. It is tilted on the home page, and straight in a game. */
  plane: { pose: Pose; width: number; height: number } | null
  /** The teammates' tables, in the plane's px, from left to right. */
  others: Table[]
  /** With two teammates, where an arrow shows which way pieces go between each of their tables and the player's own, in the plane's px. */
  ways: Way[]
  /** Whether every table lies on the plane. */
  joined: boolean
  /** Whether the talk panel and the bar lie on the plane, in its px, rather than on the screen. */
  leans: boolean
  /** A smaller place for talk, on the plane by the other tables, where a panel does not fit. */
  side: Rect | null
  /** Where the talk panel stays open, when there is room for it. */
  talk: Rect | null
  /** What can be asked of a partner, beside the talk panel or under the partner's table. */
  tell: Rect | null
  bar: Rect | null
  /** For someone who watches: the chat with the buttons under it, and a line of moves under each board, the front one first. What covers a board otherwise is in the middle of them all. */
  watch: { column: Rect; moves: Rect[]; middle: { x: number; y: number; size: number } } | null
  /** The line at the top right that says how many are watching, where a board is in that corner. Otherwise the chat is, and the line is over it. */
  count: Rect | null
  /** The line of moves under the player's own board, where there is room for it. */
  moves: Rect | null
  /** How much is free over the chat, for that line and the crowd. */
  free: number
}

export interface Insets { top: number; right: number; bottom: number; left: number }

/** `menu` shows both boards on the home page, and `play` is a room, before and during a game. */
export type Scene = 'menu' | 'play'

/** A row's height, as a share of the board's side. */
const ROW = .13
/** The least height of a row, which holds a nameplate and pieces. */
const LEAST = 36
/** The largest board that fits with its two rows in this height, and the height of a row. */
const fit = (width: number, height: number): [size: number, row: number] => {
  const size = Math.floor(Math.min(width, height / (1 + 2 * ROW), height - 2 * LEAST))
  return [size, Math.max(LEAST, size * ROW)]
}

export function arrange(scene: Scene, width: number, height: number, insets: Insets, boards: BoardCount = 2, watching = false): Layout {
  if (scene === 'menu') return menu(width, height)
  const across = width > height * 1.2 && width >= 560 || width >= height && width >= 640, small = across ? height < 560 : width < 600, under = small ? Math.min(14, Math.round(width * .034)) : 28, foot = Math.max(under, insets.bottom)
  if (watching) return even(width, height, { ...insets, bottom: foot }, boards, across, small)
  const layout = (across ? (small ? sideways : wide) : tall)(width, height, { ...insets, bottom: foot }, boards)
  const { bottom } = layout.own!
  return { ...layout, watch: null, moves: small ? null : { x: bottom.x, y: bottom.y + bottom.height, width: bottom.width, height: MOVES }, free: layout.side ? layout.side.y - insets.top : SIDES }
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
    size *= Math.min(width * .95 / box.width, height * .93 / box.height)
    // There is room above and below for the characters, who stand at the ends of the boards.
    pose.x += width / 2 - box.x - box.width / 2; pose.y += height * .53 - box.y - box.height / 2
  }
  const [own, partner] = tables(size), { width: w, height: h } = plane(size), on = ({ board, turn }: Table) => ({ ...camera.onPlane(pose, w, h, board), roll: turn })
  return { eye, own, plane: plane(size), others: [partner], ways: [], joined: true, leans: true, side: null, talk: null, tell: null, bar: null, watch: null, count: null, moves: null, free: 0, front: on(own), backs: [on(partner)] }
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

/** The part of the screen a plane covers. */
export function outline(camera: Camera, pose: Pose, width: number, height: number): Rect {
  const face = camera.project(pose, width, height)
  return around([[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => toScreen(face, { x, y })))
}

const middle = ({ x, y, width, height }: Rect): Point => ({ x: x + width / 2, y: y + height / 2 })

/** What each kind of screen decides for itself. */
type Placed = Omit<Layout, 'free' | 'watch' | 'moves'>
type OnPlane = Pick<Layout, 'others' | 'side' | 'talk' | 'bar'> & Partial<Pick<Layout, 'tell' | 'count' | 'ways'>>

function build(width: number, height: number, own: Table, room: Rect, inside: (width: number, height: number) => OnPlane, flat?: Pick<Layout, 'bar'> & Partial<Pick<Layout, 'tell'>>): Placed {
  const eye = middle(room), camera = new Camera(), { board } = own
  camera.resize(width, height, eye)
  const plane = { pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, width: room.width, height: room.height }, { others, side, talk, bar, tell = null, count = null, ways = [] } = inside(plane.width, plane.height)
  return {
    eye, own, plane, others, ways, count, joined: false, leans: !flat, side: flat && side ? { ...side, x: side.x + room.x, y: side.y + room.y } : side, talk, tell: flat?.tell ?? tell, bar: flat?.bar ?? bar,
    front: { x: board.x + board.size / 2, y: board.y + board.size / 2, size: board.size, yaw: 0, pitch: 0 },
    backs: others.map(({ board }) => camera.onPlane(plane.pose, plane.width, plane.height, board)),
  }
}

/** The heights of the strips of pieces on a phone: on a small board, on a partner's, where it also holds the nameplate, and on the player's own. */
const STRIPS = { small: 24, mate: 40, mine: 48 }
/** The smallest board whose row has room for the pieces in a hand next to a player. */
const ROOMY = 200
/** The height of a nameplate in a line of its own, on one line and with the time under the name. */
const LINE = 30, NAME = 42
/** A board that is too small for that. Its pieces are in strips along it, `strip` px high, and the players are outside those. */
function lined(x: number, y: number, size: number, strip: number, name = LINE): Table {
  const line = (from: number, height: number) => ({ x, y: y + from, width: size, height }), above = name + strip
  return {
    board: { x, y: y + above, size }, top: line(0, name), bottom: line(above + size + strip, name), side: null,
    hands: { top: line(name, strip), bottom: line(above + size, strip) },
  }
}

/** Two tables next to each other in the middle of a space, as large as they fit. Every table in it is the same size. */
function pair(width: number, height: number, gap: number, strip = STRIPS.small, y = 0): [tables: Table[], high: number] {
  const most = (width - gap) / 2, [whole, row] = fit(most, height), roomy = whole >= ROOMY, rows = roomy ? row * 2 : (LINE + strip) * 2
  const size = roomy ? whole : Math.floor(Math.min(most, height - rows)), x = (width - size * 2 - gap) / 2
  return [[0, 1].map(i => (roomy ? table(x + i * (size + gap), y, size, size, row) : lined(x + i * (size + gap), y, size, strip))), size + rows]
}

/** The space between a board and what is beside it. */
const BETWEEN = 10
/** The same where there are two boards, which is more on a tablet. */
const apart = (width: number) => Math.round(Math.max(6, Math.min(26, width * .03 - 5)))

/** The largest a partner's board may be beside the player's own. */
const MATE = .85

/** The height of the buttons when they are in a row. */
const BUTTONS = 50

/** The width of the chat, for the width it shares with a partner's board, and with two teammates' boards. */
const chatBeside = (width: number) => Math.min(158, width * .44)
const chatWidth = (width: number) => Math.max(108, Math.min(158, Math.round(width * .31)))
/** The height of the players and pieces above and below a teammate's board, where there are two of them. */
const rows = (strip: number) => (NAME + strip) * 2
/** What is beside or above the player's own table on a phone: the partner's table and the chat at its right, or in the same space two smaller tables and the chat. */
function mates(width: number, height: number, near: number, strip: number, boards: BoardCount, chat = chatWidth(width)): Pick<Layout, 'others' | 'side'> {
  if (boards === 2) {
    const size = Math.floor(Math.min(height - near * 2, width - BETWEEN - chatBeside(width))), high = size + near * 2, y = (height - high) / 2
    return { others: [table(0, y, size, size, near)], side: { x: size + BETWEEN, y, width: width - size - BETWEEN, height: high } }
  }
  const gap = apart(width), most = (width - chat - gap * 2) / 2, roomy = most >= ROOMY, both = roomy ? near * 2 : rows(strip)
  const size = Math.floor(Math.min(most, height - both)), high = size + both, y = (height - high) / 2, left = (size + gap) * 2
  return { others: [0, 1].map(i => (roomy ? table(i * (size + gap), y, size, size, near) : lined(i * (size + gap), y, size, strip, NAME))), side: { x: left, y, width: width - left, height: high } }
}

/** What is beside the player's own board: the buttons, and on a tablet what can be asked of a partner above them. */
const beside = (space: Rect, tablet: boolean) => {
  if (!tablet) return { bar: space }
  const low = 124, tell = { ...space, height: space.height - low - BETWEEN }
  return { tell, bar: { ...space, y: tell.y + tell.height + BETWEEN, height: low } }
}

/**
 * Upright: the others above and the player's own table below, both as wide as the screen allows. At the right are the chat by the others' boards,
 * and the buttons by the player's own. On a screen that is tall enough the player's board has the whole width instead, and the buttons are under it.
 */
function tall(width: number, height: number, insets: Insets, boards: BoardCount): Placed {
  const edge = Math.round(Math.min(24, width * .034)), gap = boards === 3 ? Math.round(Math.max(15, Math.min(26, width * .036))) : 12, top = insets.top + edge, room = height - insets.bottom - top, most = width - edge * 2
  // On a tablet the pieces beside a board grow with it.
  const grown = Math.max(1, Math.min(1.5, most / 460)), [small, near, ours] = [STRIPS.small, room < 560 ? STRIPS.mate - 4 : STRIPS.mate, STRIPS.mine].map(high => Math.round(high * grown))
  // Two teammates' boards are as large as the width lets them be. One partner's board shares the height with the player's own.
  const each = Math.floor((most - chatWidth(most) - apart(most) * 2) / 2), two = each + (each >= ROOMY ? near * 2 : rows(small)), left = room - gap * 2 - most - ours * 2 - BUTTONS, enough = boards === 3 ? two : near * 2 + most * .56, whole = left >= enough
  // Some of the height that is left over goes to the player's own rows, so that a character stands clear of the board.
  const row = ours + (whole ? Math.min(10, (left - enough) / 2) : 0), clear = 26, rail = Math.max(66, Math.min(120, most * .2)), rest = room - gap - ours * 2
  // On a tablet the chat and the buttons are one column, with two teammates' boards at its left that are together as wide as the player's own.
  // Below a certain size there is no room for that beside the board, and it opens in the chat as on a phone.
  const tablet = !whole && each >= ROOMY && (rest - (boards === 3 ? two : near * 2)) / (boards === 3 ? 1 : 1.68) >= 330, even = tablet && boards === 3, level = Math.min(most - chatWidth(most) - BETWEEN, (rest - near * 2 + apart(most) - BETWEEN / 2) / 1.5), side = tablet ? 160 : rail
  const size = Math.floor(whole ? most : even ? level : Math.min(most - side - BETWEEN, boards === 3 ? rest - two : (rest - near * 2) / 1.68)), column = even ? most - size - BETWEEN : tablet ? Math.min(200, most - size - BETWEEN) : rail
  const across = whole || boards === 3 ? most : size + column + BETWEEN, x = (width - across) / 2, wide = whole ? most : size + column + BETWEEN, from = (width - wide) / 2, over = room - gap - size - row * 2 - (whole ? gap + BUTTONS : 0)
  const high = boards === 3 ? Math.min(over, two) : Math.min(over, Math.floor(Math.min(size * MATE, across - BETWEEN - chatBeside(across))) + near * 2), spare = over - high, y = top + spare * .7 + high + gap
  const own = table(from, y, size, wide, row)
  return build(width, height, own, { x, y: top + spare * .3, width: across, height: high }, (w, h) => {
    const all = mates(w, h, near, small, boards, even ? column : undefined)
    return { ...all, talk: null, bar: null, ways: boards === 3 ? all.others.map(({ board, bottom }) => ({ x: board.x + board.size / 2, y: (bottom.y + bottom.height + own.top.y - top - spare * .3) / 2, size: gap, turn: 90 })) : [] }
  },
    // The lowest button stays clear of the player's character, whose head is above their row.
    whole ? { bar: { x, y: y + size + row * 2 + gap, width: across, height: BUTTONS } } : beside({ x: from + size + BETWEEN, y: own.board.y, width: column, height: size - clear }, tablet))
}

/** The arrows between the player's table and the one at either side of it, in the middle of the space that is between them. */
const ways = (left: number, near: number, far: number, right: number, [a, b]: Table[], size: number): Way[] =>
  [{ x: (left + near) / 2, y: centreOf(a).y, size, turn: 0 }, { x: (far + right) / 2, y: centreOf(b).y, size, turn: 180 }]

/** A phone on its side: the same two panels as upright, next to each other. The buttons are beside the player's board, and the chat is beside the others. */
function sideways(width: number, height: number, insets: Insets, boards: BoardCount): Placed {
  const edge = 10, gap = 14, rail = 78, left = insets.left + edge, space = width - insets.right - edge - left, y = insets.top + edge, room = height - insets.bottom - y
  const size = Math.min(fit(Infinity, room)[0], space - rail - gap - (boards === 3 ? 284 : 270)), row = Math.min(46, (room - size) / 2), bar = (own: Table) => ({ bar: { ...own.side!, x: own.side!.x + 8, width: rail - 8, height: size - 24 } })
  if (boards === 3) {
    // The player sits between their teammates, and the chat is at the right end.
    const between = Math.round(Math.max(18, Math.min(40, width * .024))), rest = space - size - rail - between * 2 - gap, chat = Math.max(108, Math.min(220, rest * .3)), most = (rest - chat) / 2
    const roomy = Math.min(most, fit(Infinity, room)[0] * .7) >= ROOMY, mate = Math.floor(roomy ? Math.min(most, size * .7) : Math.min(most, room - rows(STRIPS.small))), line = Math.max(LEAST, mate * ROW), high = mate + (roomy ? line * 2 : rows(STRIPS.small))
    const all = mate * 2 + size + rail + between * 2 + gap + chat, x = left + (space - all) / 2, near = mate + between, far = near + size + rail, right = far + between, own = table(x + near, y + (room - size) / 2 - row, size, size + rail, row)
    return build(width, height, own, { x, y, width: all, height: room }, () => {
      const others = [0, right].map(from => (roomy ? table(from, (room - high) / 2, mate, mate, line) : lined(from, (room - high) / 2, mate, STRIPS.small, NAME)))
      return { others, ways: ways(mate, near, far, right, others, Math.round(between * .72)), side: { x: right + mate + gap, y: 0, width: chat, height: room }, talk: null, bar: null }
    }, bar(own))
  }
  const back = Math.min(space - size - rail - gap, size * MATE + 146)
  const x = left + (space - size - rail - gap - back) / 2, own = table(x, y + (room - size) / 2 - row, size, size + rail, row)
  return build(width, height, own, { x: x + size + rail + gap, y, width: back, height: room }, (w, h) => {
    // The chat has the whole height, however small the board beside it is.
    const all = mates(w, h, STRIPS.mate, STRIPS.small, boards)
    return { ...all, side: { ...all.side!, y: 0, height: h }, talk: null, bar: null }
  }, bar(own))
}

/** What is free at the edges of a wide screen. */
const SIDES = 30
/** The height of the line that says how many are watching. */
const COUNT = 16
/** The least width of the chat where it is as high as the screen, and the least height of what can be asked of a partner. */
const CHAT = 250, TELL = .155

/**
 * Desktop, two against two: the player's table at the left, and the partner's at the right with the buttons under it. With enough width
 * the chat is a column of its own, as high as the screen. Otherwise it is under the partner's table. What can be asked of a partner is next to it,
 * or under the partner's table. Three against three: see `amid`.
 */
function wide(width: number, height: number, insets: Insets, boards: BoardCount): Placed {
  // The boards are farther apart on a wider screen.
  const edge = SIDES, gap = 18, near = Math.round(Math.max(20, width * .022)), between = Math.round(Math.max(44, width * .034)), low = Math.round(Math.max(54, Math.min(66, height * .066)))
  const left = insets.left + edge, right = width - insets.right - edge, y = insets.top + edge, room = height - insets.bottom - y, most = right - left, largest = fit(Infinity, room)[0]
  const place = (own: number, side: number, inside: (width: number, height: number) => OnPlane) => {
    const [size, row] = fit(own, room), across = size + between + side, x = Math.max(left, (width + insets.left - insets.right - across) / 2)
    return build(width, height, table(x, y + (room - size) / 2 - row, size, size, row), { x: x + across - side, y, width: side, height: room }, inside)
  }
  if (boards === 3) {
    // In a low window there is no height for anything under the teammates' tables.
    if (height < 660) return sideways(width, height, insets, boards)
    const size = Math.floor(Math.min(largest, most - between * 2 - Math.max(ROOMY, most * .21) * 2))
    if (size >= 400) return amid(width, height, { x: left, y, width: most, height: room }, size, between, gap, low)
  }
  const widest = (chat: number, tell: number) => Math.floor(Math.min(largest * MATE, fit(Infinity, room - low - tell - gap * 2)[0], most - largest - between - near - chat))
  // Beside a small partner's board the buttons go under the chat too, and what can be asked is higher than it is wide.
  const strip = room / 3, roomy = widest(Math.max(CHAT, strip), room * TELL), snug = roomy < 330, mate = snug ? widest(Math.max(190, strip * .85), 150) : roomy
  if (mate >= 180 && boards === 2) return place(largest, mate + near + Math.min(Math.max(360, strip), most - largest - between - near - mate), (w, h) => {
    const [, row] = fit(mate, Infinity), high = mate + row * 2, under = h - high - low - gap * 2, tell = snug ? under : Math.min(230, under), top = (under - tell) / 2
    return {
      others: [table(0, top, mate, mate, row)], side: null, talk: { x: mate + near, y: 0, width: w - mate - near, height: snug ? h - low - gap : h },
      tell: { x: 0, y: top + high + gap, width: mate, height: tell }, bar: { x: 0, y: h - top - low, width: snug ? w : mate, height: low },
    }
  })
  // The others' boards are at the top right here, with the number of those who watch over them. The right side is as wide as they can be.
  const under = COUNT + Math.max(220, Math.min(330, room * .3)) + gap + low + gap, partner = fit(Infinity, room - under)[0]
  const side = boards === 2 ? Math.max(272, Math.min(560, most * .4, Math.max(partner, 390))) : Math.min(partner * 2 + near, Math.max(most * .45, most - between - largest))
  return place(most - side - between, side, (w, h) => {
    const [size, row] = fit(w, h - under), [others, high] = boards === 3 ? pair(w, h - under, near, STRIPS.small, COUNT) : [[table((w - size) / 2, COUNT, size, size, row)], size + row * 2]
    const top = COUNT + high + gap, tall = h - low - gap - top, narrow = Math.round(Math.max(150, Math.min(240, w * .38))), talk = w - narrow - 10
    return { others, count: { x: 0, y: -12, width: w, height: COUNT }, side: null, talk: { x: 0, y: top, width: talk, height: tall }, tell: { x: talk + 10, y: top, width: narrow, height: tall }, bar: { x: 0, y: h - low, width: w, height: low } }
  })
}

/**
 * Desktop, three against three: the player sits between their teammates as the pieces are passed. Whoever gives them pieces is at the left, and whoever gets
 * theirs is at the right. The chat is under the left table. What can be asked and the buttons are under the right one.
 */
function amid(width: number, height: number, room: Rect, size: number, between: number, gap: number, low: number): Placed {
  const row = Math.max(LEAST, size * ROW), high = size + row * 2, mate = Math.floor(Math.min((room.width - size) / 2 - between, size * .62, (high - gap - 250) / (1 + ROW * 2))), line = Math.max(LEAST, mate * ROW)
  const space = Math.min(between * 1.3, (room.width - size) / 2 - mate), across = size + (mate + space) * 2, x = room.x + (room.width - across) / 2, y = room.y + (room.height - high) / 2
  const own = mate + space, right = own + size + space, others = [0, right].map(x => table(x, 0, mate, mate, line)), under = mate + line * 2 + gap, deep = high - under
  return build(width, height, table(x + own, y, size, size, row), { x, y, width: across, height: high }, () => ({
    others, ways: ways(mate, own, right - space, right, others, Math.round(Math.min(30, space * .58))), side: null, talk: { x: 0, y: under, width: mate, height: deep },
    tell: { x: right, y: under, width: mate, height: deep - low - gap }, bar: { x: right, y: high - low, width: mate, height: low },
  }))
}

/** The height of the line of moves under a board. */
const MOVES = 26

/**
 * For someone who watches, every board is the same size. On a wide screen they are next to each other, with the chat after the last one,
 * or under them where that makes the boards larger. Three boards leave so little width that a chat beside them would be a thin strip.
 * Upright there are two to a row: with two boards the chat is under them, and with three it has the fourth place.
 */
function even(width: number, height: number, insets: Insets, boards: BoardCount, across: boolean, small: boolean): Layout {
  const edge = across ? small ? 10 : SIDES : Math.round(Math.min(24, width * .034)), gap = across ? Math.round(small ? Math.max(12, width * .023) : Math.max(32, width * .03)) : small ? 12 : 24, left = insets.left + edge, top = insets.top + edge
  const most = width - insets.right - edge - left, room = height - insets.bottom - top, columns = across ? boards : 2, lines = boards === 3 && !across ? 2 : 1
  const largest = (beside: number, beneath: number) => fit((most - beside - gap * (columns - 1)) / columns, (room - beneath - gap * (lines - 1)) / lines - MOVES)
  const [aside, over] = [largest((small ? 190 : Math.max(250, width * .2)) + gap, 0), largest(0, COUNT + (lines === 2 ? 0 : 230 + gap))], below = !across || over[0] > aside[0] * (boards === 3 ? .93 : 1.1), [size, row] = below ? over : aside, high = size + row * 2 + MOVES, step = size + gap
  // Two rows are farther apart where there is height left over.
  const between = gap + (lines === 2 ? Math.min(40, (room - COUNT - high * 2 - gap) / 3) : 0)
  // The chat is as high as the boards it is beside, so that it is not a thin strip, and has what they leave of the height where it is under them.
  const breadth = step * columns - gap, chat = lines === 2 ? { width: size, height: high } : below ? { width: breadth, height: Math.min(across ? 440 : 620, room - COUNT - high - gap) } : { width: Math.min(Math.max(360, width * .2), most - step * boards), height: Math.min(room, Math.max(high, 480)) }
  const all = { width: below ? breadth : breadth + gap + chat.width, height: !below ? chat.height : lines === 2 ? high * 2 + between : high + gap + chat.height }, x = left + (most - all.width) / 2, y = below ? top + COUNT + (room - COUNT - all.height) / 2 : top + (room - chat.height) / 2, first = below ? y : top + (room - high) / 2
  // Three in a row are in the order in which pieces are passed. In two rows the first is beside the one that gets its pieces.
  const places = Array.from({ length: boards }, (_, i) => table(x + i % columns * step, first + Math.floor(i / columns) * (high + between), size, size, row)), [own, ...others] = (boards === 2 ? [0, 1] : columns === 3 ? [1, 0, 2] : [0, 2, 1]).map(i => places[i])
  const layout = build(width, height, own, { x: 0, y: 0, width, height }, () => ({
    others, side: null, talk: null, bar: null, ways: columns === 3 && gap >= 20 ? ways(own.top.x - gap, own.top.x, own.top.x + size, own.top.x + step, others, Math.round(Math.min(30, gap * .6))) : [],
  }), { bar: null })
  return {
    ...layout, moves: null, free: below ? 0 : y - insets.top, count: below ? { x, y: insets.top + Math.max(6, edge * .6), width: all.width, height: COUNT } : null,
    watch: {
      column: { x: x + all.width - chat.width, y: y + all.height - chat.height, ...chat },
      moves: [own, ...others].map(({ bottom }) => ({ x: bottom.x, y: bottom.y + row, width: size, height: MOVES })),
      middle: { x: x + (step * columns - gap) / 2, y: first + ((high + between) * lines - between) / 2, size },
    },
  }
}

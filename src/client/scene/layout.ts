import { Camera, toScreen, type Point, type Pose, type Slot } from './camera'

/** Thickness of a board on its own, as a share of its width, and the visible edge of the partner's panel in px. */
export const THICKNESS = .05
export const PANEL_EDGE = 7

export interface Rect { x: number; y: number; width: number; height: number }

/** The partner's side of the table: one tilted panel with their board, names, clocks and reserves lying flat on it. */
export interface PartnerPanel {
  pose: Pose
  width: number
  height: number
  /** The board's place on the panel. */
  board: { x: number; y: number; size: number }
  /** The two players' places on the panel. */
  top: Rect
  bottom: Rect
}

export interface Layout {
  /** `tall` puts the partner's panel above the player's own board. `wide` puts it in a column at the right. */
  mode: 'tall' | 'wide'
  /** Upright on a short screen: names, clocks and reserves stand in a column at the right of the player's board. */
  beside: boolean
  /** The player's own board, which faces the screen. */
  front: Slot
  back: Slot
  /** The point of the screen straight ahead of the eye. */
  eye: Point
  partner: PartnerPanel | null
  /** Places for the opponent's and the player's own name, clock and reserve. */
  top: Rect | null
  bottom: Rect | null
  /** Where chat sits when there is room for it to stay open. */
  chat: Rect | null
  bar: Rect | null
}

export interface Insets { top: number; right: number; bottom: number; left: number }

/** `menu` shows both boards off; `away` keeps them out of sight below the page; `play` is the game. */
export type Scene = 'menu' | 'away' | 'play'

export function arrange(scene: Scene, width: number, height: number, insets: Insets): Layout {
  if (scene === 'menu') return menu(width, height)
  const play = width > height * 1.02 && width >= 560 ? wide(width, height, insets) : tall(width, height, insets)
  if (scene === 'play') return play
  const below = (slot: Slot, turn: number): Slot => ({ ...slot, y: height + slot.size * 1.1, yaw: turn, pitch: 1 })
  return { ...play, front: below(play.front, .5), back: below(play.back, -.7) }
}

/** The two boards on show, filling whatever box the page gives them. */
function menu(width: number, height: number): Layout {
  const size = Math.min(width * .6, height * .98), x = width / 2, y = height / 2, across = Math.min(width, size * 1.62) / 2
  return {
    mode: 'wide', beside: false, eye: { x, y }, partner: null, top: null, bottom: null, chat: null, bar: null,
    front: { x: x - across + size * .52, y: y + size * .02, size, yaw: .36, pitch: .52 },
    back: { x: x + across - size * .4, y: y - size * .08, size: size * .74, yaw: -.46, pitch: .42 },
  }
}

const middle = ({ x, y, width, height }: Rect): Point => ({ x: x + width / 2, y: y + height / 2 })

/** Sizes a panel so that, turned by `yaw` and `pitch`, it fills `room` on the screen. `inside` lays out its contents. */
function tilt(camera: Camera, eye: Point, room: Rect, yaw: number, pitch: number, inside: (width: number, height: number) => Pick<PartnerPanel, 'board' | 'top' | 'bottom'>): PartnerPanel {
  let { width, height } = room
  const pose: Pose = { x: room.x + room.width / 2 - eye.x, y: room.y + room.height / 2 - eye.y, z: 0, yaw, pitch }
  for (let i = 0; i < 12; i++) {
    const box = outline(camera, pose, width, height)
    width *= room.width / box.width; height *= room.height / box.height
    pose.x += room.x + room.width / 2 - box.x - box.width / 2
    pose.y += room.y + room.height / 2 - box.y - box.height / 2
  }
  return { pose, width, height, ...inside(width, height) }
}

/** The part of the screen a panel covers, with its thick edge: along the top of a panel that faces down, and the bottom of any other. */
export function outline(camera: Camera, pose: Pose, width: number, height: number): Rect {
  const face = camera.project(pose, width, height), above = pose.pitch < 0 ? PANEL_EDGE : 0, below = PANEL_EDGE - above
  const points = [[0, -above], [width, -above], [width, height + below], [0, height + below]].map(([x, y]) => toScreen(face, { x, y }))
  const xs = points.map(p => p.x), ys = points.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/**
 * A phone held upright: the player's own board at the bottom, by the thumbs, and the partner's panel above it,
 * facing down towards the player like a screen overhead. Long
 * screens have names, clocks and reserves above and below the board. Short ones have them in a column beside it, which
 * leaves that height to the partner's panel.
 */
function tall(width: number, height: number, insets: Insets): Layout {
  const room = height - insets.top - insets.bottom, span = Math.min(width, 760), edge = 6, short = span < 600 && room < span * 1.95
  const long = Math.max(0, Math.min(1, (room - 640) / 200)), grow = (a: number, b: number) => Math.round(a + (b - a) * long)
  const gap = grow(6, 8), barHeight = grow(48, 58), barTop = height - Math.max(insets.bottom, edge) - barHeight
  const mine = short ? 0 : grow(50, 60), theirs = short ? 0 : grow(36, 44), column = short ? Math.max(58, span * .165) : 0
  const usable = barTop - insets.top - mine - theirs - gap * (short ? 3 : 5)
  // The partner's panel keeps at least three eighths of the height the two boards share.
  const size = Math.floor(Math.min(span - edge * 2 - (short ? column + gap : 0), usable * .625)), across = size + (short ? column + gap : 0), x = (width - across) / 2
  const boardTop = barTop - gap - (short ? 0 : mine + gap) - size, floor = short ? boardTop : boardTop - gap - theirs
  const places = short
    ? beside(x, boardTop, size, column, gap)
    : { top: { x, y: floor, width: size, height: theirs }, bottom: { x, y: boardTop + size + gap, width: size, height: mine } }
  const space = { x: (width - span) / 2 + edge, y: insets.top + gap, width: span - edge * 2, height: floor - gap * 2 - insets.top }, eye = middle(space), camera = new Camera()
  camera.resize(width, height, eye)
  const pad = 12, inside = (w: number, h: number) => {
    const aside = Math.max(108, w * .28), board = Math.min(h - pad * 2, w - aside - pad * 3), column = { x: pad * 2 + board, width: w - board - pad * 3 }
    const each = Math.min((h - pad * 2 - 6) / 2, 118), top = (h - board) / 2
    // The two players line up with the ends of the board they play from.
    return { board: { x: pad, y: top, size: board }, top: { ...column, y: top, height: Math.min(each, board / 2 - 2) }, bottom: { ...column, y: top + board - Math.min(each, board / 2 - 2), height: Math.min(each, board / 2 - 2) } }
  }
  let partner = tilt(camera, eye, space, 0, -.38, inside)
  // A panel taller than its board needs is made shorter, and stays in the middle of its space.
  const needed = (partner.board.size + pad * 2) / partner.height
  if (needed < 1) partner = tilt(camera, eye, { ...space, y: space.y + space.height * (1 - needed) / 2, height: space.height * needed }, 0, -.38, inside)
  const bar = Math.min(width, 760)
  return {
    mode: 'tall', beside: short, eye, partner, chat: null, front: { x: x + size / 2, y: boardTop + size / 2, size, yaw: 0, pitch: 0 },
    back: camera.onPanel(partner.pose, partner.width, partner.height, partner.board),
    ...places, bar: { x: (width - bar) / 2 + edge, y: barTop, width: bar - edge * 2, height: barHeight },
  }
}

/** A column at the right of a board, shared by the player at its top and the player at its bottom. */
const beside = (x: number, y: number, size: number, width: number, gap: number) => ({
  top: { x: x + size + gap, y, width, height: size * .3 }, bottom: { x: x + size + gap, y: y + size * .3 + gap, width, height: size * .7 - gap },
})

/** Landscape and desktop: the player's board at the left, and the partner's panel in a column at the right with chat under it. */
function wide(width: number, height: number, insets: Insets): Layout {
  const compact = height < 560, margin = compact ? 6 : 16, gap = compact ? 4 : 8
  const left = insets.left + margin, right = width - insets.right - margin, y = insets.top + margin, bottom = height - insets.bottom - margin, room = bottom - y
  const theirs = 46, mine = 60, column = Math.max(compact ? 268 : 320, Math.min(compact ? 330 : 450, (right - left) * .33))
  // A phone on its side has no height to spare, so names, clocks and reserves stand beside the board.
  const pillar = compact ? 64 : 0, size = Math.floor(Math.min(compact ? room : room - theirs - mine - gap * 2, right - left - column - margin * 2 - (compact ? pillar + gap : 0))), across = size + (compact ? pillar + gap : 0)
  // The board and its column stand together in the middle of a very wide screen.
  const x = Math.max(left, (width + insets.left - insets.right - across - margin * 2 - column) / 2), used = compact ? size : theirs + size + mine + gap * 2, topTop = y + (room - used) / 2, boardTop = compact ? topTop : topTop + theirs + gap
  const side = x + across + margin * 2, sideWidth = Math.min(column, right - side)

  const barHeight = compact ? 44 : 52, barTop = bottom - barHeight, strip = compact ? 26 : 38, pad = compact ? 7 : 12
  const share = compact ? barTop - gap - y : Math.min(room * .44, sideWidth * .8) + strip * 2 + pad * 3
  const space = { x: side, y, width: sideWidth, height: share }, eye = middle(space), camera = new Camera()
  camera.resize(width, height, eye)
  const partner = tilt(camera, eye, space, -.34, .06, (w, h) => {
    const board = Math.min(w - pad * 2, h - strip * 2 - pad * 3), inner = { x: pad, width: w - pad * 2, height: strip }
    return { board: { x: (w - board) / 2, y: (h - board) / 2, size: board }, top: { ...inner, y: pad * .75 }, bottom: { ...inner, y: h - pad * .75 - strip } }
  })
  const chatTop = y + share + margin, chatHeight = barTop - gap - chatTop
  return {
    mode: 'wide', beside: compact, eye, partner, front: { x: x + size / 2, y: boardTop + size / 2, size, yaw: 0, pitch: 0 },
    back: camera.onPanel(partner.pose, partner.width, partner.height, partner.board),
    ...(compact ? beside(x, boardTop, size, pillar, gap) : { top: { x, y: topTop, width: size, height: theirs }, bottom: { x, y: boardTop + size + gap, width: size, height: mine } }),
    chat: !compact && chatHeight >= 130 ? { x: side, y: chatTop, width: sideWidth, height: chatHeight } : null,
    bar: { x: side, y: barTop, width: sideWidth, height: barHeight },
  }
}

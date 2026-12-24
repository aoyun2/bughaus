import type { Slot } from './camera'

export interface Rect { x: number; y: number; width: number; height: number }

export interface Layout {
  /** `tall` stacks the partner's board above yours; `wide` stands it to the right. */
  mode: 'tall' | 'wide'
  front: Slot
  back: Slot
  /** Heights of the player strips above and below the front board. */
  strips: { top: number; bottom: number; gap: number }
  /** Partner information: beside the back board when tall, and in strips above and below it, in its plane, when wide. */
  side: Rect | null
  backStrip: number
  /** Where chat sits when there is room for it to stay open. */
  chat: Rect | null
  bar: Rect
}

export interface Insets { top: number; right: number; bottom: number; left: number }

/** The partner's board is turned in towards the player. */
const TURN = -.3

/** `menu` shows both boards at rest behind a panel; `play` is the game. */
export type Scene = 'menu' | 'play'

export function arrange(scene: Scene, width: number, height: number, insets: Insets): Layout {
  if (scene === 'menu') return menu(width, height, insets)
  return width > height * 1.02 && width >= 560 ? wide(width, height, insets) : tall(width, height, insets)
}

/** The panel's share of the page is given as padding, so the boards stand in what is left. */
function menu(width: number, height: number, insets: Insets): Layout {
  const w = width - insets.left - insets.right, h = height - insets.top - insets.bottom
  const size = Math.min(w * .54, h * .8), x = insets.left + w / 2, y = insets.top + h / 2
  const none = { x: 0, y: 0, width: 0, height: 0 }
  return {
    mode: width > height ? 'wide' : 'tall', strips: { top: 0, bottom: 0, gap: 0 }, backStrip: 0, side: null, chat: null, bar: none,
    front: { x: x - size * .3, y: y + size * .07, size, yaw: .42, pitch: .3 },
    back: { x: x + size * .52, y: y - size * .12, size: size * .66, yaw: -.46, pitch: .26 },
  }
}

function tall(width: number, height: number, insets: Insets): Layout {
  const room = height - insets.top - insets.bottom, short = room < 620
  const strips = { top: short ? 38 : 42, bottom: short ? 54 : 58, gap: 4 }
  const barHeight = 52, fixed = strips.top + strips.bottom + strips.gap * 2 + barHeight
  const size = Math.floor(Math.min(width, 720, room - fixed - (short ? 96 : 124)))
  const band = room - fixed - size
  const small = Math.floor(Math.min(band - 18, width * .5, 300))
  const barTop = height - insets.bottom - barHeight
  const boardTop = barTop - strips.bottom - strips.gap - size
  const back: Slot = { x: width - small / 2 - 12, y: insets.top + band / 2, size: small, yaw: TURN * .85, pitch: .05 }
  return {
    mode: 'tall', strips, back, backStrip: 0, chat: null,
    front: { x: width / 2, y: boardTop + size / 2, size, yaw: 0, pitch: .05 },
    side: { x: 10, y: insets.top + 6, width: width - small - 34, height: band - 12 },
    bar: { x: (width - Math.min(width, 720)) / 2, y: barTop, width: Math.min(width, 720), height: barHeight },
  }
}

function wide(width: number, height: number, insets: Insets): Layout {
  const compact = height < 560
  const strips = { top: compact ? 36 : 50, bottom: compact ? 48 : 64, gap: compact ? 5 : 12 }
  const column = Math.max(compact ? 230 : 290, Math.min(width * .31, 470))
  const left = insets.left, right = width - insets.right
  const size = Math.floor(Math.min(height - insets.top - insets.bottom - strips.top - strips.bottom - strips.gap * 2 - (compact ? 10 : 36), right - left - column - (compact ? 30 : 70)))
  const top = insets.top + (height - insets.top - insets.bottom - size - strips.top - strips.bottom - strips.gap * 2) / 2
  const backStrip = compact ? 26 : 38
  const small = Math.floor(Math.min(column - (compact ? 30 : 64), height * (compact ? .46 : .41), 400))
  const middle = right - column / 2 - (compact ? 4 : 12), backTop = insets.top + (compact ? 8 : 26) + backStrip
  const barHeight = compact ? 48 : 56, barTop = height - insets.bottom - barHeight - (compact ? 6 : 18)
  const chatTop = backTop + small + backStrip + (compact ? 10 : 26), chatHeight = barTop - chatTop - 10
  const chatWidth = Math.min(column - 24, 400)
  return {
    mode: 'wide', strips, backStrip, side: null,
    front: { x: left + (right - left - column) / 2 + (compact ? 4 : 10), y: top + strips.top + strips.gap + size / 2, size, yaw: .05, pitch: .045 },
    back: { x: middle, y: backTop + small / 2, size: small, yaw: TURN, pitch: .045 },
    chat: chatHeight >= 130 ? { x: middle - chatWidth / 2, y: chatTop, width: chatWidth, height: chatHeight } : null,
    bar: { x: middle - chatWidth / 2, y: barTop, width: chatWidth, height: barHeight },
  }
}

import type { Color, Role } from '../../shared/board'
import type { BoardTheme, PieceSet } from '../settings'

/** Lichess' board colours. Textures carry their own squares. */
export const BOARD_COLORS: Record<BoardTheme, { light: string; dark: string; image?: string }> = {
  brown: { light: '#f0d9b5', dark: '#b58863' },
  blue: { light: '#dee3e6', dark: '#8ca2ad' },
  green: { light: '#ffffdd', dark: '#86a666' },
  purple: { light: '#e8dff2', dark: '#8f74a8' },
  grey: { light: '#c9c9c9', dark: '#8a8a8a' },
  wood: { light: '#d9b98a', dark: '#8f5f36', image: '/board/wood.webp' },
  maple: { light: '#e8cfa3', dark: '#b8834f', image: '/board/maple.webp' },
  marble: { light: '#d9d7c4', dark: '#6f8a5e', image: '/board/marble.webp' },
}

const LETTER: Record<Role, string> = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' }
export const pieceUrl = (set: PieceSet, color: Color, role: Role) => `${import.meta.env.BASE_URL}piece/${set}/${color[0]}${LETTER[role]}.svg`

const images = new Map<string, Promise<HTMLImageElement>>()
export function loadImage(url: string) {
  let pending = images.get(url)
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => { images.delete(url); reject(new Error(url)) }
      image.src = url
    })
    images.set(url, pending)
  }
  return pending
}

export type Sprites = Map<string, HTMLCanvasElement>
export const spriteKey = (color: Color, role: Role) => color[0] + LETTER[role]

const COLORS: Color[] = ['white', 'black'], ROLES = Object.keys(LETTER) as Role[]

/** Every piece drawn once at `size` px, so moving a piece costs one copy and never re-reads an SVG. */
export async function makeSprites(set: PieceSet, size: number): Promise<Sprites> {
  const sprites: Sprites = new Map()
  await Promise.all(COLORS.flatMap(color => ROLES.map(async role => {
    const image = await loadImage(pieceUrl(set, color, role))
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    // A soft shadow towards the player lifts the piece off the board.
    ctx.shadowColor = 'rgba(20,12,4,.38)'; ctx.shadowBlur = size * .045; ctx.shadowOffsetY = size * .035
    ctx.drawImage(image, 0, 0, size, size)
    sprites.set(spriteKey(color, role), canvas)
  })))
  return sprites
}

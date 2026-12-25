import type { Color, Role } from '../../shared/board'
import type { BoardTheme, PieceSet } from '../settings'

/** The site's own board, then Lichess' boards. Textures carry their own squares. */
export const BOARD_COLORS: Record<BoardTheme, { light: string; dark: string; image?: string }> = {
  /** The dark squares are deeper than the table, so that the edge of the board is clear on all sides. */
  yellow: { light: '#fffdf6', dark: '#f9b30f' },
  brown: { light: '#f0d9b5', dark: '#b58863' },
  blue: { light: '#dee3e6', dark: '#8ca2ad' },
  green: { light: '#ffffdd', dark: '#86a666' },
  purple: { light: '#e8dff2', dark: '#8f74a8' },
  grey: { light: '#c9c9c9', dark: '#8a8a8a' },
  wood: { light: '#d9b98a', dark: '#8f5f36', image: '/board/wood.webp' },
  maple: { light: '#e8cfa3', dark: '#b8834f', image: '/board/maple.webp' },
  marble: { light: '#d9d7c4', dark: '#6f8a5e', image: '/board/marble.webp' },
}

/** Colours of the marks on squares. */
const LICHESS = { last: 'rgba(255,203,46,.5)', gold: '#ffcb2e', selected: 'rgba(20,85,30,.5)', premove: 'rgba(20,30,85,.5)', offered: 'rgba(255,226,154,.62)', dest: 'rgba(20,85,30,.5)', over: 'rgba(20,85,30,.38)', light: '255,203,46', strength: 1 }
/** On the yellow and white board they are orange, red and black. Black is never see-through there, because over yellow it turns brown. */
const PRINT: typeof LICHESS = { last: 'rgba(255,146,0,.45)', gold: 'rgba(226,59,42,.6)', selected: 'rgba(226,59,42,.5)', premove: 'rgba(226,59,42,.42)', offered: 'rgba(255,146,0,.22)', dest: 'rgba(23,20,15,.8)', over: 'rgba(226,59,42,.34)', light: '226,59,42', strength: .5 }
export const markColors = (board: BoardTheme) => (board === 'yellow' ? PRINT : LICHESS)

const LETTER: Record<Role, string> = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' }
export const pieceUrl = (set: PieceSet, color: Color, role: Role) => `${import.meta.env.BASE_URL}piece/${set}/${color[0]}${LETTER[role]}.svg`

const images = new Map<string, Promise<HTMLImageElement>>()
export function loadImage(url: string) {
  let pending = images.get(url)
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const image = new Image()
      let tries = 0
      image.onload = () => resolve(image)
      // A dropped connection often comes back within seconds.
      image.onerror = () => { if (++tries < 6) setTimeout(() => { image.src = url }, 250 * 2 ** tries); else { images.delete(url); reject(new Error(url)) } }
      image.src = url
    })
    images.set(url, pending)
  }
  return pending
}

export type Sprites = Map<string, HTMLCanvasElement>
export const spriteKey = (color: Color, role: Role) => color[0] + LETTER[role]

const COLORS: Color[] = ['white', 'black'], ROLES = Object.keys(LETTER) as Role[]

/** Fetches the pieces ahead of the first board. */
export const fetchPieces = (set: PieceSet) => Promise.all(COLORS.flatMap(color => ROLES.map(role => loadImage(pieceUrl(set, color, role)))))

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

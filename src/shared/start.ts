import type { Variant } from './config'

/** The 960 starting back ranks by number; 518 is the standard one. */
export function backRank(number: number): string {
  const row: string[] = Array(8).fill('')
  const empty = () => row.flatMap((piece, i) => (piece ? [] : [i]))
  let n = number
  row[(n % 4) * 2 + 1] = 'B'; n = Math.floor(n / 4)
  row[(n % 4) * 2] = 'B'; n = Math.floor(n / 4)
  row[empty()[n % 6]] = 'Q'; n = Math.floor(n / 6)
  const pairs = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]]
  const free = empty()
  for (const i of pairs[n]) row[free[i]] = 'N'
  const [a, king, h] = empty()
  row[a] = 'R'; row[king] = 'K'; row[h] = 'R'
  return row.join('')
}

const CLASSIC = 518
const rooks = (rank: string) => [...rank].flatMap((piece, i) => (piece === 'R' ? ['ABCDEFGH'[i]] : [])).reverse().join('')

/** Where a board starts: the number of each side's back rank, and whether the kings may castle. */
export interface Opening { white: number; black: number; castling: boolean }

export function startFen({ white, black, castling }: Opening = { white: CLASSIC, black: CLASSIC, castling: true }): string {
  const ours = backRank(white), theirs = backRank(black), classic = white === CLASSIC && black === CLASSIC
  const rights = !castling ? '-' : classic ? 'KQkq' : rooks(ours) + rooks(theirs).toLowerCase()
  return `${theirs.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${ours}[] w ${rights} - 0 1`
}

/** Picks the start of a match. It is the same on every board. */
export function openingFor(variant: Variant, random: () => number): Opening {
  const any = () => Math.floor(random() * 960), white = variant === 'chess960' || variant === 'double960' ? any() : CLASSIC
  return { white, black: variant === 'double960' ? any() : white, castling: variant !== 'nocastle' }
}

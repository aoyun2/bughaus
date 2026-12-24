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

export function startFen(number = 518): string {
  const rank = backRank(number), files = [...rank].flatMap((piece, i) => (piece === 'R' ? ['ABCDEFGH'[i]] : []))
  const castling = number === 518 ? 'KQkq' : files.reverse().join('') + files.join('').toLowerCase()
  return `${rank.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${rank}[] w ${castling} - 0 1`
}

/** The two exclamation marks of the logo. The burst for a brilliant move and its badge use them too. */
export const MARKS = { width: 62, height: 94, weight: 12, dot: 7.5, bars: ['M23 8c-1 17-4 33-8 49', 'M53 6c-2 18-5 35-10 52'], dots: [[11, 82], [38, 83]] } as const

const bars = MARKS.bars.map(bar => new Path2D(bar))
/** Longer than either bar, so a dash of this length covers a whole one. */
const BAR = 56

/**
 * Draws the logo's marks, or only the first of them, `height` tall and centred on a point. `drawn` says how far each
 * has got, from 0 to 1: the bar is drawn from the top down, and then the dot lands.
 */
export function drawMarks(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, color: string, drawn: readonly number[] = [1, 1]) {
  const scale = height / MARKS.height
  ctx.save()
  ctx.translate(x, y); ctx.scale(scale, scale); ctx.translate(drawn.length === 1 ? -17 : -MARKS.width / 2, -MARKS.height / 2)
  ctx.lineCap = 'round'; ctx.lineWidth = MARKS.weight; ctx.strokeStyle = ctx.fillStyle = color
  drawn.forEach((share, i) => {
    if (share <= 0) return
    const bar = Math.min(1, share / .65), dot = Math.max(0, (share - .65) / .35), [dx, dy] = MARKS.dots[i]
    ctx.setLineDash([BAR * bar, BAR * 2]); ctx.stroke(bars[i])
    if (dot > 0) { ctx.beginPath(); ctx.arc(dx, dy, MARKS.dot * (dot + Math.sin(dot * Math.PI) * .7), 0, Math.PI * 2); ctx.fill() }
  })
  ctx.restore()
}

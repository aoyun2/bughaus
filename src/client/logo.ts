/** The two exclamation marks of the logo. The burst for a brilliant move and its badge use them too. */
export const MARKS = { width: 62, height: 94, weight: 12, dot: 7.5, bars: ['M23 8c-1 17-4 33-8 49', 'M53 6c-2 18-5 35-10 52'], dots: [[11, 82], [38, 83]] } as const

const bars = MARKS.bars.map(bar => new Path2D(bar)), dots = MARKS.dots.map(([x, y]) => { const dot = new Path2D(); dot.arc(x, y, MARKS.dot, 0, Math.PI * 2); return dot })

/** Draws one mark, or both when `index` is left out, `height` tall and centred on the point. A mark by itself is centred on its own shape. */
export function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, color: string, index?: 0 | 1, alone = false) {
  const scale = height / MARKS.height
  ctx.save()
  ctx.translate(x, y); ctx.scale(scale, scale); ctx.translate(alone ? -17 : -MARKS.width / 2, -MARKS.height / 2)
  ctx.lineCap = 'round'; ctx.lineWidth = MARKS.weight; ctx.strokeStyle = ctx.fillStyle = color
  for (const i of index === undefined ? [0, 1] : [index]) { ctx.stroke(bars[i]); ctx.fill(dots[i]) }
  ctx.restore()
}

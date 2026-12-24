import type { Stroke } from './doodle'

/** Capitals drawn with the marker, ten units high: their width, and their strokes. Only those that the emotes use. */
const LETTERS: Record<string, [width: number, ...strokes: Stroke[]]> = {
  A: [6.6, '!0,10 3.3,0 6.6,10', '1.5,6.7 5.2,6.5'],
  E: [5.6, '!5.6,.1 .2,.2 .1,9.8 5.8,9.7', '.4,4.9 4.7,4.8'],
  G: [6.4, '5.9,1.6 3.2,-.1 .3,3.8 1.3,9 4.7,9.6 6.3,7.2 6.2,5.2', '3.6,5.3 6.4,5.2'],
  H: [6, '0,.1 .2,10', '6,0 5.9,10', '.2,5 5.9,4.8'],
  I: [.4, '.1,0 .2,10'],
  K: [5.8, '.1,0 .1,10', '!5.6,.1 .4,5.3 5.9,9.9'],
  L: [5, '!0,0 .2,9.8 5.2,9.6'],
  N: [6.2, '!0,10 .2,.1 6,9.9 6.2,0'],
  O: [6.8, '3.3,0 .3,3 .6,8 3.6,10 6.5,7.6 6.3,2.5 3,.1'],
  S: [5.4, '5.3,1.5 3,0 .4,1.7 1.2,4.3 4.5,5.5 5.4,8.2 2.8,10 .1,8.6'],
  U: [6, '0,0 .3,7 3,10 5.7,7 6,0'],
  W: [9, '!0,0 2.2,10 4.5,3.2 6.9,10 9,0'],
  Z: [6, '!.1,.1 6,0 .1,9.9 6.2,9.8'],
  6: [7, '5.8,-.2 2.4,2.4 .1,6.6 1.8,10.2 5.4,10.2 7,7.4 5.2,4.8 2.2,5 .5,7'],
  7: [6, '!0,.2 6,0 2.2,10'],
  '?': [5.6, '.1,2.4 2.7,-.1 5.5,2.3 3,5 2.8,6.6', '2.7,9.7 2.9,9.9'],
}

const shift = (stroke: Stroke, by: number): Stroke => stroke.replace(/(-?[\d.]+),/g, (_, x) => `${(Number(x) + by).toFixed(2)},`)

/** A word centred on 0, with its top at 0. */
export function word(text: string): Stroke[] {
  const gap = 3.6, across = [...text].reduce((sum, letter) => sum + LETTERS[letter][0] + gap, -gap)
  let x = -across / 2
  return [...text].flatMap(letter => {
    const [width, ...strokes] = LETTERS[letter], at = x
    x += width + gap
    return strokes.map(stroke => shift(stroke, at))
  })
}

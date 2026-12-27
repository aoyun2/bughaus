import { signal } from '@preact/signals'
import { fetchPieces, loadImage } from '../board/theme'
import { fetchCrayon } from './crayon'
import { settings } from '../settings'

const DRAWINGS = Object.values(import.meta.glob<string>(['./*.webp', './crayon/crown*.webp'], { eager: true, query: '?url', import: 'default' }))
/** A screen does not wait longer than this for its art, in ms. */
const PATIENCE = 6000

/** Whether everything a screen is drawn with has arrived. Until then a screen would appear one part at a time. */
export const ready = signal(false)

export async function fetchArt() {
  const drawing = async (url: string) => (await loadImage(url)).decode()
  const all = Promise.allSettled([...DRAWINGS.map(drawing), fetchCrayon(), fetchPieces(settings.value.pieces), ...['400 20px "Bughaus Ink"', '600 16px "Archivo Variable"'].map(font => document.fonts.load(font))])
  await Promise.race([all, new Promise(done => setTimeout(done, PATIENCE))])
  ready.value = true
}

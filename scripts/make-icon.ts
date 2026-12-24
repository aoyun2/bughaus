/** Writes public/icon.svg: the knight of the characters, on the yellow of the table. Run it with `npx esbuild --bundle --platform=node scripts/make-icon.ts | node`, then turn it into the two PNG files. */
import { readFileSync, writeFileSync } from 'node:fs'
import { mark } from '../src/client/ui/doodle'

const horse = readFileSync('public/character/bN.svg', 'utf8').replace(/^<svg[^>]*>|<\/svg>$/g, '')
// Close up, because a tab shows it 16 px wide. The nostril is left out.
const mouth = mark('8.6,28 11,29 14,28.2 17,25.4', 0, 2.6)
writeFileSync('public/icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><clipPath id="tile"><rect width="64" height="64" rx="14"/></clipPath><g clip-path="url(#tile)"><path d="M0 0h64v64H0z" fill="#ffcb2e"/><g transform="translate(-5 -13) scale(2.15)">${horse.replace(/<path fill="#ececec" stroke="#ececec"[^>]*\/>/, '')}<circle cx="17.2" cy="16" r="4" fill="#fff"/><circle cx="16.2" cy="16.6" r="1.7"/><path d="${mouth}" fill="#fff"/></g></g></svg>\n`)

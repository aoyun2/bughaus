/**
 * Opens every screen at many window sizes and fails on layout faults: anything cut off, covered,
 * overlapping, too small to tap or with clipped text. Usage: node scripts/audit-layout.mjs [url] [screenshot folder]
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:8787', folder = process.argv[3]
if (folder) mkdirSync(folder, { recursive: true })
const SIZES = [
  ['se', 320, 568, true], ['mini', 375, 550, true], ['iphone', 390, 664, true], ['tall', 390, 844, true], ['max', 430, 932, true], ['android', 360, 740, true],
  ['landscape', 750, 342, true], ['tablet', 820, 1180, true], ['tablet-wide', 1180, 820, true], ['laptop', 1280, 720, false], ['desk', 1440, 900, false], ['big', 1920, 1080, false],
]

/** Runs in the page. Returns descriptions of faults. */
function inspect() {
  const faults = [], W = innerWidth, H = innerHeight
  const name = e => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ')[0]} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 26)}"`
  const shown = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && s.clipPath !== 'inset(50%)' && r.width > 0 && r.height > 0 && !e.closest('[hidden]') }
  const scroller = e => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null }
  const inView = e => { const s = scroller(e); if (!s) return true; const a = e.getBoundingClientRect(), b = s.getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1 }
  const front = document.querySelector('.sheet-backdrop') ?? document
  const controls = [...front.querySelectorAll('button, input, [role=button]')].filter(e => shown(e) && !e.closest('.quick'))
  for (const e of controls) {
    const r = e.getBoundingClientRect(), slot = e.matches('.slot')
    if (r.left < -1 || r.right > W + 1) faults.push(`off the side: ${name(e)}`)
    if (!scroller(e) && (r.top < -1 || r.bottom > H + 1)) faults.push(`off the page: ${name(e)}`)
    if (!slot && !e.closest('.asks, .colour, .feed, .cells, .emote-grid, .plate, .bar[data-upright=true]') && (e.offsetHeight < 43 || e.offsetWidth < 40)) faults.push(`small ${e.offsetWidth}x${e.offsetHeight}: ${name(e)}`)
    if (inView(e) && !e.disabled && !(document.querySelector('.shade') && !e.closest('.bar'))) {
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (hit && !(hit === e || e.contains(hit) || hit.contains(e) || hit.closest('label')?.contains(e) || hit.closest('.result, .promotion, .options, .setup, .bubble'))) faults.push(`covered by ${name(hit)}: ${name(e)}`)
    }
  }
  for (const e of front.querySelectorAll('button, h1, h2, h3, b, small, span, p, output, bdi, strong')) {
    if (!shown(e) || !e.textContent.trim() || e.children.length || getComputedStyle(e).textOverflow === 'ellipsis' || e.matches('bdi, h2, .asks h3, .setup-rules small')) continue
    const s = getComputedStyle(e)
    if (e.scrollWidth > e.clientWidth + 2 && s.display !== 'inline' && !e.matches('.colour') && !/cells/.test(e.parentElement.className)) faults.push(`text clipped: ${name(e)}`)
  }
  for (const bar of front.querySelectorAll('.bar[data-upright=true]')) if (shown(bar) && bar.scrollHeight > bar.clientHeight + 1) faults.push(`buttons run over by ${bar.scrollHeight - bar.clientHeight}px: ${name(bar)}`)
  // Boards must be whole, and nothing may sit on them except what is meant to.
  const box = e => e.getBoundingClientRect()
  const faces = [...document.querySelectorAll('.room .station')].filter(shown), stations = faces.map(box)
  stations.forEach((r, i) => {
    if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) faults.push(`board ${i + 1} cut off: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`)
  })
  const cross = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3
  for (const e of front.querySelectorAll('.fits')) if (shown(e) && e.scrollWidth > e.clientWidth + 1) faults.push(`cut off: ${name(e)}`)
  const texts = [...document.querySelectorAll('.face:not(.time-bar) :is(.who, .time), .reserve, .bar, .docked:not(:has(.side-talk))')].filter(shown)
  if (!document.querySelector('.sheet-backdrop, .result')) texts.forEach((a, i) => {
    // The panel's contents share its tilt; the layout tests check them in its plane.
    if (!a.closest('[data-panel^=back]')) stations.forEach((r, n) => { if (cross(box(a), r)) faults.push(`on board ${n + 1}: ${name(a)}`) })
    for (const b of texts.slice(i + 1)) {
      if (a.closest('[data-lean]') && b.closest('[data-lean]')) continue
      if (cross(box(a), box(b)) && !a.contains(b) && !b.contains(a)) faults.push(`overlap: ${name(a)} and ${name(b)}`)
    }
  })
  // Everything fits in the window. Only lists that grow without end scroll: messages, moves and rooms.
  for (const e of [document.scrollingElement, ...document.querySelectorAll('body *')]) {
    if (e !== document.scrollingElement && (!shown(e) || !/auto|scroll/.test(getComputedStyle(e).overflowY) || e.matches('.feed, .cells, .chat-lines, .lobby-list, :has(>.crowd)'))) continue
    if (e.scrollHeight > e.clientHeight + 2) faults.push(`scrolls ${e.scrollHeight - e.clientHeight}px: ${name(e).slice(0, 40)}`)
  }
  if (document.documentElement.scrollWidth > W + 1) faults.push('page scrolls sideways')
  return [...new Set(faults)]
}

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
let total = 0
async function check(page, label) {
  const faults = await page.evaluate(inspect)
  if (folder) await page.screenshot({ path: `${folder}/${label}.png` })
  total += faults.length
  for (const fault of faults) console.log(`${label}: ${fault}`)
}
/** `TEAMS=3` checks games on three boards. */
const three = process.env.TEAMS === '3'
const only = process.env.SIZE ? process.env.SIZE.split(',') : null
if (only?.some(size => !SIZES.some(s => s[0] === size))) throw new Error(`Unknown size in ${only}`)
await Promise.all([0, 1].map(async lane => {
  for (const [size, width, height, touch] of SIZES.filter(s => !only || only.includes(s[0])).filter((_, i) => i % 2 === lane)) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch })
    const page = await context.newPage(), button = (text, exact = true) => page.getByRole('button', { name: text, exact })
    page.on('pageerror', e => { total++; console.log(`${size}: script error: ${e.message}`) })
    const look = async (name, wait = 300) => { await page.waitForTimeout(wait); await check(page, `${size}-${name}`) }
    const close = async () => { await button('Close').click(); await page.locator('.sheet-backdrop').waitFor({ state: 'detached' }) }
    const tabs = async screen => { for (const tab of ['Variant', 'Pieces', 'Winning', 'Room']) { await page.getByRole('tab', { name: tab }).click(); await look(`${screen}-${tab.toLowerCase()}`, 150) } }
    await page.goto(base); await look('player', 1300); await page.getByRole('textbox', { name: 'Your name' }).fill('Wolfeschlegelst'); await button('Next eyes').click(); await button('Next').click(); await look('home', 700)
    await button('Your piece').click(); await look('player-again'); await button('Create an account').click(); await look('account', 400); await close(); await button('Back').click(); await button('Your piece').click(); await button('Save').click()
    if (await button('Public rooms', false).count()) { await button('Public rooms', false).click(); await look('public'); await close() }
    await button('Your games').click(); await look('games', 500); await close()
    await button('Settings').click(); await look('settings')
    for (const tab of ['Pieces', 'Game', 'Effects']) { await page.getByRole('tab', { name: tab }).click(); await look(`settings-${tab.split(' ')[0].toLowerCase()}`) }
    await close()
    await page.locator('.pairing button:visible').first().click(); await look('waiting', 900); await button('Leave').click(); await page.waitForTimeout(400)
    if (three) { await page.getByRole('radio', { name: '3v3' }).click(); await page.locator('.pairing button:visible').first().click(); await look('waiting-3v3', 900); await button('How 3v3 works').click(); await look('waiting-how'); await close(); await button('Leave').click(); await page.waitForTimeout(400) }
    await button('Play with friends').click(); await page.waitForSelector('.lobby')
    await look('room', 700)
    // Four more people, one of them without a seat, join over plain connections.
    const code = new URL(page.url()).pathname.slice(1), others = []
    for (const name of ['Maximilianus', 'Bo', 'Cassiopeia12', 'Dee', ...three ? ['Ezekiel', 'Fay'] : []]) {
      const socket = new WebSocket(`${base.replace('http', 'ws')}/api/rooms/${code}`)
      others.push(socket)
      await new Promise(done => { socket.onopen = done })
      socket.onmessage = ({ data }) => { if (JSON.parse(data).t === 'hey') socket.send('{"t":"here"}') }
      socket.send(JSON.stringify({ t: 'hello', key: crypto.randomUUID(), name, face: Math.floor(Math.random() * 160000) }))
      await page.waitForTimeout(120)
    }
    await look('room-full')
    await button('Emotes').click(); await look('room-emotes'); await button('Emotes').click()
    await button('Options for', false).first().click(); await look('person'); await button('Move to another seat').click(); await look('move'); await button('Cancel').click()
    await button('Change your piece').click(); await look('player-sheet'); await close()
    await page.locator('.setup-rules').click(); await look('rules'); await tabs('rules'); await close()
    for (const socket of others) socket.send('{"t":"ready","ready":true}')
    await look('lobby-ready', 300); await button('Ready').click(); await look('countdown', 700); await look('play', 4300)
    if (await button('Spectators', false).count()) { await button('Spectators', false).first().click(); await look('spectators'); await close() }
    if (await button('Chat').count()) { await button('Chat').click(); await look('chat'); await close() }
    if (await button('Emotes').count()) { await button('Emotes').first().click(); await look('emotes'); await button('Emotes').first().click() }
    if (await button('Quick messages').count()) { await button('Quick messages').click(); await look('calls'); await button('Quick messages').click() }
    const swap = () => page.locator('.station:not([data-front])').first().click(); await swap(); await look('swapped', 900); await swap(); await page.waitForTimeout(900)
    await button('Resign').click(); await button('Resign?').click(); await look('result', 3600)
    for (const socket of others) socket.close()
    const visitor = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch }), link = await visitor.newPage()
    await link.goto(`${base}/${code}`); await link.waitForSelector('.arrive'); await link.waitForTimeout(500); await check(link, `${size}-arrive`); await visitor.close()
    await context.close()
  }
}))
await browser.close()
console.log(total ? `${total} faults` : 'No faults')
process.exit(total ? 1 : 0)

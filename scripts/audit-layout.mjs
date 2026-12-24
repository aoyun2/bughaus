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
    if (!slot && !e.closest('.asks, .feed, .swatches, .cells, .logo, .emotes') && (r.height < 43 || r.width < 40)) faults.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(e)}`)
    if (inView(e) && !e.disabled && !(document.querySelector('.shade') && !e.closest('.bar'))) {
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (hit && !(hit === e || e.contains(hit) || hit.contains(e) || hit.closest('label')?.contains(e) || hit.closest('.pop, .result, .promotion'))) faults.push(`covered by ${name(hit)}: ${name(e)}`)
    }
  }
  for (const e of front.querySelectorAll('button, h1, h2, h3, b, small, span, p, output, bdi, strong')) {
    if (!shown(e) || !e.textContent.trim() || e.children.length || e.matches('bdi, .me, h2, .watching, .seat small')) continue
    const s = getComputedStyle(e)
    if (e.scrollWidth > e.clientWidth + 2 && s.display !== 'inline' && !/cells/.test(e.parentElement.className)) faults.push(`text clipped: ${name(e)}`)
  }
  // Boards must be whole, and nothing may sit on them except what is meant to.
  const box = e => e.getBoundingClientRect()
  const faces = [...document.querySelectorAll('.room .station')].filter(shown), stations = faces.map(box)
  stations.forEach((r, i) => {
    if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) faults.push(`board ${i + 1} cut off: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`)
  })
  const cross = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3
  const texts = [...document.querySelectorAll('.who, .clock, .reserve, .bar, .docked:not(:has(.side-talk))')].filter(shown)
  if (!document.querySelector('.sheet-backdrop, .result')) texts.forEach((a, i) => {
    // The panel's contents share its tilt; the layout tests check them in its plane.
    if (!a.closest('[data-panel^=back]')) stations.forEach((r, n) => { if (cross(box(a), r)) faults.push(`on board ${n + 1}: ${name(a)}`) })
    for (const b of texts.slice(i + 1)) {
      if (a.closest('[data-lean]') && b.closest('[data-lean]')) continue
      if (cross(box(a), box(b)) && !a.contains(b) && !b.contains(a)) faults.push(`overlap: ${name(a)} and ${name(b)}`)
    }
  })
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
const only = process.env.SIZE?.split(',')
await Promise.all([0, 1].map(async lane => {
  for (const [size, width, height, touch] of SIZES.filter(s => !only || only.includes(s[0])).filter((_, i) => i % 2 === lane)) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch })
    await context.addInitScript(() => { if (!localStorage.getItem('bughaus.name')) localStorage.setItem('bughaus.name', '"Wolfeschlegelst"') })
    const page = await context.newPage(), button = (text, exact = true) => page.getByRole('button', { name: text, exact })
    page.on('pageerror', e => { total++; console.log(`${size}: script error: ${e.message}`) })
    await page.goto(base); await page.waitForTimeout(1300)
    await check(page, `${size}-home`)
    const close = async () => { await button('Close').click(); await page.waitForTimeout(80) }
    await button('Settings').click(); await page.waitForTimeout(300); await check(page, `${size}-settings`); await close()
    await button('Join a room').click(); await page.waitForTimeout(300); await check(page, `${size}-join`); await close()
    await button('Create a room').click(); await page.waitForTimeout(300); await check(page, `${size}-create`)
    await check(page, `${size}-create`); await button('Create').click(); await page.waitForSelector('.seat')
    await page.waitForTimeout(300); await check(page, `${size}-room`)
    for (let i = 0; i < 3; i++) { await page.locator('.seat[data-free=true] .icon-button').first().click(); await page.waitForTimeout(160) }
    await check(page, `${size}-room-full`)
    await page.locator('.seat .icon-button').nth(1).click(); await page.waitForTimeout(300); await check(page, `${size}-seat`); await close()
    await page.locator('.clock-row').click(); await page.waitForTimeout(300); await check(page, `${size}-rules`); await close()
    await button('Start').click(); await page.waitForTimeout(5200); await check(page, `${size}-play`)
    if (await button('Chat').count()) { await button('Chat').click(); await page.waitForTimeout(300); await check(page, `${size}-chat`); await close() }
    for (const menu of ['Menu']) { await button(menu).click(); await page.waitForTimeout(220); await check(page, `${size}-${menu.toLowerCase()}`); await page.locator('.shade').click({ position: { x: 5, y: 5 } }) }
    const swap = () => page.locator('.station:not([data-front])').click(); await swap(); await page.waitForTimeout(1300); await check(page, `${size}-swapped`); await swap(); await page.waitForTimeout(1200)
    await button('Resign').click(); await button('Resign?').click(); await page.waitForTimeout(3600); await check(page, `${size}-result`)
    await context.close()
  }
}))
await browser.close()
console.log(total ? `${total} faults` : 'No faults')
process.exit(total ? 1 : 0)

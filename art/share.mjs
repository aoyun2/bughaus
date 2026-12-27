/* Makes public/share.png, which shows where a link to the site is posted. Run `node art/share.mjs` from the top of the repository. Set CHROME to the path of a browser if Playwright has none. */
import { build } from 'esbuild'
import { chromium } from 'playwright'

const { outputFiles } = await build({ entryPoints: ['art/share.tsx'], bundle: true, write: false, outdir: 'out', format: 'esm', jsx: 'automatic', jsxImportSource: 'preact', loader: { '.webp': 'dataurl' }, define: { 'import.meta.env.BASE_URL': '"/"' } })
const { outputFiles: styles } = await build({ entryPoints: ['src/client/styles/base.css', 'src/client/styles/home.css', 'node_modules/@fontsource-variable/archivo/wdth.css'], bundle: true, write: false, outdir: 'out', loader: { '.webp': 'dataurl', '.woff2': 'dataurl' } })
const browser = await chromium.launch({ executablePath: process.env.CHROME }), page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.setContent(`<style>${styles.map(file => file.text).join('')}
  body{overflow:hidden;background:var(--table)}*{animation:none!important}main{padding:44px 64px}
  h1{display:flex;font-size:172px;letter-spacing:-.035em;line-height:1}em{display:flex;font-style:normal;color:var(--red)}
  p{margin:14px 0 0 8px;font-size:47px;font-weight:700;letter-spacing:-.02em}
  main div{position:absolute;inset:auto 44px 18px;display:flex;gap:14px}main div>*{flex:1;min-width:0}
</style>`)
await page.addScriptTag({ content: outputFiles[0].text, type: 'module' })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(500)
await page.screenshot({ path: 'public/share.png' })
await browser.close()

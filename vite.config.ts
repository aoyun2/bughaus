import { defineConfig } from 'vite'

const builtAt = Date.now()

export default defineConfig({
  define: { __BUILT_AT__: builtAt },
  // An open page compares this file with its own `__BUILT_AT__` to find out about an update.
  plugins: [{ name: 'version', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: String(builtAt) }) } }],
  base: process.env.BASE_PATH ?? '/',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  worker: { format: 'es' },
  build: { target: 'es2022', rollupOptions: { input: ['index.html', 'rules.html'] } },
  // `npm run dev` serves the client here and the rooms from `wrangler dev`.
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true }, '/account': { target: 'http://localhost:8787' } } },
})

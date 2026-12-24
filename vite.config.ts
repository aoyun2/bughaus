import { defineConfig } from 'vite'

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  worker: { format: 'es' },
  build: { target: 'es2022', rollupOptions: { input: ['index.html', 'rules.html'] } },
  // `npm run dev` serves the client here and the rooms from `wrangler dev`.
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true } } },
})

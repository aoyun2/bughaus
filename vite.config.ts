import preact from '@preact/preset-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [preact()],
  worker: { format: 'es' },
  build: { target: 'es2022' },
  // `npm run dev` serves the client here and the rooms from `wrangler dev`.
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true } } },
})

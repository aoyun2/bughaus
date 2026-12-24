/// <reference lib="webworker" />
import type { Line } from './grade'

export interface SearchRequest { id: number; fen: string; chess960: boolean; nodes: number; lines: number; fresh: boolean }
export type SearchReply = { id: number; lines: Line[] } | { failed: true }

interface EngineModule { ccall(name: string, returns: string | null, types: string[], values: unknown[]): string }

const HASH_MB = 8

async function load(): Promise<EngineModule> {
  const base = `${import.meta.env.BASE_URL}engine/`
  const { default: create } = await import(/* @vite-ignore */ new URL(`${base}fairy.js`, self.location.href).href)
  const engine: EngineModule = await create()
  engine.ccall('engine_init', null, ['number'], [HASH_MB])
  return engine
}

const engine = load()
engine.catch(() => postMessage({ failed: true } satisfies SearchReply))

function parse(text: string): Line[] {
  return text.trim().split('\n').filter(Boolean).map(line => {
    const [kind, value, , move] = line.split(' ')
    return { move, score: kind === 'mate' ? { mate: Number(value) } : { cp: Number(value) } }
  })
}

addEventListener('message', async ({ data }: MessageEvent<SearchRequest>) => {
  const ready = await engine
  const text = ready.ccall('engine_search', 'string', ['string', 'number', 'number', 'number', 'number'],
    [data.fen, Number(data.chess960), data.nodes, data.lines, Number(data.fresh)])
  postMessage({ id: data.id, lines: parse(text) } satisfies SearchReply)
})

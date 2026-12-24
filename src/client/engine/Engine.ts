import type { Line } from './grade'
import type { SearchReply, SearchRequest } from './worker'

/** A Fairy-Stockfish worker. Searches run one at a time in the order asked. It loads on first use. */
export class Engine {
  private worker: Worker | null = null
  private waiting = new Map<number, (lines: Line[]) => void>()
  private next = 1
  failed = false

  get busy() { return this.waiting.size }

  /** Resolves to the best lines, or to none when the engine cannot run here. */
  search(request: Omit<SearchRequest, 'id'>): Promise<Line[]> {
    if (this.failed) return Promise.resolve([])
    this.worker ??= this.start()
    return new Promise(resolve => {
      const id = this.next++
      this.waiting.set(id, resolve)
      this.worker!.postMessage({ id, ...request } satisfies SearchRequest)
    })
  }

  stop() {
    this.worker?.terminate()
    this.worker = null
    for (const resolve of this.waiting.values()) resolve([])
    this.waiting.clear()
  }

  private start() {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    const fail = () => { this.failed = true; this.stop() }
    worker.onerror = fail
    worker.onmessage = ({ data }: MessageEvent<SearchReply>) => {
      if ('failed' in data) return fail()
      this.waiting.get(data.id)?.(data.lines)
      this.waiting.delete(data.id)
    }
    return worker
  }
}

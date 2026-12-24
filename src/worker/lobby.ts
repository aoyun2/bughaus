import { DurableObject } from 'cloudflare:workers'
import type { ListedRoom } from '../shared/protocol'
import type { Env } from './env'

/** Rows that rooms have not refreshed for this long are dropped. */
const STALE = 3 * 60 * 60_000

/** The public room list. Rooms report their own rows; players read them. */
export class LobbyObject extends DurableObject<Env> {
  private rooms = new Map<string, { row: ListedRoom; at: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => { this.rooms = await ctx.storage.list({}) })
  }

  async update(code: string, row: ListedRoom | null) {
    if (row) {
      const entry = { row, at: Date.now() }
      this.rooms.set(code, entry)
      void this.ctx.storage.put(code, entry)
    } else if (this.rooms.delete(code)) void this.ctx.storage.delete(code)
  }

  /** Rooms with a free seat first, then games to watch. */
  async rows(): Promise<ListedRoom[]> {
    const now = Date.now()
    for (const [code, { at }] of this.rooms) if (now - at > STALE) await this.update(code, null)
    return [...this.rooms.values()].map(r => r.row).sort((a, b) => Number(a.playing) - Number(b.playing) || b.seated - a.seated).slice(0, 40)
  }

  /** The fullest open room with this clock and the usual rules that still has a seat. */
  async quick(time: number, increment: number): Promise<string | null> {
    return (await this.rows()).find(r => !r.playing && r.seated < 4 && r.time === time && r.increment === increment && !r.custom)?.code ?? null
  }
}

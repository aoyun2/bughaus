import { DEFAULT_CONFIG, patchConfig } from '../shared/config'
import { isCode, makeCode } from '../shared/protocol'
import type { RoomOptions } from '../shared/room'
import type { Env } from './env'

export { LobbyObject } from './lobby'
export { RoomObject } from './room'

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })

/** API and WebSockets. Everything else is the static site, served before this code runs. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url), [, , resource, code] = url.pathname.split('/')
    const lobby = env.LOBBY.getByName('main')

    if (resource === 'rooms' && request.method === 'GET' && !code) return json(await lobby.rows())
    if (request.method === 'POST' && (resource === 'rooms' || resource === 'quick')) {
      const body = await request.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
      if (resource === 'rooms') return json({ code: await open(env, { listed: body.listed === true, config: patchConfig(DEFAULT_CONFIG, body.config) }) }, 201)
      // A quick pairing has the usual rules, and a clock the room rules allow.
      const { time, increment } = patchConfig(DEFAULT_CONFIG, { time: body.time, increment: body.increment })
      return json({ code: (await lobby.quick(time, increment)) ?? await open(env, { listed: true, auto: true, config: { time, increment } }) })
    }
    if (resource === 'rooms' && code && isCode(code)) {
      const room = env.ROOM.getByName(code)
      if (request.headers.get('upgrade') !== 'websocket') return json({ exists: await room.exists() })
      if (!sameSite(request, url)) return json({ error: 'origin' }, 403)
      return room.fetch(request)
    }
    return json({ error: 'not found' }, 404)
  },
} satisfies ExportedHandler<Env>

/** Browsers send Origin with a WebSocket; other sites may not open one here. */
const sameSite = (request: Request, url: URL) => {
  const origin = request.headers.get('origin')
  return !origin || new URL(origin).host === url.host
}

async function open(env: Env, options: RoomOptions): Promise<string> {
  for (;;) {
    const code = makeCode()
    if (await env.ROOM.getByName(code).open(code, options)) return code
  }
}

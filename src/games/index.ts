import { DEFAULT_CONFIG, patchConfig } from '../shared/config'
import { networkOf } from '../shared/network'
import { hallOf, isCode } from '../shared/protocol'
import type { Env } from './env'

export { Hall } from './hall'
export { Lobby } from './lobby'

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })

/** The rules of a room take less than this many bytes. */
const BODY_MAX = 2048
/** How many rooms a quick join can ask not to go to. */
const SKIP_MAX = 20

/** Everything under /api: opening and finding rooms, and the WebSockets. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url), [, , resource, code] = url.pathname.split('/')
    const opening = request.method === 'POST', { success } = await env[opening ? 'OPENS' : 'JOINS'].limit({ key: networkOf(request) })
    if (!success) return json({ error: 'too many' }, 429)
    const lobby = env.LOBBY.getByName('lobby'), hall = resource === 'rooms' && code && isCode(code) ? env.HALL.getByName(String(hallOf(code))) : null

    if (request.headers.get('upgrade') === 'websocket') {
      if (!sameSite(request, url)) return json({ error: 'origin' }, 403)
      if (hall) return hall.fetch(request)
      return resource === 'lobby' ? lobby.fetch(request) : json({ error: 'not found' }, 404)
    }
    if (Number(request.headers.get('content-length') ?? 0) > BODY_MAX) return json({ error: 'too large' }, 413)
    if (opening && (resource === 'rooms' || resource === 'quick')) {
      const body = await request.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
      // The clock has to be one the room rules allow.
      const { time, increment, boards } = patchConfig(DEFAULT_CONFIG, { time: body.time, increment: body.increment, boards: body.boards })
      const opened = await (resource === 'quick' ? lobby.quick(time, increment, boards, Array.isArray(body.skip) ? body.skip.filter(code => typeof code === 'string' && isCode(code)).slice(0, SKIP_MAX) : []) : lobby.open({ listed: body.listed === true, config: patchConfig(DEFAULT_CONFIG, body.config) }))
      return opened ? json({ code: opened }, 201) : json({ error: 'full' }, 503)
    }
    if (hall) return json(await hall.find(code))
    return json({ error: 'not found' }, 404)
  },
} satisfies ExportedHandler<Env>

/** Browsers send Origin with a WebSocket; other sites may not open one here. */
const sameSite = (request: Request, url: URL) => {
  const origin = request.headers.get('origin')
  return !origin || origin === url.origin || (URL.canParse(origin) && new URL(origin).host === url.host)
}

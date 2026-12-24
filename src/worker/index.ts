import { DEFAULT_CONFIG, patchConfig } from '../shared/config'
import { isCode } from '../shared/protocol'
import type { Env } from './env'

export { Hall } from './hall'


/** API and WebSockets. Everything else is the static site, served before this code runs. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url), [, , resource, code] = url.pathname.split('/')
    const hall = env.HALL.getByName('main')
    const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'access-control-allow-origin': env.SITE } })

    if (request.headers.get('upgrade') === 'websocket') {
      if (!isOurs(request.headers.get('origin'), url, env.SITE)) return json({ error: 'origin' }, 403)
      return resource === 'lobby' || (resource === 'rooms' && code && isCode(code)) ? hall.fetch(request) : json({ error: 'not found' }, 404)
    }
    if (request.method === 'POST' && (resource === 'rooms' || resource === 'quick')) {
      const body = await request.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
      if (resource === 'rooms') return json({ code: await hall.open({ listed: body.listed === true, config: patchConfig(DEFAULT_CONFIG, body.config) }) }, 201)
      // A quick pairing has the usual rules, and a clock the room rules allow.
      const { time, increment } = patchConfig(DEFAULT_CONFIG, { time: body.time, increment: body.increment })
      return json({ code: await hall.quick(time, increment) })
    }
    if (resource === 'rooms' && code && isCode(code)) return json({ exists: await hall.exists(code) })
    return json({ error: 'not found' }, 404)
  },
} satisfies ExportedHandler<Env>

/** Browsers send Origin with a WebSocket. Only the site itself may open one here. */
const isOurs = (origin: string | null, url: URL, site: string) => !origin || origin === site || (URL.canParse(origin) && new URL(origin).host === url.host)

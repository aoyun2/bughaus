import { DEFAULT_CONFIG, patchConfig } from '../shared/config'
import { hallOf, isCode, SITE_VERSION } from '../shared/protocol'
import type { Env } from './env'
import { roomPage } from './page'

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })

/** The rules of a room take less than this many bytes. */
const BODY_MAX = 2048

/** API, WebSockets and the pages of rooms. The rest of the site is static and is served before this code runs. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url), [, first, resource, code] = url.pathname.split('/')
    if (first !== 'api') return page(request, env, url)
    const opening = request.method === 'POST', { success } = await env[opening ? 'OPENS' : 'JOINS'].limit({ key: networkOf(request) })
    if (!success) return json({ error: 'too many' }, 429)
    const lobby = env.LOBBY.getByName('lobby'), hall = resource === 'rooms' && code && isCode(code) ? env.HALL.getByName(String(hallOf(code))) : null

    if (request.headers.get('upgrade') === 'websocket') {
      if (!sameSite(request, url)) return json({ error: 'origin' }, 403)
      const server = hall ?? (resource === 'lobby' ? lobby : null), headers = new Headers(request.headers)
      headers.set(SITE_VERSION, env.VERSION?.timestamp ?? '')
      return server ? server.fetch(new Request(request, { headers })) : json({ error: 'not found' }, 404)
    }
    if (Number(request.headers.get('content-length') ?? 0) > BODY_MAX) return json({ error: 'too large' }, 413)
    if (opening && (resource === 'rooms' || resource === 'quick')) {
      const body = await request.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
      // A quick join has the usual rules, and a clock the room rules allow.
      const { time, increment, boards } = patchConfig(DEFAULT_CONFIG, { time: body.time, increment: body.increment, boards: body.boards })
      const opened = await (resource === 'quick' ? lobby.quick(time, increment, boards) : lobby.open({ listed: body.listed === true, config: patchConfig(DEFAULT_CONFIG, body.config) }))
      return opened ? json({ code: opened }, 201) : json({ error: 'full' }, 503)
    }
    if (hall) return json({ exists: await hall.exists(code) })
    return json({ error: 'not found' }, 404)
  },
} satisfies ExportedHandler<Env>

/** The page at any other address. It is the same document for all of them, and the browser goes by the address. */
async function page(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method' }, 405)
  const code = url.pathname.slice(1).replace(/\/$/, '').toUpperCase(), home = await env.ASSETS.fetch(new URL('/', url))
  if (!isCode(code)) return new Response(home.body, { status: 404, headers: home.headers })
  // Someone who opens too many of them still gets the page, without a word about the room.
  const { success } = await env.JOINS.limit({ key: networkOf(request) })
  return roomPage(home, success ? await env.HALL.getByName(String(hallOf(code))).card(code).catch(() => null) : null, url)
}

/** Who is asking. A home with IPv6 has a whole block of addresses, which the first four groups identify. */
const networkOf = (request: Request) => {
  const address = request.headers.get('cf-connecting-ip') ?? ''
  return address.includes(':') ? address.split(':').slice(0, 4).join(':') : address
}

/** Browsers send Origin with a WebSocket; other sites may not open one here. */
const sameSite = (request: Request, url: URL) => {
  const origin = request.headers.get('origin')
  return !origin || origin === url.origin || (URL.canParse(origin) && new URL(origin).host === url.host)
}

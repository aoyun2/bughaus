import { networkOf } from '../shared/network'
import { hallOf, isCode } from '../shared/protocol'
import { accounts } from './accounts'
import type { Env } from './env'
import { roomPage } from './page'

/**
 * The pages of rooms, and accounts. The rest of the site is static and is served before this code runs. Browsers reach the API at the games' own Worker, so that nothing
 * about a game depends on this one. Only an address without that route, such as the one on workers.dev, gets the API through here.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) return env.GAMES.fetch(request)
    if (url.pathname !== '/account' && !url.pathname.startsWith('/account/')) return page(request, env, url)
    const { success } = await env.JOINS.limit({ key: networkOf(request) })
    return success ? accounts(request, env, url) : Response.json({ error: 'too many' }, { status: 429 })
  },
} satisfies ExportedHandler<Env>

/** The page at any other address. It is the same document for all of them, and the browser goes by the address. */
async function page(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
  const code = url.pathname.slice(1).replace(/\/$/, '').toUpperCase(), home = await env.ASSETS.fetch(new URL('/', url))
  if (!isCode(code)) return new Response(home.body, { status: 404, headers: home.headers })
  // Someone who opens too many of them still gets the page, without a word about the room.
  const { success } = await env.JOINS.limit({ key: networkOf(request) })
  return roomPage(home, success ? await env.HALL.getByName(String(hallOf(code))).card(code).catch(() => null) : null, url)
}

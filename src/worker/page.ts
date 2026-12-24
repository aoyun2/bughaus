import { clockLabel, type MatchConfig } from '../shared/config'

/** What someone sees of a room in a chat where its link was posted. */
export interface RoomCard { host: string; clock: Pick<MatchConfig, 'time' | 'increment' | 'delay'> }

/** The page at the address of a room, with a title and a description of that room. Search engines are asked to leave it out. */
export function roomPage(page: Response, card: RoomCard | null, url: URL): Response {
  const title = card ? `Join ${card.host}'s bughouse game` : 'Join a bughouse game', about = `${card ? `${clockLabel(card.clock)} on Bughaus. ` : ''}Two teams of two play on two boards. Open the link to pick a seat.`
  const set = (content: string) => ({ element: (element: Element) => { element.setAttribute('content', content) } })
  const changed = new HTMLRewriter()
    .on('title', { element: element => { element.setInnerContent(title) } })
    .on('meta[property="og:title"]', set(title)).on('meta[name="description"],meta[property="og:description"]', set(about)).on('meta[property="og:url"]', set(url.origin + url.pathname))
    .on('link[rel="canonical"],script[type="application/ld+json"]', { element: element => { element.remove() } })
    // The home page is in the document so that it shows at once. It would flash by here.
    .on('#root', { element: element => { element.setInnerContent('') } })
    .on('head', { element: element => { element.append('<meta name="robots" content="noindex" />', { html: true }) } })
    .transform(page)
  const headers = new Headers(changed.headers)
  headers.set('cache-control', 'no-store')
  headers.delete('etag')
  return new Response(changed.body, { status: 200, headers })
}

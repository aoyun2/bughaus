import { clockLabel, VARIANT_NAMES, type MatchConfig, type Variant } from '../shared/config'

/** What someone sees of a room in a chat where its link was posted. */
export interface RoomCard { host: string; boards: MatchConfig['boards']; variant: Variant; clock: Pick<MatchConfig, 'time' | 'increment' | 'delay'> }

/** The page at the address of a room, with a title and a description of that room. Search engines are asked to leave it out. */
export function roomPage(page: Response, card: RoomCard | null, url: URL): Response {
  const title = card ? `Join ${card.host}'s bughouse game` : 'Join a bughouse game', about = `${card ? `The game is ${card.boards === 3 ? '3v3' : '2v2'}${card.variant === 'standard' ? '' : ` ${VARIANT_NAMES[card.variant]}`} with a ${clockLabel(card.clock)} clock. ` : ''}In bughouse chess, the pieces you capture go to your partner.`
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

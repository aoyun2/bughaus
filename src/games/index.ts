export { Hall } from './hall'
export { Lobby } from './lobby'

/** The site's Worker passes on what is meant for the halls and the lobby. Nothing reaches this one from outside. */
export default { fetch: () => new Response(null, { status: 404 }) } satisfies ExportedHandler

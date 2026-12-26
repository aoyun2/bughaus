import type { Hall } from '../games/hall'

export interface Env { ASSETS: Fetcher; GAMES: Fetcher; HALL: DurableObjectNamespace<Hall>; JOINS: RateLimit }

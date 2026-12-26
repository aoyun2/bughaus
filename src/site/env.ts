import type { Hall } from '../games/hall'
import type { Lobby } from '../games/lobby'

export interface Env { ASSETS: Fetcher; HALL: DurableObjectNamespace<Hall>; LOBBY: DurableObjectNamespace<Lobby>; OPENS: RateLimit; JOINS: RateLimit; VERSION?: WorkerVersionMetadata }

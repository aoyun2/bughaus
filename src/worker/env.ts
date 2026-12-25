import type { Hall } from './hall'
import type { Lobby } from './lobby'

export interface Env { ASSETS: Fetcher; HALL: DurableObjectNamespace<Hall>; LOBBY: DurableObjectNamespace<Lobby>; OPENS: RateLimit; JOINS: RateLimit; VERSION?: WorkerVersionMetadata }

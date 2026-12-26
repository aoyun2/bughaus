import type { Hall } from './hall'
import type { Lobby } from './lobby'

export interface Env { HALL: DurableObjectNamespace<Hall>; LOBBY: DurableObjectNamespace<Lobby>; DB: D1Database; OPENS: RateLimit; JOINS: RateLimit; VERSION?: WorkerVersionMetadata }

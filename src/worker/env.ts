import type { LobbyObject } from './lobby'
import type { RoomObject } from './room'

export interface Env {
  ROOM: DurableObjectNamespace<RoomObject>
  LOBBY: DurableObjectNamespace<LobbyObject>
}

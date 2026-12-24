import type { Hall } from './hall'

export interface Env {
  HALL: DurableObjectNamespace<Hall>
  /** The address of the site, which is served separately from this Worker. */
  SITE: string
}

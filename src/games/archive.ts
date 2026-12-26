import { hashOf } from '../shared/account'
import type { GameRecord } from '../shared/record'

/** How soon games that could not be filed are tried again, in ms. */
const AGAIN = 60_000

/**
 * Files finished games in the database. They wait in the hall's own storage until the database has them, so a slow or broken database
 * neither holds up a game nor loses one.
 */
export class Archive {
  private filing = false
  constructor(private storage: DurableObjectStorage, private db: D1Database) {}

  async add(game: GameRecord) {
    const players = await Promise.all(game.players.map(async player => ({ ...player, key: await hashOf(player.key) })))
    await this.storage.put(`game:${crypto.randomUUID()}`, { ...game, players } satisfies GameRecord)
    await this.file()
  }

  async file() {
    if (this.filing) return
    this.filing = true
    try {
      for (let waiting = await this.waiting(); waiting.size; waiting = await this.waiting()) {
        for (const [key, game] of waiting) { await this.insert(key.slice(5), game); await this.storage.delete(key) }
      }
    } catch (error) {
      console.error('Could not file a game', error)
      await this.storage.setAlarm(Date.now() + AGAIN)
    } finally { this.filing = false }
  }

  private waiting() { return this.storage.list<GameRecord>({ prefix: 'game:', limit: 20 }) }

  private insert(id: string, { started, ended, config, opening, winner, reason, moves, players }: GameRecord) {
    // A game that is already there was filed just before the hall stopped.
    return this.db.batch([
      this.db.prepare('INSERT OR IGNORE INTO games (id, started, ended, boards, winner, reason, config, opening, moves) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, started, ended, config.boards, winner, reason, JSON.stringify(config), JSON.stringify(opening), JSON.stringify(moves)),
      ...players.map(({ seat, key, name, face }) => this.db.prepare('INSERT OR IGNORE INTO players (game, seat, key, name, face, ended) VALUES (?, ?, ?, ?, ?, ?)').bind(id, seat, key, name, face, ended)),
    ])
  }
}

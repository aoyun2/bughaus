/** How far apart people in a crowd stand, side by side and one behind the other, as shares of their width. */
export const ACROSS = .7, DEEP = .32
/** How many fit in rows of this many. Every other row has one fewer, so that each looks out between two in front. */
export const holds = (columns: number, rows: number) => rows * columns - Math.floor(rows / 2)
/** How far someone is out of line, from -.08 to .08 of their width. Nobody stands quite in line. */
export const strayOf = (i: number) => ((Math.imul(i + 1, 0x9e3779b1) >>> 0) / 2 ** 32 - .5) * .16

interface Known { id: string }

/** Who has a place in the crowd. Everyone keeps theirs while there are enough for all, and otherwise people take turns. */
export class Standing<P extends Known> {
  /** Who stands in each place. */
  here: P[] = []
  /** Who is on their way out, and from which place. */
  going: { person: P; place: number }[] = []
  /** Those who are in their place already, and do not walk in. */
  private settled = new Set<string>()
  /** Those without a place, whoever has waited longest first. */
  private waiting: P[] = []

  /** Brings the places up to date with who is watching and how many places there are. Those who are here at the start stand in them at once. */
  update(people: P[], many: number, start: boolean) {
    // Without room for a crowd nobody is seen to go.
    if (!many && people.length) { this.here = []; this.going = []; this.settled.clear(); this.waiting = people; return }
    const now = new Map(people.map(person => [person.id, person])), staying: P[] = []
    this.here.forEach((person, place) => {
      const still = now.get(person.id)
      if (still && staying.length < many) staying.push(still)
      else this.going.push({ person: still ?? person, place })
    })
    const taken = new Set([...staying, ...this.going.map(({ person }) => person)].map(({ id }) => id)), before = this.waiting.map(({ id }) => id)
    // When there is room for a crowd again, those who were here all along are simply there.
    const back = start || (this.here.length === 0 && before.length > 0)
    const order = ({ id }: P) => { const place = before.indexOf(id); return place < 0 ? before.length : place }
    this.waiting = people.filter(({ id }) => !taken.has(id)).sort((a, b) => order(a) - order(b))
    this.here = [...staying, ...this.waiting.splice(0, Math.max(0, many - staying.length))]
    if (back) for (const { id } of this.here) if (start || before.includes(id)) this.settled.add(id)
  }

  /** Someone without a place takes that of someone who has one. */
  turn(random = Math.random) {
    const next = this.here.length ? this.waiting.shift() : undefined
    if (!next) return
    const place = Math.floor(random() * this.here.length)
    this.going.push({ person: this.here[place], place })
    this.here = this.here.with(place, next)
  }

  isSettled(id: string) { return this.settled.has(id) }
  settle(id: string) { this.settled.add(id) }
  /** Someone is out of sight. */
  forget(id: string) { this.settled.delete(id); this.going = this.going.filter(({ person }) => person.id !== id) }
}

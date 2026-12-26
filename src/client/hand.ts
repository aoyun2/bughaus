import { computed, effect, signal } from '@preact/signals'
import { BughouseBoard, isDrop, makeSquare, parseSquare, type PocketRole, type Square } from '../shared/board'
import type { MoveRequest } from '../shared/match'
import { boardOf, colorOf, sharerOf } from '../shared/seats'
import { play } from './audio/sound'
import type { Marks } from './board/BoardView'
import { premoveDests, predropSquares } from './board/premove'
import type { Session } from './session'
import { settings } from './settings'

/** What the player has picked up: a piece on their board, or one from their reserve. */
export type Held = { from: Square } | { role: PocketRole }

export interface Choice { from: Square; to: Square; options: { role: PocketRole; donor: Square | null }[] }

const same = (a: Held | null, b: Held | null) => JSON.stringify(a) === JSON.stringify(b)

/** Makes moves, queued moves and promotions from the player's clicks and drags, for the player's own board. */
export class Hand {
  readonly held = signal<Held | null>(null)
  readonly queued = signal<MoveRequest | null>(null)
  readonly choice = signal<Choice | null>(null)

  constructor(private session: Session) {
    // Later, so a queued move is played after the move that allowed it has been shown.
    const later = () => queueMicrotask(() => this.update())
    for (const type of ['move', 'reset', 'begin'] as const) session.on(type, later)
    // Whoever shares this hand sees which piece is about to go.
    let told: PocketRole | null = null
    effect(() => {
      const held = this.held.value, role = held && 'role' in held ? held.role : null
      if (role === told) return
      told = role
      const seat = session.seat.peek()
      if (seat !== null && sharerOf(seat, session.boards) !== null) session.send({ t: 'reach', role })
    })
  }

  private get seat() { return this.session.seat.value }
  private get board() { return this.seat === null ? null : this.session.match?.boards[boardOf(this.seat)] ?? null }

  /** Whether the player may touch their pieces at all right now. */
  get active() {
    const { match } = this.session
    return this.seat !== null && this.session.room.value?.phase === 'playing' && Boolean(match?.isRunning(boardOf(this.seat)))
  }

  get myTurn() { return this.seat !== null && Boolean(this.session.match?.canMove(this.seat, this.session.now())) }

  canHold(held: Held): boolean {
    if (!this.active || !this.board) return false
    if (!this.myTurn && !settings.value.premove) return false
    const color = colorOf(this.seat!)
    return 'from' in held ? this.board.piece(held.from)?.color === color : this.board.reserve(color, held.role) > 0
  }

  hold(held: Held | null) {
    if (same(held, this.held.value)) return
    this.held.value = held
    if (held) play('lift')
  }

  /** Why a dropped piece may not go on a square that only the room's rules forbid, or null. */
  refusal(held: Held, to: Square): string | null {
    const { board, seat } = this
    if (!('role' in held) || !board || seat === null || !this.myTurn) return null
    const rules = this.session.match!.rules(boardOf(seat)), drop = { role: held.role, to }
    if (!board.isLegal(drop, { ...rules, dropCheck: true, dropMate: true, pawnRank: 7 })) return null
    if (!board.isLegal(drop, { ...rules, dropCheck: true, dropMate: true })) return `Pawns can’t be dropped past rank ${rules.pawnRank} in this room`
    return rules.dropCheck ? 'You can’t drop a piece to give checkmate in this room' : 'You can’t drop a piece to give check in this room'
  }

  isHeld(held: Held) { return same(held, this.held.value) }

  /** Where the held piece can go: legal squares on the player's turn, reachable ones when queueing. */
  readonly dests = computed<Square[]>(() => {
    void this.session.version.value
    const held = this.held.value, { board, seat } = this
    if (!held || !board || seat === null) return []
    const rules = this.session.match!.rules(boardOf(seat))
    if (!this.myTurn) return 'from' in held ? premoveDests(board, held.from) : predropSquares(held.role, colorOf(seat), rules.pawnRank)
    if ('role' in held) return board.drops(held.role, rules)
    const dests = board.dests(held.from)
    return this.session.match!.canPromote(seat) ? dests : dests.filter(to => !board.isPromotion(held.from, to))
  })

  /** Puts the held piece on a square. Returns true when that made, queued or began a move. */
  put(to: Square): boolean {
    const held = this.held.value, { board, seat } = this
    if (!held || !board || seat === null || !this.dests.value.includes(to)) return false
    this.held.value = null
    if ('role' in held) return this.commit({ uci: BughouseBoard.formatMove({ role: held.role, to }) })
    if (!board.isPromotion(held.from, to)) return this.commit({ uci: BughouseBoard.formatMove({ from: held.from, to }) })
    const options = this.promotions()
    if (!this.myTurn || settings.value.autoQueen || options.length === 1) return this.promote(held.from, to, options[0])
    this.choice.value = { from: held.from, to, options }
    return true
  }

  private promotions(): Choice['options'] {
    const { match } = this.session
    if (match!.config.promotion === 'free') return (['queen', 'knight', 'rook', 'bishop'] as const).map(role => ({ role, donor: null }))
    const rank = { queen: 0, rook: 1, bishop: 2, knight: 3, pawn: 4 }
    return match!.donors(this.seat!).map(({ role, square }) => ({ role, donor: square })).sort((a, b) => rank[a.role] - rank[b.role])
  }

  choose(option: Choice['options'][number] | null) {
    const choice = this.choice.value
    this.choice.value = null
    if (choice && option) this.promote(choice.from, choice.to, option)
  }

  private promote(from: Square, to: Square, option: Choice['options'][number] | undefined): boolean {
    if (!option) return false
    const donor = option.donor === null ? {} : { donor: makeSquare(option.donor) }
    return this.commit({ uci: BughouseBoard.formatMove({ from, to, promotion: option.role }), ...donor })
  }

  private commit(move: MoveRequest): boolean {
    if (this.myTurn) return this.session.play(move)
    this.queued.value = move
    play('premove')
    return true
  }

  clearQueue() { this.queued.value = null }

  /** Squares of the queued move, for showing it. */
  queuedSquares(): Square[] {
    const uci = this.queued.value?.uci
    if (!uci) return []
    return uci.includes('@') ? [parseSquare(uci.slice(2, 4))!] : [parseSquare(uci.slice(0, 2))!, parseSquare(uci.slice(2, 4))!]
  }

  /** The piece of a queued drop, for showing it where it will be. */
  queuedDrop(): Marks['coming'] {
    const move = this.queued.value && BughouseBoard.parseMove(this.queued.value.uci)
    return move && isDrop(move) ? { square: move.to, color: colorOf(this.seat!), role: move.role } : null
  }

  /** Called after every change: plays the queued move once it is the player's turn, and lets go of what is gone. */
  update() {
    const held = this.held.value
    if (held && !this.canHold(held)) this.held.value = null
    if (!this.active) { this.queued.value = null; this.choice.value = null; return }
    const choice = this.choice.value
    if (choice && (!this.myTurn || !this.board!.dests(choice.from).includes(choice.to))) this.choice.value = null
    const queued = this.queued.value
    if (!queued || !this.myTurn) return
    this.queued.value = null
    this.session.play(this.refreshed(queued))
  }

  /** A queued promotion takes whichever piece the partner's board can spare now. */
  private refreshed(queued: MoveRequest): MoveRequest {
    const move = BughouseBoard.parseMove(queued.uci)
    if (!move || isDrop(move) || !move.promotion || this.session.match!.config.promotion === 'free') return queued
    const [option] = this.promotions()
    return option ? { uci: BughouseBoard.formatMove({ ...move, promotion: option.role }), donor: makeSquare(option.donor!) } : queued
  }

}

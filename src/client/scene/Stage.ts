import { effect } from '@preact/signals'
import type { Color, PocketRole, Square } from '../../shared/board'
import type { MoveEvent } from '../../shared/match'
import { boardOf, boardsFor, colorOf, teamOf, type BoardIndex, type Seat } from '../../shared/seats'
import { play, play as playSound, playGrade } from '../audio/sound'
import { BoardView, type LetGo, NO_MARKS, type Marks } from '../board/BoardView'
import { pieceUrl } from '../board/theme'
import type { Hand, Held } from '../hand'
import type { Session } from '../session'
import { buzz, settings } from '../settings'
import { Camera, cssMatrix, mixSlot, toPanel, toScreen, turned, type Point, type Pose, type Projection, type Slot } from './camera'
import { reasonFor } from '../reason'
import { Effects, type Quad } from './Effects'
import { arrange, centreOf, type Insets, type Layout, type Scene } from './layout'
import { animate, clamp, easeInOut, easeOut, mix } from './ticker'

const SWAP_SECONDS = .5
/** Paths bow apart, as shares of the front board's width, so the boards pass beside each other. */
const BOW = { front: { x: -.3, y: .04 }, back: { x: .36, y: -.05 } }
/** Movement before a press becomes a drag, in px. */
const DRAG_START = { mouse: 3, touch: 7 }

interface Drag { held: Held; pointer: number; start: Point; at: Point; dragging: boolean; wasHeld: boolean; touch: boolean; home: Point; size: number }
/** A board's displacement from rest, on springs: depth in px, and turns in radians. */
interface Sway { z: number; yaw: number; pitch: number }
interface Station { element: HTMLElement; view: BoardView; projection: Projection; offset: Sway; speed: Sway }
const REST: Sway = { z: 0, yaw: 0, pitch: 0 }

/**
 * The 3D scene: every board standing in one perspective, the player's in front and their teammates' behind. It
 * places everything, turns touches into squares, and stages moves, captures and effects. Names, clocks and
 * reserves are ordinary HTML.
 */
export class Stage {
  layout: Layout
  readonly effects = new Effects()
  onLayout: (layout: Layout) => void = () => {}
  /** Called with the reason when a room rule does not allow a drop. */
  onRefuse: (reason: string) => void = () => {}
  private camera = new Camera()
  private stations: Station[]
  /** How many px of a board's element there are to one px of its place. */
  private dense = 1
  private readonly boards: readonly BoardIndex[]
  private dragImage = document.createElement('img')
  private drag: Drag | null = null
  private swap: { started: number; from: Slot[] } | null = null
  private front: BoardIndex
  private pointer: Point = { x: 0, y: 0 }
  private observer: ResizeObserver
  private cleanup: (() => void)[] = []
  private shown = ['', '', '']
  private last: Square[][] = [[], [], []]
  /** Where a brilliant move was played, until the next move on that board. */
  private graded: (Square | null)[] = [null, null, null]
  /** What lies on the plane, as of the last frame. */
  private leaning = new Set<HTMLElement>()
  /** Pieces still flying to a reserve; the reserve shows them on arrival. */
  private inFlight = new Map<string, number>()
  /** Stops a dragged piece on its way back. */
  private stopGlide = () => {}

  constructor(private host: HTMLElement, private session: Session, private hand: Hand | null, private scene: Scene, private quiet = false) {
    this.front = session.focus.value
    this.boards = boardsFor(session.boards)
    this.stations = this.boards.map(board => this.build(board))
    this.dragImage.className = 'drag-piece'
    this.dragImage.alt = ''
    this.dragImage.draggable = false
    this.dragImage.hidden = true
    host.append(this.effects.canvas, this.dragImage)
    this.layout = arrange(scene, host.clientWidth || 1, host.clientHeight || 1, this.insets(), session.boards, session.watching.value)

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(host)
    this.listen()
    this.cleanup.push(
      session.on('move', ({ event, own }) => this.showMove(event, own)),
      session.on('reset', () => this.syncBoards()),
      session.on('start', () => this.deal()),
      session.on('over', () => this.showEnd()),
      session.on('grade', ({ event, grade }) => this.showGrade(event, grade === 'brilliant')),
      effect(() => { this.setFocus(session.focus.value) }),
      effect(() => { if (session.watching.value !== Boolean(this.layout.watch) && this.scene === 'play') this.travel(() => this.resize()) }),
      effect(() => { void settings.value; this.sharpen() }),
      effect(() => { void session.version.value; void hand?.held.value; void hand?.queued.value; void hand?.choice.value; this.updateMarks() }),
      effect(() => { void session.seat.value; void session.room.value?.phase; this.orient() }),
      // The held piece can be taken, or its board can end, in the middle of a drag.
      effect(() => { if (!hand?.held.value && this.drag) this.dropDrag() }),
    )
    this.resize()
    this.syncBoards()
    // Quick join shows the boards only once the game has started, so its start has already been announced.
    this.deal()
  }

  dispose() {
    for (const stop of this.cleanup) stop()
    this.observer.disconnect()
    this.effects.clear()
    for (const { element } of this.stations) element.remove()
    this.effects.canvas.remove(); this.dragImage.remove()
  }

  private build(index: BoardIndex): Station {
    const element = Object.assign(document.createElement('div'), { className: 'station' }), view = new BoardView()
    element.dataset.board = String(index)
    view.canvas.setAttribute('aria-label', `Board ${index + 1}`)
    element.append(view.canvas)
    this.host.append(element)
    return { element, view, projection: [1, 0, 0, 0, 1, 0, 0, 0, 1], offset: { ...REST }, speed: { ...REST } }
  }

  // Placement

  private insets(): Insets {
    const style = getComputedStyle(this.host), read = (side: string) => parseFloat(style.getPropertyValue(`padding-${side}`)) || 0
    return { top: read('top'), right: read('right'), bottom: read('bottom'), left: read('left') }
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host
    if (!width || !height) return
    this.dropDrag(); this.effects.clear()
    this.layout = arrange(this.scene, width, height, this.insets(), this.boards.length as 2 | 3, this.session.watching.peek())
    this.camera.resize(width, height, this.layout.eye)
    this.effects.resize(width, height)
    const front = this.layout.watch?.middle ?? this.layout.front, { style } = this.host
    for (const [name, value] of Object.entries({ front: front.size, 'front-x': front.x, 'front-y': front.y })) style.setProperty(`--${name}`, `${value}px`)
    this.sharpen()
    this.place()
    this.onLayout(this.layout)
  }

  /** Draws each board at the resolution it is shown at. */
  private sharpen() {
    // A browser draws what is seen at an angle at one pixel to a px and then stretches it, whatever the screen. So a tilted board is as many px
    // wide as it has pixels, and is made smaller by its transform. The near side is magnified past its size at the middle.
    const ratio = Math.min(3, devicePixelRatio) * (this.layout.joined ? 1.2 : 1)
    this.dense = this.layout.joined ? ratio : 1
    this.host.style.setProperty('--dense', String(this.dense))
    this.stations.forEach(({ view }, i) => { void view.resize(this.rest(i as BoardIndex).size * ratio) })
  }

  private setFocus(board: BoardIndex) {
    if (board === this.front) return
    this.hand?.choose(null)
    this.travel(() => { this.front = board })
  }

  /** Moves between the menu and the game; the boards travel to their new places. */
  setScene(scene: Scene) {
    if (scene !== this.scene) this.travel(() => { this.scene = scene; this.resize() })
  }

  /** Makes a change of places and carries the boards from where they were to where they now belong. */
  private travel(change: () => void) {
    const now = this.boards.map(board => this.slot(board))
    this.dropDrag(); this.effects.clear()
    change()
    this.swap = settings.value.effects === 'off' ? null : { started: performance.now(), from: now }
    this.host.toggleAttribute('data-swapping', Boolean(this.swap))
    this.sharpen()
    animate(this.frame)
  }

  /** A board's place among those behind the front one. */
  private behind(board: BoardIndex) { return this.session.others(this.front).indexOf(board) }
  private rest(board: BoardIndex): Slot { return board === this.front ? this.layout.front : this.layout.backs[this.behind(board)] }

  /** Where a board is right now: at rest, or partway along its path. */
  private slot(board: BoardIndex): Slot {
    const rest = this.rest(board)
    if (!this.swap) return rest
    const t = clamp((performance.now() - this.swap.started) / 1000 / SWAP_SECONDS), e = easeInOut(t), arc = Math.sin(Math.PI * e) * this.layout.front.size
    const bow = BOW[board === this.front ? 'front' : 'back'], at = mixSlot(this.swap.from[board], rest, e)
    return { ...at, x: at.x + bow.x * arc, y: at.y + bow.y * arc }
  }

  private pose(slot: Slot): Pose { return this.camera.pose(slot, this.layout.front.size) }

  private frame = (now: number, dt: number) => {
    if (this.swap && now - this.swap.started >= SWAP_SECONDS * 1000) this.swap = null
    // The players' blocks come back once the boards have arrived.
    this.host.toggleAttribute('data-swapping', Boolean(this.swap))

    let rocking = false
    for (const { offset, speed } of this.stations) for (const key of ['z', 'yaw', 'pitch'] as const) {
      if (!offset[key] && !speed[key]) continue
      speed[key] += (-300 * offset[key] - 17 * speed[key]) * dt
      offset[key] += speed[key] * dt
      const small = key === 'z' ? .05 : .0004
      if (Math.abs(offset[key]) < small && Math.abs(speed[key]) < small * 20) offset[key] = speed[key] = 0
      else rocking = true
    }

    const k = 1 - Math.exp(-7 * dt), sway = this.camera.sway
    const target = settings.value.sway && !this.drag?.dragging ? this.pointer : { x: 0, y: 0 }
    const goal = { x: target.x * .011, y: target.y * .008 }
    sway.x = mix(sway.x, goal.x, k); sway.y = mix(sway.y, goal.y, k)
    const swaying = Math.abs(sway.x - goal.x) + Math.abs(sway.y - goal.y) > .00005

    const dragging = this.moveDragImage(dt)
    this.place()
    return Boolean(this.swap) || rocking || swaying || dragging
  }

  private place() {
    const { front: { size }, plane, own, others, joined, leans } = this.layout, flat = !this.swap, { sway } = this.camera
    let moves = 0
    for (const index of this.boards) {
      const station = this.stations[index], isFront = index === this.front, { offset } = station, partner = others[this.behind(index)]
      let pose: Pose
      if (flat && joined && plane) {
        this.lean(plane)
        this.stand(plane)
        const table = isFront ? own! : partner
        pose = this.pose({ ...this.camera.onPlane(plane.pose, plane.width, plane.height, table.board), roll: (plane.pose.roll ?? 0) + (table.turn ?? 0) })
      } else if (flat && !isFront && plane) {
        // Everything on the plane moves as one piece. Under text that is being read, only a little, and the ends of a wide one are far from its middle.
        const share = (leans ? .25 : 1) * Math.min(1, 720 / plane.width), base: Pose = { ...plane.pose, z: offset.z * share, yaw: plane.pose.yaw + offset.yaw * share, pitch: plane.pose.pitch + offset.pitch * share }
        // Of two boards on the plane, the one that moves more carries what lies there.
        if (!moves || Math.abs(offset.yaw) + Math.abs(offset.pitch) > moves) this.lean({ ...plane, pose: base })
        moves = Math.max(1e-9, Math.abs(offset.yaw) + Math.abs(offset.pitch))
        pose = this.pose(this.camera.onPlane(base, plane.width, plane.height, partner.board))
      } else {
        const at = this.pose(this.slot(index))
        pose = flat ? { ...at, z: at.z + offset.z } : { ...at, z: at.z + offset.z, yaw: at.yaw + offset.yaw, pitch: at.pitch + offset.pitch }
      }
      // In a game the boards face the screen and stay there.
      this.camera.sway = flat && !joined ? { x: 0, y: 0 } : sway
      station.projection = this.camera.project(pose, size, size)
      station.element.style.transform = cssMatrix(station.projection) + (this.dense === 1 ? '' : ` scale(${1 / this.dense})`)
      this.camera.sway = sway
      const passed = !this.swap || (performance.now() - this.swap.started) / 1000 > SWAP_SECONDS / 2
      station.element.style.zIndex = isFront === passed ? '3' : '1'
      station.element.toggleAttribute('data-front', isFront)
    }
    if (this.swap && plane) this.lean(plane)
  }

  /** The table that a place on the plane belongs to. Only when both lie there can it be the player's own. */
  private tableAt(x: number) { const { own, others: [partner], joined } = this.layout; return joined && x < partner.top.x - 1 ? own! : partner }

  /** Gives each element that lies on the plane its transform. `data-lean` holds its place there. */
  private lean({ pose, width, height }: NonNullable<Layout['plane']>) {
    const plane = this.camera.project(pose, width, height), elements = new Set(this.host.querySelectorAll<HTMLElement>('[data-lean]'))
    // After a phone is turned, what lay on the plane can belong on the screen.
    for (const element of this.leaning) if (!elements.has(element)) element.style.transform = ''
    this.leaning = elements
    for (const element of elements) {
      const [x, y] = element.dataset.lean!.split(',').map(Number), table = this.tableAt(x)
      element.style.transform = cssMatrix(turned(plane, { x, y }, centreOf(table), table.turn ?? 0))
    }
  }

  /** Stands each character upright at its place on the plane, in the size things have there. `data-stand` holds the place and its width. */
  private stand({ pose, width, height }: NonNullable<Layout['plane']>) {
    const plane = this.camera.project(pose, width, height)
    for (const element of this.host.querySelectorAll<HTMLElement>('[data-stand]')) {
      const [x, y, wide] = element.dataset.stand!.split(',').map(Number), table = this.tableAt(x), spot = turned(plane, { x, y }, centreOf(table), table.turn ?? 0)
      const at = toScreen(spot, { x: 0, y: 0 }), from = toScreen(spot, { x: -wide / 2, y: 0 }), to = toScreen(spot, { x: wide / 2, y: 0 })
      element.style.transform = `translate(${at.x}px,${at.y}px) scale(${Math.hypot(to.x - from.x, to.y - from.y) / 100})`
    }
  }

  /** Places panels that the page has just rendered. */
  refresh() { this.place() }

  /** Tilts a board briefly towards the square where a piece landed. */
  private knock(board: BoardIndex, square: Square, strength: number) {
    // The player's own board is one flat object with its rows, and stays still.
    if (settings.value.effects !== 'full' || (board === this.front && !this.layout.joined)) return
    const { speed, view } = this.stations[board], [x, y] = view.place(square)
    speed.z -= strength * 260
    speed.yaw += (x - 3.5) / 3.5 * strength * 1.5
    speed.pitch -= (y - 3.5) / 3.5 * strength * 1.5
    animate(this.frame)
  }

  // Position

  private orient() {
    for (const board of this.boards) this.stations[board].view.setOrientation(colorOf(this.session.bottomSeat(board)))
  }

  private syncBoards() {
    const { match } = this.session
    for (const board of this.boards) {
      // Before a game the boards are empty.
      const fen = match?.boards[board].fen.split(' ')[0] ?? 'empty'
      if (fen === this.shown[board]) continue
      const known = match !== null && !['', 'empty'].includes(this.shown[board])
      this.shown[board] = fen
      this.last[board] = this.lastSquares(board)
      this.stations[board].view.setPieces(match ? match.boards[board].pieces() : [], known)
    }
    this.orient()
    this.updateMarks()
  }

  /** Sets up the boards during the countdown, one beat at a time: the pieces, the pawns, and the kings. */
  private deal() {
    const { match } = this.session, left = match ? match.state.startsAt - this.session.now() : 0
    if (!match || left < 1200 || settings.value.effects === 'off' || document.hidden) return
    const beats = [3000, 2000, 1000].map(before => Math.max(200, left - before))
    for (const board of this.boards) {
      const delays = new Map<Square, number>()
      for (const [square, { role }] of match.boards[board].pieces()) {
        const file = this.stations[board].view.place(square)[0]
        delays.set(square, role === 'king' ? beats[2] : role === 'pawn' ? beats[1] + file * 26 : beats[0] + Math.abs(file - 3.5) * 40)
      }
      this.stations[board].view.deal(delays)
    }
    if (this.quiet) return
    const from = performance.now()
    for (const [beat, times, level] of [[beats[0], 4, .8], [beats[1], 8, .45], [beats[2], 1, 1]] as const) for (let i = 0; i < times; i++) {
      const at = beat + i * (times === 4 ? 40 : 26)
      // Sounds are timed from now, so that a slow frame does not bunch them up.
      play('drop', { level, delay: Math.max(0, at - (performance.now() - from)) / 1000 })
    }
    const front = this.stations[this.front].view, king = match.boards[this.front].kingOf(this.session.seat.value === null ? 'white' : colorOf(this.session.bottomSeat(this.front)))
    setTimeout(() => { if (this.session.match === match && king !== undefined && settings.value.effects === 'full') front.hit(king, 3) }, beats[2])
  }

  private lastSquares(board: BoardIndex): Square[] {
    const uci = this.session.match?.state.boards[board].moves.at(-1)?.uci
    if (!uci) return []
    const square = (name: string) => name.charCodeAt(0) - 97 + (name.charCodeAt(1) - 49) * 8
    return uci.includes('@') ? [square(uci.slice(2, 4))] : [square(uci.slice(0, 2)), square(uci.slice(2, 4))]
  }

  private showMove(event: MoveEvent, own: boolean) {
    const { match } = this.session
    if (!match) return
    const { board, move } = event, view = this.stations[board].view
    // A piece on its way back to its square may be the one that moves or is taken.
    if (board === this.front && !this.drag && !this.letGo) this.endDrag()
    const from = 'from' in move ? move.from : null
    const moves = event.castle && from !== null
      ? [{ from, to: event.castle.kingTo }, { from: event.castle.rookFrom, to: event.castle.rookTo }]
      : from === null ? [] : [{ from, to: move.to }]
    const to = event.castle ? event.castle.kingTo : move.to
    const held = own ? this.letGo : null, flies = settings.value.effects !== 'off' && !document.hidden && settings.value.speed > 0
    const slot = from === null && !held && flies ? this.slotOf(event.seat, event.piece.role as PocketRole) : null
    const wait = view.play(match.boards[board].pieces(), {
      moves, placed: from === null ? [move.to] : [], taken: event.captured ? [event.captured.square] : [], held, awaited: slot !== null,
    })
    this.letGo = null
    this.last[board] = from === null ? [to] : [from, to]
    this.shown[board] = match.boards[board].fen.split(' ')[0]
    this.graded[board] = null
    this.updateMarks()
    if (event.donated) {
      const other = this.stations[event.donated.board]
      other.view.play(match.boards[event.donated.board].pieces(), { moves: [], placed: [], taken: [event.donated.square], held: null })
      const quad = this.quad(event.donated.board, event.donated.square), goal = this.quad(board, to)
      if (flies) this.effects.fly(this.sprites(event.piece.color, event.donated.role), middle(quad), width(quad), middle(goal), width(goal), () => {})
      this.shown[event.donated.board] = match.boards[event.donated.board].fen.split(' ')[0]
    }

    const mated = match.state.boards[board].outcome?.reason === 'mate', quad = this.quad(board, to), front = board === this.front, level = front ? 1 : .34, pan = this.pan(quad)
    const land = () => {
      const play = this.quiet ? () => {} : playSound
      play(event.captured ? 'capture' : from === null ? 'drop' : 'move', { level, pan })
      if (mated) {
        const { arrivals } = settings.value.effects === 'off' ? { arrivals: [] } : view.explain(reasonFor(event, true)), king = match.boards[board].kingOf(match.boards[board].turn)
        if (king !== undefined && settings.value.effects !== 'off') play('topple', { level, pan, delay: view.topple(king, Math.max(0, ...arrivals) + 160) / 1000 })
        play('mate', { level, pan })
      } else if (event.check) play('check', { level, pan })
      if (settings.value.effects === 'full' && (event.captured || from === null)) view.hit(to, event.captured ? 3.2 : 2.2)
      this.knock(board, to, mated ? 2.4 : event.captured ? 1.5 : from === null ? 1 : .4)
    }
    if (slot) this.effects.fly(this.sprites(event.piece.color, event.piece.role as PocketRole), slot.at, slot.size, middle(quad), width(quad), () => { view.arrive(to); land() }, 0, .5)
    else setTimeout(land, own && !event.captured ? 0 : wait)
    if (own && !this.quiet) buzz(event.captured ? [10, 20, 14] : 9)
    if (event.to && event.captured) this.flyToReserves(event, event.to.seats, event.to.role, wait)
  }

  /** Where a held piece stands on screen, or will stand. */
  private slotOf(seat: Seat, role: PocketRole): { at: Point; size: number } | null {
    const piece = this.host.querySelector(`[data-reserve="${seat}-${role}"] .piece-icon`)
    if (!piece) return null
    const box = piece.getBoundingClientRect(), stage = this.host.getBoundingClientRect()
    return { at: { x: box.x - stage.x + box.width / 2, y: box.y - stage.y + box.height / 2 }, size: Math.min(box.width, box.height) }
  }

  /** The picture of a piece, and of what it is when it arrives. */
  private sprites(color: Color, role: PocketRole, later = role, as = color): [HTMLImageElement, HTMLImageElement] {
    const image = (color: Color, role: PocketRole) => Object.assign(new Image(), { src: pieceUrl(settings.value.pieces, color, role) }), first = image(color, role)
    return [first, later === role && as === color ? first : image(as, later)]
  }

  /** Knocks a captured piece into the hand it now belongs to. A hand that two players share is on the screen twice, and the second piece follows the first. */
  private flyToReserves(event: MoveEvent, seats: Seat[], role: PocketRole, wait: number) {
    const { square, color, role: was } = event.captured!, me = this.session.seat.value, quad = this.quad(event.board, square), at = middle(quad), { move } = event
    const came = 'from' in move ? middle(this.quad(event.board, move.from)) : at, far = Math.hypot(at.x - came.x, at.y - came.y) || 1
    for (const [i, seat] of [...seats].sort((a, b) => Number(b === me) - Number(a === me)).entries()) {
      const slot = this.slotOf(seat, role), key = `${seat}-${role}`, mine = seat === me
      if (!slot) continue
      this.inFlight.set(key, (this.inFlight.get(key) ?? 0) + 1)
      const land = () => {
        this.inFlight.set(key, Math.max(0, (this.inFlight.get(key) ?? 1) - 1))
        this.session.version.value++
        if (!this.quiet && !i) play('receive', { level: mine ? 1 : .35, pan: this.pan(quad) })
        if (mine) buzz(12)
      }
      if (i) this.effects.fly(this.sprites(color, role), at, width(quad), slot.at, slot.size, land, wait + 380, .5)
      else this.effects.knock(this.sprites(color, was as PocketRole, role, colorOf(seat)), at, width(quad), slot.at, slot.size, { x: (at.x - came.x) / far, y: (at.y - came.y) / far }, wait, this.scene === 'menu' ? 3 : 2.7, land)
    }
    this.session.version.value++
  }

  /** Pieces on their way to a reserve, which should not be shown there yet. */
  flying(seat: Seat, role: PocketRole) { return this.inFlight.get(`${seat}-${role}`) ?? 0 }

  private showGrade(event: MoveEvent, brilliant: boolean) {
    if (settings.value.effects === 'off') return
    const { board, piece } = event, square = event.castle ? event.castle.kingTo : event.move.to, match = this.session.match
    // Only the latest move on a board is marked; a rating can arrive after the reply.
    if (match?.state.boards[board].moves.length !== event.ply) return
    const quad = this.quad(board, square), level = board === this.front ? 1 : .5, role = match.boards[board].piece(square)?.role ?? piece.role
    const { view } = this.stations[board], full = settings.value.effects === 'full', sound = { level: full ? level : level * .5, pan: this.pan(quad) }
    const land = () => {
      if (brilliant && match.state.boards[board].moves.length === event.ply) this.graded[board] = square
      this.updateMarks()
      // Mate has already been explained as it was played.
      const reason = match.state.boards[board].moves.length !== event.ply || match.state.boards[board].outcome?.reason === 'mate' ? null : reasonFor(event)
      const { arrivals, lasts } = reason ? view.explain(reason) : { arrivals: [], lasts: 900 }
      this.effects.marks(quad, brilliant, lasts, (reason?.rays ?? []).flatMap(({ targets }) => targets).map(target => middle(this.quad(board, target))))
      if (!this.quiet) playGrade(brilliant, arrivals, sound)
      if (full) this.knock(board, square, brilliant ? 3 : 1)
    }
    if (full && brilliant) {
      view.lift(square)
      this.effects.slam(quad, pieceUrl(settings.value.pieces, piece.color, role), 300, .95, () => {
        view.lift(null)
        land()
        if (event.seat === this.session.seat.value) buzz([24, 30, 40])
      })
    } else land()
  }

  private showEnd() {
    const { match } = this.session, outcome = match?.outcome
    if (!match || !outcome || this.quiet) return
    this.dropDrag()
    const seat = this.session.seat.value
    const side = seat === null ? null : teamOf(seat)
    setTimeout(() => {
      if (outcome.winner === null) return play('draw')
      if (side !== null && side !== outcome.winner) return play('lose')
      play('win')
    }, outcome.reason === 'mate' ? 2000 : 60)
  }

  private updateMarks() {
    const { match } = this.session, seat = this.session.seat.value, mine = seat === null ? null : boardOf(seat), picked = this.hand?.held.value
    for (const slot of this.host.querySelectorAll<HTMLElement>('[data-mine=true] [data-reserve]')) slot.toggleAttribute('data-held', Boolean(picked && 'role' in picked && slot.dataset.reserve === `${seat}-${picked.role}`))
    for (const board of this.boards) {
      const position = match?.boards[board], marks: Marks = { ...NO_MARKS, last: this.last[board], gold: this.graded[board] }
      if (position?.inCheck) marks.check = position.kingOf(position.turn) ?? null
      if (board === mine && this.hand) {
        const held = this.hand.held.value
        marks.selected = held && 'from' in held ? held.from : null
        marks.dests = this.hand.dests.value
        marks.premove = this.hand.queuedSquares()
        marks.coming = this.hand.queuedDrop()
        if (this.drag?.dragging) marks.over = this.squareUnder(this.drag.at, marks.dests)
      } else if (this.hand?.choice.value) marks.offered = this.hand.choice.value.options.flatMap(o => (o.donor === null ? [] : [o.donor]))
      this.stations[board].view.setHill(match?.config.variant === 'hill' && match.state.startsAt <= this.session.now() + 20)
      this.stations[board].view.setMarks(marks)
    }
  }

  // Geometry

  private quad(board: BoardIndex, square: Square): Quad {
    const { view, projection } = this.stations[board], cell = this.layout.front.size / 8, [x, y] = view.place(square)
    const corner = (dx: number, dy: number) => toScreen(projection, { x: (x + dx) * cell, y: (y + dy) * cell })
    return [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)]
  }

  /** The square of the front board at a stage point, or null. `reach` accepts points slightly outside. */
  private squareAt(point: Point): Square | null {
    const { view, projection } = this.stations[this.front], at = toPanel(projection, point), cell = this.layout.front.size / 8
    return view.squareAt(at.x / cell, at.y / cell)
  }

  private squareUnder(point: Point, dests: Square[]): Square | null {
    const square = this.squareAt(point)
    return square !== null && dests.includes(square) ? square : null
  }

  private pan(quad: Quad) { return clamp((middle(quad).x / this.host.clientWidth * 2 - 1) * .55, -.6, .6) }

  private toStage(event: PointerEvent): Point {
    const box = this.host.getBoundingClientRect()
    return { x: event.clientX - box.x, y: event.clientY - box.y }
  }

  /** Screen position of a square on the front board, for placing the promotion menu. */
  anchor(square: Square) { return this.quad(this.front, square) }

  // Input

  /** Where the player has just let go of a piece, while the move is being made. */
  private letGo: LetGo | null = null

  private listen() {
    const on = <K extends keyof HTMLElementEventMap>(type: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      this.host.addEventListener(type, handler, options)
      this.cleanup.push(() => this.host.removeEventListener(type, handler, options))
    }
    on('pointerdown', event => this.press(event))
    on('pointermove', event => this.move(event))
    on('pointerup', event => this.release(event))
    on('pointercancel', event => { if (event.pointerId === this.drag?.pointer) this.dropDrag() })
    on('pointerleave', () => { this.pointer = { x: 0, y: 0 }; animate(this.frame) })
    on('contextmenu', event => {
      if ((event.target as Element).closest('input, textarea')) return
      event.preventDefault()
      this.hand?.clearQueue(); this.hand?.hold(null)
    })
    // A touch on a board or a hand is used up when it starts. It does not become a scroll, zoom or text selection, or a click on something that it opened, like the
    // choice of a promotion. A text field lets go of the keyboard, as it would have by itself.
    on('touchstart', event => {
      if (!(event.target as Element).closest('[data-board], [data-reserve]')) return
      event.preventDefault()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    }, { passive: false })
  }

  private press(event: PointerEvent) {
    if (event.button !== 0 || this.drag) return
    const target = event.target as Element
    if (target.closest('[data-reserve]') === null && target.closest('button, input, a, [data-solid]')) return
    const point = this.toStage(event), { hand, session } = this
    const seat = session.seat.value

    const slot = target.closest<HTMLElement>('[data-reserve]')
    if (slot) {
      const [owner, role] = slot.dataset.reserve!.split('-') as [string, PocketRole]
      if (!hand?.active || Number(owner) !== seat) return
      // The reserve belongs to the player's own board, so that board has to be in front to use it.
      if (boardOf(seat) !== this.front) session.focus.value = boardOf(seat)
      else this.pick({ role }, point, event, slot.getBoundingClientRect())
      return
    }

    const board = target.closest<HTMLElement>('[data-board]')
    if (!board) return void hand?.hold(null)
    const index = Number(board.dataset.board) as BoardIndex
    if (this.scene !== 'play') return
    if (!session.match) return
    if (this.layout.watch) return
    if (index !== this.front) { session.focus.value = index; play('press'); return }
    if (!hand || seat === null || boardOf(seat) !== index) return
    const square = this.squareAt(point)
    if (square === null) return
    if (hand.choice.value) return hand.choose(null)

    if (hand.held.value && settings.value.moveBy !== 'drag' && !hand.isHeld({ from: square }) && hand.put(square)) return
    if (hand.queued.value) hand.clearQueue()
    const quad = this.quad(index, square), stage = this.host.getBoundingClientRect(), c = middle(quad), size = width(quad)
    if (hand.canHold({ from: square })) this.pick({ from: square }, point, event, new DOMRect(stage.x + c.x - size / 2, stage.y + c.y - size / 2, size, size))
    else if (hand.held.value) hand.hold(null)
  }

  private pick(held: Held, point: Point, event: PointerEvent, box: DOMRect) {
    const hand = this.hand!
    if (!hand.canHold(held)) return void hand.hold(null)
    this.endDrag()
    const stage = this.host.getBoundingClientRect(), wasHeld = hand.isHeld(held)
    hand.hold(held)
    buzz(5)
    this.host.setPointerCapture(event.pointerId)
    this.drag = {
      held, pointer: event.pointerId, start: point, at: point, dragging: false, wasHeld, touch: event.pointerType !== 'mouse',
      home: { x: box.x - stage.x + box.width / 2, y: box.y - stage.y + box.height / 2 }, size: this.layout.front.size / 8,
    }
    this.image = { x: this.drag.home.x, y: this.drag.home.y, scale: 1, tilt: 0 }
  }

  private move(event: PointerEvent) {
    const point = this.toStage(event)
    if (event.pointerType === 'mouse') {
      this.pointer = { x: point.x / this.host.clientWidth * 2 - 1, y: point.y / this.host.clientHeight * 2 - 1 }
      if (settings.value.sway) animate(this.frame)
    }
    const { drag } = this
    if (!drag || event.pointerId !== drag.pointer) return
    drag.at = point
    if (!drag.dragging) {
      const moved = Math.hypot(point.x - drag.start.x, point.y - drag.start.y)
      if (settings.value.moveBy === 'tap' || moved < DRAG_START[drag.touch ? 'touch' : 'mouse']) return
      this.beginDrag(drag)
    }
    const over = this.squareUnder(point, this.hand?.dests.value ?? [])
    if (over !== this.over) { this.over = over; this.updateMarks() }
    animate(this.frame)
  }

  private over: Square | null = null
  private image = { x: 0, y: 0, scale: 1, tilt: 0 }

  private beginDrag(drag: Drag) {
    drag.dragging = true
    this.stations[this.front].view.hide('from' in drag.held ? drag.held.from : null)
    const color: Color = colorOf(this.session.seat.value!)
    const role = 'role' in drag.held ? drag.held.role : this.session.match!.boards[this.front].piece(drag.held.from)!.role
    this.dragImage.src = pieceUrl(settings.value.pieces, color, role)
    this.dragImage.style.width = this.dragImage.style.height = `${drag.size}px`
    this.dragImage.hidden = false
    if ('role' in drag.held) this.host.dataset.dragging = drag.held.role
    else delete this.host.dataset.dragging
  }

  /** The piece follows the pointer closely and leans with its speed. Under a finger it is larger and higher up. */
  private moveDragImage(dt: number): boolean {
    const { drag, image } = this
    if (!drag?.dragging) return false
    const big = drag.touch && settings.value.magnify
    const goal = { x: drag.at.x, y: drag.at.y - (big ? drag.size * .72 : 0) }, k = 1 - Math.exp(-52 * dt)
    const before = image.x
    image.x = mix(image.x, goal.x, k); image.y = mix(image.y, goal.y, k)
    image.scale = mix(image.scale, big ? 1.72 : 1.14, 1 - Math.exp(-22 * dt))
    const speed = (image.x - before) / Math.max(dt, .004)
    image.tilt = mix(image.tilt, clamp(speed * .012, -13, 13), 1 - Math.exp(-11 * dt))
    this.drawDragImage()
    return true
  }

  private drawDragImage() {
    const { x, y, scale, tilt } = this.image, half = parseFloat(this.dragImage.style.width) / 2
    this.dragImage.style.transform = `translate3d(${x - half}px,${y - half}px,0) rotate(${tilt}deg) scale(${scale})`
  }

  private release(event: PointerEvent) {
    const { drag, hand } = this
    if (!drag || !hand || event.pointerId !== drag.pointer) return
    drag.at = this.toStage(event)
    if (!drag.dragging) {
      this.drag = null
      if (drag.wasHeld) hand.hold(null)
      return
    }
    const square = this.squareAt(drag.at), queueing = !hand.myTurn
    this.drag = this.over = null
    const { projection } = this.stations[this.front], cell = this.layout.front.size / 8, at = toPanel(projection, this.image)
    this.letGo = { x: at.x / cell - .5, y: at.y / cell - .5, scale: this.image.scale }
    const made = square !== null && hand.put(square)
    this.letGo = null
    if (made && !queueing) return this.endDrag()
    hand.hold(null)
    if (!made && square !== null && !('from' in drag.held && drag.held.from === square)) {
      play('refuse')
      const reason = hand.refusal(drag.held, square)
      if (reason) this.onRefuse(reason)
    }
    this.glideHome(drag)
  }

  private endDrag() {
    this.stopGlide()
    this.dragImage.hidden = true
    this.stations[this.front].view.hide(null)
    delete this.host.dataset.dragging
    this.updateMarks()
  }

  /** Returns a dragged piece to its square or reserve. */
  private glideHome(drag: Drag) {
    if (settings.value.effects === 'off') return this.endDrag()
    const from = { ...this.image }, started = performance.now()
    this.stopGlide = animate(now => {
      const t = clamp((now - started) / 170), e = easeOut(t)
      this.image = { x: mix(from.x, drag.home.x, e), y: mix(from.y, drag.home.y, e), scale: mix(from.scale, 1, e), tilt: from.tilt * (1 - e) }
      this.drawDragImage()
      if (t < 1) return true
      this.endDrag()
      return false
    })
  }

  private dropDrag() {
    const { drag } = this
    this.drag = this.over = null
    if (drag) this.hand?.hold(null)
    this.endDrag()
  }
}

const middle = (quad: Quad): Point => ({ x: (quad[0].x + quad[2].x) / 2, y: (quad[0].y + quad[2].y) / 2 })
const width = (quad: Quad) => Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y)

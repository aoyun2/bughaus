import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Emote } from '../../shared/protocol'
import type { Session } from '../session'
import { Critter, FLOOR, LOOKS, Move, Part, parts, type Look, type Point } from './Critter'

const FOOT: Point = [22.5, FLOOR]


/** Puts a character somewhere in the picture, at another size, with its foot at `x`, `y`. */
const At = ({ x, y = 46, size, children }: { x: number; y?: number; size: number; children: ComponentChildren }) => <g transform={`translate(${x - 22.5 * size} ${y - FLOOR * size}) scale(${size})`}>{children}</g>

/** How far the middle of each piece is above its foot, and the middle of one with a crown on. They differ in height, and each stands in the middle of its picture. */
const MIDDLE: Record<string, number> = { P: 18.8, R: 17.8, B: 18.9, Q: 19.5, K: 19.1, N: 19.2 }, CROWNED_MIDDLE: Record<string, number> = { P: 21.9, R: 20.5, B: 20, Q: 19, K: 18.3, N: 20.8 }
/** The piece of whoever sends the emote, as large as the picture allows. `as` is how it moves. `children` are drawn in the space of the face. */
const Actor = ({ of, look, as, size = 1.1, y = 25 + MIDDLE[parts(of).letter] * size, children }: { of: number; look: Look; as: string; y?: number; size?: number; children?: ComponentChildren }) =>
  <Move at={[25, 25]} as={as}><At x={25} y={y} size={size}><Critter large face={of} look={look}>{children}</Critter></At></Move>

/** The words of a meme, as people put them on pictures. Most emotes need none. */
const Caption = ({ children, x = 25, y = 46, size = 9 }: { children: string; x?: number; y?: number; size?: number }) =>
  <text transform={`translate(${x} ${y}) scale(${size})`} stroke-width=".17">{children}</text>

/** Where a crown sits on the pieces that have none. */
const CROWNED: Record<string, Point | undefined> = { P: [22, 6.4], R: [22.8, 8.6], B: [24, 9.4], N: [17.4, 8.4] }

/** Each emote is a meme acted by the piece of whoever sends it, or by their opponent's. */
const EMOTE_ART: Record<Emote, { label: string; /** How far down the picture whoever acts it stands, where that is not what `Actor` does. */ foot?: (me: number) => number; art: (me: number, them: number) => ComponentChildren }> = {
  // Holding it in.
  son: { label: 'Son', foot: () => 46, art: me => <><g transform="rotate(-7 25 20)"><Actor of={me} look={LOOKS.hurt} as="closer" y={41} size={1.02}>{parts(me).side ? <Part name="puffy" x={.6} y={-1.6} size={1.7} /> : [-5, 4.9].map(x => <Part key={x} name="puffy" x={x} y={-2.3} />)}</Actor></g><Caption size={8.7} x={25.8} y={47}>son😭😭😭</Caption></> },
  // The opponent looks out of a house.
  who: { label: 'Who is he', foot: () => 48, art: (_, them) => <><Move at={[25, 26]} as="closer"><rect x="10" y="12" width="30" height="28" fill="#fffdf6" /><g clip-path="inset(0 0 0 0)"><At x={25} y={27 + (FLOOR - parts(them).at.y) * .56} size={.56}><Critter large face={them} /></At></g><Part name="window" /></Move><Caption size={7.4} y={47.4}>who is he?</Caption></> },
  // Two palms go up and down in turn, as if weighing the numbers.
  sixseven: { label: 'Six seven', foot: () => 41, art: me => <g transform="translate(0 -6.3)"><At x={25} y={46} size={.76}><Move at={FOOT} as="rock"><Critter large face={me} look={LOOKS.amazed} /></Move></At>
    <g class="six"><Part name="palm" x={7.6} y={35} size={.72} /><Caption x={7.6} y={30.6} size={17}>6</Caption></g><g class="seven"><g transform="translate(42.4 35) scale(-1 1)"><Part name="palm" size={.72} /></g><Caption x={42.4} y={30.6} size={17}>7</Caption></g></g> },
  sideeye: { label: 'Side eye', art: me => <><Actor of={me} look={LOOKS.judging} as="turn" /></> },
  // A king who leans back to laugh. Those without a crown are given one.
  haw: { label: 'He he he haw', foot: me => 25 + CROWNED_MIDDLE[parts(me).letter] * .98, art: me => {
    const { letter, flip, side } = parts(me), head = CROWNED[letter]
    return <><At x={25} y={25 + CROWNED_MIDDLE[letter] * .98} size={.98}><Move at={FOOT} as="rear"><Critter large face={me} look={LOOKS.haw}><Part name="laugh" x={side ? (flip ? 9 : -9) : .4} y={side ? 9.6 : 7} size={side ? 1.15 : 1.25} /></Critter>{head && <Part name="crown" x={flip ? 45 - head[0] : head[0]} y={head[1]} size={.84} />}</Move></At></>
  } },
  holding: { label: 'Trying not to laugh', art: me => <><Actor of={me} look={LOOKS.holding} as="shake" size={1.04}>{!parts(me).side && <Part name="headphones" y={-.6} />}</Actor></> },
  happy: { label: "I'm so happy", art: me => <><Actor of={me} look={LOOKS.fine} as="twitch" /></> },
  // In a black pot, over a fire.
  cooked: { label: 'Cooked', foot: () => 47, art: (_, them) => <g transform="translate(3.5 11) scale(.86)"><g transform={`translate(${25 - 22.5 * .8} ${8.5 - parts(them).at.y * .8})`}><g transform="scale(.8)"><Move at={[22.5, 20]} as="sizzle"><Critter large face={them} look={LOOKS.scared} /></Move></g></g>
    <Part name="pot" x={25} y={18} size={.96} /><Move at={[25, 41]} as="flame"><Part name="flames" x={25} y={33} size={.8} /></Move></g> },
  // Sunglasses drop onto the face.
  ez: { label: 'Easy', art: me => <><Actor of={me} look={LOOKS.calm} as="cool"><g class="shades"><Part name="shades" y={-2.2} /></g></Actor></> },
  // One of them falls over, as a king does to resign.
  gg: { label: 'Good game', foot: () => 45, art: (me, them) => <><g class="aside"><At x={12.5} y={28.5} size={.54}><Move at={FOOT} as="hop"><Critter large face={me} look={LOOKS.kind} /></Move></At>
    <At x={22} y={28.5} size={.54}><Move at={[34, FLOOR]} as="tip"><Critter large face={them} look={LOOKS.out} /></Move></At></g><Caption size={14} y={42.5}>gg</Caption></> },
}

export const emoteLabel = (emote: Emote) => EMOTE_ART[emote]?.label ?? ''

export function EmoteIcon({ emote, face, other = 0, standing }: { emote: Emote; face: number; other?: number; /** It stands on the feet of a character. See `Acting`. */ standing?: boolean }) {
  const drawn = EMOTE_ART[emote]
  // A room opened before the emotes changed may still hold a name that is gone.
  return drawn ? <svg class={`emote emote-${emote}`} viewBox="0 0 50 50" role="img" aria-label={drawn.label} style={standing ? { '--foot': 1 - (drawn.foot?.(face) ?? 25 + MIDDLE[parts(face).letter] * 1.1) / 50 } : undefined}>{drawn.art(face, other)}</svg> : null
}

/** How long an emote takes the place of the character that sends it, in ms. */
export const EMOTE_FOR = 2600
/** An emote someone sent. Each has its own `key`, so that the same one can be sent twice. */
export interface Sent { key: number; emote: Emote; face: number; /** Whoever else is in it. */ other?: number }

/** The emote each person sent last, for as long as it is shown. */
export function useEmotes(session: Session) {
  const [sent, send] = useState<Record<string, Sent | undefined>>({})
  useEffect(() => {
    const timers = new Set<number>()
    const stop = session.on('chat', ({ id, from, face, emote, other }) => {
      if (!emote) return
      send(now => ({ ...now, [from]: { key: id, emote, face, other } }))
      const timer = window.setTimeout(() => { timers.delete(timer); send(now => (now[from]?.key === id ? { ...now, [from]: undefined } : now)) }, EMOTE_FOR)
      timers.add(timer)
    })
    return () => { stop(); for (const timer of timers) clearTimeout(timer) }
  }, [session])
  return sent
}

/** Both the character and the emote are this low at the moment one takes the place of the other. */
const LOW = 'scale(1.16,.66)'
const SPRING = [{ transform: 'scale(.93,1.1)', offset: .38 }, { transform: 'scale(1.04,.96)', offset: .68 }, { transform: 'none' }]

/**
 * A character, and in its place whatever emote it sends. It ducks, and what comes up again from the same feet is the emote, or after it the
 * character. The next emote takes over from the last in the same way. `children` is the character.
 */
export function Acting({ sent, children }: { sent: Sent | null; children: ComponentChildren }) {
  const [shown, show] = useState<Sent | null>(null), stage = useRef<HTMLSpanElement>(null), motion = useRef<Animation | null>(null), before = useRef<Sent | null>(null)
  useLayoutEffect(() => {
    const last = before.current, node = stage.current
    before.current = shown
    if (last?.key === shown?.key || !node || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const old = motion.current
    motion.current = node.animate([{ transform: LOW }, ...SPRING], { duration: 320, easing: 'ease-out' })
    old?.cancel()
  }, [shown?.key])
  useLayoutEffect(() => {
    const node = stage.current
    if (sent?.key === shown?.key) {
      // A page in the background holds its animations back but not the time. An emote can be over there before the character has ducked for it, which then stays up.
      if (motion.current?.effect?.getTiming().fill === 'forwards') motion.current.cancel()
      return
    }
    if (!node || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return show(sent)
    let latest = true
    const old = motion.current, down = motion.current = node.animate([{ transform: getComputedStyle(node).transform }, { transform: LOW }], { duration: 80, easing: 'ease-in', fill: 'forwards' })
    old?.cancel()
    down.finished.then(() => { if (latest) show(sent) }, () => {})
    return () => { latest = false }
  }, [sent?.key, shown?.key])
  const emote = shown && <EmoteIcon key={shown.key} emote={shown.emote} face={shown.face} other={shown.other} standing />
  return <span class="acting" data-busy={shown !== null} ref={stage}>{children}{emote}</span>
}

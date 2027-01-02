import { clockLabel, VARIANT_NAMES, type MatchConfig } from '../../shared/config'
import type { RoomState } from '../../shared/protocol'

type Rules = Pick<RoomState, 'config' | 'listed'>
type Flag = 'dropMate' | 'dropCheck' | 'demote' | 'repetition' | 'rotate' | 'mix' | 'grading'
const SWITCHES: Record<Flag, string> = {
  dropMate: 'drop checkmates', dropCheck: 'drop checks', demote: 'promoted pieces turning back into pawns', repetition: 'draws by repetition', rotate: 'swapping colours', mix: 'new teams each game', grading: '! and !!',
}
const TALK = { all: 'turned on chat during the game', team: 'made the chat team only', off: 'turned off chat during the game' }
const TURNS = { even: 'made extra players take turns', winners: 'made winners stay' }

/** What the host changed, for the chat: “set the clock to 3+2 and turned off drop checkmates”. It is empty when nothing is different. */
export function describeChanges(from: Rules, to: Rules): string {
  const a = from.config, b = to.config, did = <K extends keyof MatchConfig>(key: K, words: (value: MatchConfig[K]) => string) => (String(a[key]) === String(b[key]) ? [] : [words(b[key])])
  const parts = [
    ...did('boards', boards => `chose ${boards}v${boards}`),
    ...(clockLabel(a) === clockLabel(b) ? [] : [`set the clock to ${clockLabel(b)}`]),
    ...did('variant', variant => (variant === 'standard' ? 'chose Standard' : `chose ${VARIANT_NAMES[variant]}`)),
    ...(Object.keys(SWITCHES) as Flag[]).flatMap(key => did(key, on => `turned ${on ? 'on' : 'off'} ${SWITCHES[key]}`)),
    ...did('pawnRank', rank => `let pawns drop up to rank ${rank}`),
    ...did('promotion', promotion => (promotion === 'free' ? 'let pawns promote to any piece' : 'made pawns promote to their partner’s pieces')),
    ...(b.boards === 3 && a.boards === 3 ? did('passing', passing => (passing === 'circle' ? 'made pieces go in a circle' : 'made pieces go to the middle')) : []),
    ...did('ends', ends => (ends === 'both' ? 'made every board count' : 'made the first board decide the game')),
    ...did('mate', mate => (mate === 'now' ? 'turned off waiting to block mate' : 'turned on waiting to block mate')),
    ...did('firstTo', wins => (wins ? `started a series, first to ${wins}` : 'ended the series')),
    ...did('turns', turns => TURNS[turns]), ...did('talk', talk => TALK[talk]),
    ...(from.listed === to.listed ? [] : [to.listed ? 'made the room public' : 'made the room private']),
  ]
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

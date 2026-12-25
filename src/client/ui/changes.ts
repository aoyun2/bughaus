import { clockLabel, VARIANT_NAMES, type MatchConfig } from '../../shared/config'
import type { RoomState } from '../../shared/protocol'

type Rules = Pick<RoomState, 'config' | 'listed'>
type Flag = 'dropMate' | 'dropCheck' | 'demote' | 'repetition' | 'rotate' | 'mix' | 'grading'
const SWITCHES: Record<Flag, string> = {
  dropMate: 'drop checkmate', dropCheck: 'drop check', demote: '“promoted pieces revert”', repetition: 'draws by repetition', rotate: 'swapping colours', mix: 'new teams each game', grading: 'marks for great moves',
}
const TALK = { all: 'let everyone chat during play', team: 'made the chat team only during play', off: 'turned off chat during play' }
const TURNS = { even: 'set extra players to take turns', winners: 'set the winners to stay on', off: 'set extra players to only watch' }

/** What the host changed, for the chat: “set the clock to 3+2 and turned off drop checkmate”. It is empty when nothing is different. */
export function describeChanges(from: Rules, to: Rules): string {
  const a = from.config, b = to.config, did = <K extends keyof MatchConfig>(key: K, words: (value: MatchConfig[K]) => string) => (String(a[key]) === String(b[key]) ? [] : [words(b[key])])
  const parts = [
    ...did('boards', boards => `chose ${boards}v${boards}`),
    ...(clockLabel(a) === clockLabel(b) ? [] : [`set the clock to ${clockLabel(b)}`]),
    ...did('variant', variant => (variant === 'standard' ? 'chose the standard variant' : `chose ${VARIANT_NAMES[variant]}`)),
    ...(Object.keys(SWITCHES) as Flag[]).flatMap(key => did(key, on => `turned ${on ? 'on' : 'off'} ${SWITCHES[key]}`)),
    ...did('pawnRank', rank => `set the highest pawn drop to rank ${rank}`),
    ...did('promotion', promotion => (promotion === 'free' ? 'let pawns promote to any piece' : 'made pawns promote to a partner’s piece')),
    ...did('ends', ends => (ends === 'both' ? 'set every board to count' : 'set the first board to decide the game')),
    ...did('mate', mate => (mate === 'now' ? 'set checkmate to immediate' : 'set checkmate to wait for pieces')),
    ...did('firstTo', wins => (wins ? `set a series to ${wins} wins` : 'ended the series')),
    ...did('turns', turns => TURNS[turns]), ...did('talk', talk => TALK[talk]), ...did('odds', () => 'changed the starting times'),
    ...(from.listed === to.listed ? [] : [to.listed ? 'let anyone join' : 'made the room private']),
  ]
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

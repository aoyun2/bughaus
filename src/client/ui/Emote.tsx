import type { ComponentChildren } from 'preact'
import type { Emote } from '../../shared/protocol'

const INK = '#1b1c1f', TEAR = '#8fc4f5'

const dot = (x: number, r = 2.6) => <circle cx={x} cy="25" r={r} fill={INK} />
const line = (d: string, width = 2.4) => <path d={d} fill="none" stroke={INK} stroke-width={width} stroke-linecap="round" stroke-linejoin="round" />
const eyes = <>{dot(25.5)}{dot(38.5)}</>
const happyEyes = <>{line('M22 26c1.2-3 5.6-3 7 0')}{line('M35 26c1.2-3 5.6-3 7 0')}</>
const blush = <><ellipse cx="20.5" cy="30.5" rx="2.7" ry="1.6" fill="#f3a79c" /><ellipse cx="43.5" cy="30.5" rx="2.7" ry="1.6" fill="#f3a79c" /></>
const heart = 'M0 3.2C-5-.6-3.7-4.4-1.3-4.4-.5-4.4 0-3.6 0-3.1 0-3.6.5-4.4 1.3-4.4 3.7-4.4 5-.6 0 3.2z'

/** Pawns with faces. Each one names its own motion in the stylesheet. */
const FACES: Record<Emote, { label: string; face: ComponentChildren; over?: ComponentChildren }> = {
  grin: { label: 'Grin', face: <>{eyes}{blush}{line('M25.5 31.5c2.6 4.6 10.4 4.6 13 0')}</> },
  laugh: { label: 'Laugh', face: <>{happyEyes}{blush}<path d="M24 30h16c0 6-3.4 8.8-8 8.8S24 36 24 30z" fill={INK} /><path d="M28 37.6c1.2-2.4 6.8-2.4 8 0-2 1.6-6 1.6-8 0z" fill="#ef7f72" /></> },
  love: { label: 'Love', face: <><g transform="translate(25.4 25) scale(1.15)"><path d={heart} fill="#e8574b" /></g><g transform="translate(38.6 25) scale(1.15)"><path d={heart} fill="#e8574b" /></g>{blush}{line('M27 32.5c2 3 8 3 10 0')}</>, over: <g class="emote-hearts"><path d={heart} fill="#e8574b" transform="translate(53 12)" /><path d={heart} fill="#e8574b" transform="translate(10 16) scale(.8)" /></g> },
  cool: { label: 'Cool', face: <><path d="M17.5 21.5h29v2.6c0 4-2.6 6.4-6 6.4s-6-2.4-6.6-5.4h-3.8c-.6 3-3.2 5.4-6.6 5.4s-6-2.4-6-6.4z" fill={INK} /><path d="M21.4 24.2l3-1.4M36.6 24.2l3-1.4" stroke="#ffffff90" stroke-width="1.6" stroke-linecap="round" />{line('M28 35.5c3 2 7 1.4 9-1')}</> },
  wow: { label: 'Wow', face: <>{dot(25.5, 3.2)}{dot(38.5, 3.2)}{line('M21.5 18.5c1.6-1.8 4.6-2 6.4-.8M42.5 18.5c-1.6-1.8-4.6-2-6.4-.8', 2)}<ellipse cx="32" cy="34.6" rx="3.5" ry="4.4" fill={INK} /></> },
  think: { label: 'Thinking', face: <>{line('M22 18.6c2-1.8 5-1.6 6.4-.4M36 20h6.6', 2.2)}{dot(27)}{dot(40)}{line('M28.5 34.4c2.6-1.4 5.6-1.2 8 .2')}</>, over: <g class="emote-dots" fill="#f2f0e9"><circle cx="51" cy="12" r="2.2" /><circle cx="56" cy="7" r="3" /></g> },
  nervous: { label: 'Nervous', face: <>{eyes}{line('M22 18.6l5.6-1.6M42 18.6l-5.6-1.6', 2)}{line('M25 34.6l2.8-2 2.8 2 2.8-2 2.8 2 2.8-2')}</>, over: <path class="emote-drop" d="M48 14c2.6 3.6 3.6 5.2 3.6 7a3.6 3.6 0 0 1-7.2 0c0-1.800 1-3.400 3.600-7z" fill={TEAR} /> },
  cry: { label: 'Crying', face: <>{line('M22 25.500c1.400 2 5 2 6.400 0M35.600 25.500c1.400 2 5 2 6.400 0')}{line('M26.500 36.500c2.200-3.400 8.800-3.400 11 0')}</>, over: <g class="emote-tears" fill={TEAR}><path d="M22.500 28.500c1.700 2.600 2.300 3.600 2.300 4.800a2.300 2.300 0 0 1-4.600 0c0-1.200.6-2.200 2.300-4.800z" /><path d="M41.500 28.500c1.700 2.600 2.300 3.600 2.300 4.800a2.300 2.300 0 0 1-4.600 0c0-1.200.6-2.200 2.300-4.800z" /></g> },
  angry: { label: 'Angry', face: <>{line('M20.500 19l7.500 3.400M43.500 19L36 22.400', 2.600)}{dot(26)}{dot(38)}{line('M26 36c2.600-3 9.400-3 12 0')}</> },
  sleep: { label: 'Sleeping', face: <>{line('M22 25.500c1.400 1.800 5 1.800 6.400 0M35.600 25.500c1.400 1.800 5 1.800 6.400 0')}<ellipse cx="32" cy="34" rx="2.400" ry="2" fill={INK} /></>, over: <g class="emote-zs" fill="none" stroke="#f2f0e9" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"><path d="M47 14h5l-5 6h5" /><path d="M54 4h4l-4 5h4" /></g> },
  gg: { label: 'Good game', face: <>{happyEyes}{line('M27 32.500c2 2.800 8 2.800 10 0')}</>, over: <g class="emote-gg"><rect x="8" y="42" width="48" height="19" rx="6" fill={INK} stroke="#f7f3ea" stroke-width="2" /><text x="32" y="56.500" text-anchor="middle" font-size="15" font-weight="800" fill="#ffe29a">GG</text></g> },
  party: { label: 'Party', face: <>{happyEyes}{blush}<path d="M26 31h12c0 4.600-2.600 6.600-6 6.600s-6-2-6-6.600z" fill={INK} /></>, over: <><path d="M32-3l8.500 15.500c-5-2.400-12-2.400-17 0z" fill="#9db4ff" stroke={INK} stroke-width="2.200" stroke-linejoin="round" /><circle cx="32" cy="-3" r="3" fill="#ffe29a" stroke={INK} stroke-width="1.600" /><g class="emote-bits"><rect x="8" y="8" width="4" height="4" fill="#ff8a7a" /><rect x="53" y="6" width="4" height="4" fill="#9ff0c8" /><circle cx="12" cy="24" r="2" fill="#ffe29a" /><circle cx="55" cy="22" r="2" fill="#9db4ff" /></g></> },
}

export const emoteLabel = (emote: Emote) => FACES[emote].label

export function EmoteIcon({ emote }: { emote: Emote }) {
  const { label, face, over } = FACES[emote]
  return <svg class={`emote emote-${emote}`} viewBox="0 -6 64 70" role="img" aria-label={label}>
    <g class="emote-body" stroke={INK} stroke-width="2.6" stroke-linejoin="round">
      <path d="M15 61c-1-9 5.600-14 10-20h14c4.400 6 11 11 10 20z" fill="#f7f3ea" />
      <circle cx="32" cy="27" r="17.500" fill="#f7f3ea" />
    </g>
    <g class="emote-face">{face}</g>
    {over}
  </svg>
}

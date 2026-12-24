import { play } from '../audio/sound'

const calm = matchMedia('(prefers-reduced-motion: reduce)')

/**
 * What a button does under a finger. It makes a soft sound, which is fuller for buttons that commit to something, and tips towards the side
 * that is pressed. When it is let go it springs back.
 */
export function installPresses() {
  let held: HTMLElement | null = null
  addEventListener('pointerdown', (event: PointerEvent) => {
    const button = event.button === 0 && event.target instanceof Element ? event.target.closest<HTMLElement>('button:not(:disabled),[role=button],a.button') : null
    if (!button) return
    play(button.classList.contains('button') ? 'confirm' : 'press')
    // Pieces in hand are dragged, and the rest of these fill a whole panel.
    if (button.matches('.slot,.feed,.poke,.sit')) return
    const { left, width } = button.getBoundingClientRect(), side = (event.clientX - left) / width * 2 - 1
    button.style.setProperty('--lean', `${(side * Math.min(4, 260 / width)).toFixed(2)}deg`)
    held = button
  }, { capture: true, passive: true })
  const release = () => {
    const button = held, lean = parseFloat(button?.style.getPropertyValue('--lean') ?? '0')
    held = null
    if (!button?.isConnected || calm.matches) return
    button.animate([{ transform: `scale(.93,.88) rotate(${lean}deg)` }, { transform: `scale(1.05,1.09) rotate(${-lean * .6}deg)`, offset: .32 }, { transform: `scale(.98,.96) rotate(${lean * .25}deg)`, offset: .62 }, { transform: 'none' }], { duration: 360, easing: 'ease-out' })
  }
  addEventListener('pointerup', release, { passive: true })
  addEventListener('pointercancel', release, { passive: true })
}

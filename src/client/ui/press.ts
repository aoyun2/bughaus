import { play } from '../audio/sound'

/** A soft press for every button, and a line of light from the ones that confirm a choice. */
export function installPressSounds() {
  addEventListener('pointerdown', (event: PointerEvent) => {
    const button = event.button === 0 && event.target instanceof Element ? event.target.closest<HTMLElement>('button:not(:disabled), [role=button]') : null
    if (!button) return
    if (!button.hasAttribute('data-confirm')) return play('press')
    play('confirm')
    button.removeAttribute('data-confirmed')
    void button.offsetWidth
    button.setAttribute('data-confirmed', '')
    setTimeout(() => button.removeAttribute('data-confirmed'), 700)
  }, { capture: true, passive: true })
}

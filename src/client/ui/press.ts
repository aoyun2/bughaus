import { play } from '../audio/sound'

/** A soft press under every button. Buttons that commit to something sound fuller. */
export function installPressSounds() {
  addEventListener('pointerdown', (event: PointerEvent) => {
    const button = event.button === 0 && event.target instanceof Element ? event.target.closest('button:not(:disabled), [role=button]') : null
    if (button) play(button.classList.contains('button') ? 'confirm' : 'press')
  }, { capture: true, passive: true })
}

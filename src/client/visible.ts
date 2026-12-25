/**
 * Keeps the height of the part of the page that can be seen in `--visible`. Some phone browsers lay their toolbar over the bottom of the
 * page without counting it in the page's own height. The keyboard and zooming in also make the visible part smaller, and those are left out.
 */
export function trackVisibleHeight() {
  const view = window.visualViewport
  if (!view) return
  const root = document.documentElement.style
  const update = () => {
    // What opens over the page stays inside the visible part even with the keyboard up.
    root.setProperty('--view-top', `${Math.max(0, Math.floor(view.offsetTop))}px`); root.setProperty('--view', `${Math.floor(view.height)}px`)
    if (view.scale > 1.01 || document.activeElement?.matches('input, textarea')) return
    root.setProperty('--visible', `${Math.floor(view.height)}px`)
  }
  view.addEventListener('resize', update)
  view.addEventListener('scroll', update)
  document.addEventListener('focusout', () => setTimeout(update, 300))
  update()
}

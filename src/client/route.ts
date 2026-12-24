import { signal } from '@preact/signals'
import { isCode } from '../shared/protocol'

export type Route = { page: 'home' } | { page: 'practice' } | { page: 'room'; code: string }

const base = import.meta.env.BASE_URL

function read(): Route {
  const path = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : location.pathname.slice(1)
  const code = path.replace(/\/$/, '').toUpperCase()
  if (code === 'PRACTICE') return { page: 'practice' }
  return isCode(code) ? { page: 'room', code } : { page: 'home' }
}

export const route = signal<Route>(read())
addEventListener('popstate', () => { route.value = read() })

const pathOf = (to: Route) => base + (to.page === 'room' ? to.code : to.page === 'practice' ? 'practice' : '')

export function go(to: Route, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', pathOf(to))
  route.value = to
}

export const roomLink = (code: string) => new URL(pathOf({ page: 'room', code }), location.origin).href

import { signal } from '@preact/signals'
import { isCode } from '../shared/protocol'
import { outdated } from './net/version'

export type Route = { page: 'home' } | { page: 'room'; code: string }

const base = import.meta.env.BASE_URL

function read(): Route {
  const path = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : location.pathname.slice(1)
  const code = path.replace(/\/$/, '').toUpperCase()
  return isCode(code) ? { page: 'room', code } : { page: 'home' }
}

export const route = signal<Route>(read())
/** Which way the last change of screen went: on from your piece to the home page to a room, or back. It is empty until something changes. */
export const way: { last?: 'on' | 'back' } = {}
addEventListener('popstate', () => { const to = read(); way.last = to.page === 'room' ? 'on' : 'back'; route.value = to })

const pathOf = (to: Route) => base + (to.page === 'room' ? to.code : '')

export function go(to: Route, replace = false) {
  // A page from before an update loads the new one on the way to the next screen, where nothing is interrupted.
  if (outdated.value) return replace ? location.replace(pathOf(to)) : location.assign(pathOf(to))
  history[replace ? 'replaceState' : 'pushState'](null, '', pathOf(to))
  way.last = to.page === 'room' ? 'on' : 'back'
  route.value = to
}

export const roomLink = (code: string) => new URL(pathOf({ page: 'room', code }), location.origin).href

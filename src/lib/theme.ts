import { create } from 'zustand'
import { flushSync } from 'react-dom'

export type ThemePref = 'system' | 'light' | 'dark'
const media = matchMedia('(prefers-color-scheme: dark)')
const load = (): ThemePref => { try { return (localStorage.getItem('chat-theme') as ThemePref) || 'system' } catch { return 'system' } }
const resolve = (p: ThemePref) => (p === 'dark' || (p === 'system' && media.matches) ? 'dark' : 'light')
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function paint(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = theme === 'dark' ? '#0e1017' : '#e7e9e3'
}

export const useTheme = create<{ pref: ThemePref; theme: 'light' | 'dark'; set: (pref: ThemePref, from?: { x: number; y: number }) => void }>((set, get) => ({
  pref: load(),
  theme: resolve(load()),
  set(pref, from) {
    try { localStorage.setItem('chat-theme', pref) } catch { /* private mode */ }
    const theme = resolve(pref)
    const apply = () => { paint(theme); set({ pref, theme }) }
    if (theme === get().theme || reducedMotion() || !document.startViewTransition) return apply()
    const { x, y } = from ?? { x: innerWidth / 2, y: 0 }
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    document.startViewTransition(() => flushSync(apply)).ready.then(() => {
      document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 620, easing: 'cubic-bezier(.4, 0, .1, 1)', pseudoElement: '::view-transition-new(root)' })
    }).catch(() => {})
  },
}))
media.addEventListener('change', () => { if (useTheme.getState().pref === 'system') useTheme.getState().set('system') })
export const centerOf = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }

export function applyAccent(accent: string) {
  document.documentElement.style.setProperty('--accent', accent)
  try { localStorage.setItem('chat-accent', accent) } catch { /* private mode */ }
}

/** "Background motion" on this device. Off holds the room's light still; it is kept before and after sign-in. */
const ambientStored = () => { try { return localStorage.getItem('chat-ambient') !== 'off' } catch { return true } }
export const useAmbient = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: ambientStored(),
  set(on) { try { localStorage.setItem('chat-ambient', on ? 'on' : 'off') } catch { /* private mode */ } document.documentElement.dataset.ambient = on ? 'on' : 'off'; set({ on }) },
}))
if (typeof document !== 'undefined') {
  document.documentElement.dataset.ambient = ambientStored() ? 'on' : 'off'
  // A tab nobody is looking at keeps its light still.
  document.addEventListener('visibilitychange', () => { if (document.hidden) document.documentElement.dataset.hidden = ''; else delete document.documentElement.dataset.hidden })
}

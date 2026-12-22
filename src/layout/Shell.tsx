import { Suspense, useEffect } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Megaphone, WifiOff } from 'lucide-react'
import { useLocation, useNavigate, useOutlet } from 'react-router'
import { useApp } from '@/store/app'
import { startPersonal } from '@/store/personal'
import { useUi } from '@/store/ui'
import { soft } from '@/lib/motion'
import { Lamp, Scribe } from '@/ui/effects'
import { SearchPalette } from './Search'
import { Sidebar } from './Sidebar'

export function PageLoading() {
  return <div className="grid h-full content-start gap-5 px-6 py-10 sm:px-12" aria-busy="true" aria-label="Loading"><Scribe className="w-40" /><div className="skeleton h-10 w-72 max-w-full" /><div className="skeleton h-4 w-96 max-w-full" /><div className="skeleton mt-6 h-4 w-full" /><div className="skeleton h-4 w-5/6" /><div className="skeleton h-4 w-2/3" /></div>
}

export function Shell() {
  const { drawer, search } = useUi(), location = useLocation(), outlet = useOutlet(), navigate = useNavigate()
  const { platform, live, channels, unreadNotifications } = useApp(), meId = useApp((s) => s.me?.id)
  useEffect(() => { if (meId) void startPersonal() }, [meId])
  const section = location.pathname.split('/')[1]
  useEffect(() => useUi.setState({ drawer: null }), [location.pathname])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); useUi.setState((s) => ({ search: !s.search })); return }
      const ui = useUi.getState()
      if (ui.search || ui.dialog || e.isComposing) return
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')
      if (e.key === '?' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); ui.open({ type: 'shortcuts' }); return }
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
      // Alt with the arrows walks the rooms in the order of the index; with Shift it jumps to the next one with news.
      e.preventDefault()
      const rooms = useApp.getState().channels, at = rooms.findIndex((c) => c.slug === window.location.pathname.split('/')[2]), step = e.key === 'ArrowDown' ? 1 : -1
      if (!rooms.length) return
      let next = -1
      if (e.shiftKey) { for (let i = 1; i <= rooms.length; i++) { const j = (Math.max(at, 0) + i * step + rooms.length * 2) % rooms.length; if (rooms[j].unread || rooms[j].mentions) { next = j; break } } }
      else next = at < 0 ? (step > 0 ? 0 : rooms.length - 1) : (at + step + rooms.length) % rooms.length
      if (next >= 0) navigate(`/c/${rooms[next].slug}`)
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [navigate])
  const waiting = channels.some((c) => c.unread)
  useEffect(() => { document.title = `${unreadNotifications ? `(${unreadNotifications}) ` : waiting ? '• ' : ''}${platform.name}` }, [unreadNotifications, waiting, platform.name])
  return (
    <>
      <Lamp />
      <a href="#main" className="sr-only z-50 rounded-control bg-overlay px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <div className="relative flex h-dvh">
        <div className="hidden w-[280px] shrink-0 md:block"><Sidebar id="desktop" /></div>
        <AnimatePresence>
          {drawer === 'nav' && (
            <m.div key="nav" className="fixed inset-0 z-30 md:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <div className="absolute inset-0 bg-[color-mix(in_oklab,var(--bg)_70%,transparent)]" onClick={() => useUi.setState({ drawer: null })} />
              <m.div initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={soft} drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0.6, right: 0 }} onDragEnd={(_, i) => { if (i.offset.x < -70 || i.velocity.x < -400) useUi.setState({ drawer: null }) }}
                className="absolute inset-y-0 left-0 w-[300px] max-w-[86vw] border-r border-line bg-bg shadow-float"><Sidebar id="mobile" /></m.div>
            </m.div>
          )}
        </AnimatePresence>
        <main id="main" tabIndex={-1} className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-surface outline-none md:my-2 md:mr-2 md:rounded-panel md:border md:border-line md:shadow-sheet">
          <AnimatePresence initial={false}>
            {!live && <Strip key="offline" icon={WifiOff} text="Reconnecting. New messages will appear when you are back online." />}
            {live && platform.announcement && <Strip key="news" icon={Megaphone} text={platform.announcement} />}
          </AnimatePresence>
          <AnimatePresence mode="wait" initial={false}>
            <m.div key={section} className="min-h-0 flex-1" initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}>
              <Suspense fallback={<PageLoading />}>{outlet}</Suspense>
            </m.div>
          </AnimatePresence>
        </main>
      </div>
      <AnimatePresence>{search && <SearchPalette />}</AnimatePresence>
    </>
  )
}
const Strip = ({ icon: Icon, text }: { icon: typeof WifiOff; text: string }) => (
  <m.div role="status" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="shrink-0 overflow-hidden border-b border-line">
    <div className="flex items-center gap-2.5 bg-text px-5 py-2 text-[13px] font-semibold text-surface"><span className="h-3.5 w-1 shrink-0 rounded-full bg-accent" /><Icon size={15} className="shrink-0" />{text}</div>
  </m.div>
)

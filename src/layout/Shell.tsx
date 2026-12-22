import { Suspense, useEffect, useRef, type ReactNode } from 'react'
import { AnimatePresence, useIsPresent, type Variants } from 'motion/react'
import * as m from 'motion/react-m'
import { Megaphone, WifiOff } from 'lucide-react'
import { useLocation, useNavigate, useOutlet } from 'react-router'
import { useApp } from '@/store/app'
import { startPersonal } from '@/store/personal'
import { useUi } from '@/store/ui'
import { depth, duration, ease, place, soft } from '@/lib/motion'
import { Scribe } from '@/ui/effects'
import { Writing } from '@/ui/text'
import { SearchPalette } from './Search'
import { Sidebar } from './Sidebar'

export function PageLoading() {
  return <div className="grid h-full content-start gap-5 px-6 py-10 sm:px-12" aria-busy="true" aria-label="Loading"><div className="grid w-40 gap-2"><Writing /><Scribe /></div><div className="skeleton h-10 w-72 max-w-full" /><div className="skeleton h-4 w-96 max-w-full" /><div className="skeleton mt-6 h-4 w-full" /><div className="skeleton h-4 w-5/6" /><div className="skeleton h-4 w-2/3" /></div>
}

export function Shell() {
  const { drawer, search } = useUi(), location = useLocation(), outlet = useOutlet(), navigate = useNavigate()
  const { platform, live, channels, unreadNotifications } = useApp(), meId = useApp((s) => s.me?.id)
  useEffect(() => { if (meId) void startPersonal() }, [meId])
  const section = location.pathname.split('/')[1]
  // Which way we are moving through the room: deeper (1), back out (-1) or across (0).
  const last = useRef(section), way = useRef(0)
  if (last.current !== section) { way.current = Math.sign((place[section] ?? 1) - (place[last.current] ?? 1)) || (section < last.current ? -0.5 : 0.5); last.current = section }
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
        <main id="main" tabIndex={-1} className="sheet relative flex min-w-0 flex-1 flex-col overflow-hidden outline-none md:my-2 md:mr-2 md:rounded-panel md:border md:border-line md:shadow-sheet">
          <AnimatePresence initial={false}>
            {!live && <Strip key="offline" icon={WifiOff} text="Reconnecting. New messages will appear when you are back online." />}
            {live && platform.announcement && <Strip key="news" icon={Megaphone} text={platform.announcement} />}
          </AnimatePresence>
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]" style={{ perspective: depth.perspective, perspectiveOrigin: '50% 35%' }}>
            <AnimatePresence initial={false} custom={way.current}>
              <Page key={section} way={way.current}><Suspense fallback={<PageLoading />}>{outlet}</Suspense></Page>
            </AnimatePresence>
          </div>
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

/*
 * Pages are sheets in one room. Going deeper, the new sheet comes forward from behind and the old one
 * passes you and fades; coming back out is the same move reversed; moving across turns the view a little.
 * The new page is usable at once: the old one only fades, and it cannot be clicked or read while it does.
 */
const pages: Variants = {
  enter: (w: number) => w > 0.5 ? { opacity: 0, z: depth.far, rotateX: depth.tilt, y: 14 }
    : w < -0.5 ? { opacity: 0, z: depth.near, rotateX: -depth.tilt * 0.6, y: -10 }
    : { opacity: 0, x: 28 * Math.sign(w || 1), rotateY: -depth.tilt * Math.sign(w || 1) },
  center: { opacity: 1, z: 0, x: 0, y: 0, rotateX: 0, rotateY: 0, zIndex: 1, transition: { duration: duration.slow, ease: ease.write, opacity: { duration: duration.base, ease: ease.out } } },
  exit: (w: number) => ({
    ...(w > 0.5 ? { z: depth.near, y: -8, zIndex: 2 } : w < -0.5 ? { z: depth.far * 0.7, rotateX: depth.tilt * 0.6, zIndex: 0 } : { x: -22 * Math.sign(w || 1), rotateY: depth.tilt * Math.sign(w || 1), zIndex: 0 }),
    opacity: 0, transition: { duration: duration.base * 0.8, ease: ease.exit },
  }),
}
function Page({ children, way }: { children: ReactNode; way: number }) {
  const present = useIsPresent()
  return (
    <m.div custom={way} variants={pages} initial="enter" animate="center" exit="exit" inert={!present} aria-hidden={!present || undefined}
      className="col-start-1 row-start-1 min-h-0 origin-[50%_35%] [backface-visibility:hidden]" style={{ pointerEvents: present ? undefined : 'none' }}>
      {children}
    </m.div>
  )
}

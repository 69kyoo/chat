import { useMemo, useRef, useState } from 'react'
import { AnimatePresence, useMotionValue, useSpring, useTransform, type MotionValue } from 'motion/react'
import * as m from 'motion/react-m'
import { Count, Roll, Swap } from '@/ui/text'
import { Bookmark, Hash, Keyboard, Lock, LogOut, Megaphone, MessagesSquare, Monitor, Moon, PenLine, Plus, Search, Settings, ShieldCheck, Smile, Sun, UserRound } from 'lucide-react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { cx } from '@/lib/format'
import { spring } from '@/lib/motion'
import { finePointer } from '@/lib/pointer'
import { centerOf, reducedMotion, useTheme } from '@/lib/theme'
import type { Channel, Presence } from '@/lib/types'
import { saveSettings, signOut, useApp, useCan } from '@/store/app'
import { roomKey, useMessages } from '@/store/messages'
import { usePersonal } from '@/store/personal'
import { attempt, useUi } from '@/store/ui'
import { mod } from '@/ui/more-dialogs'
import { IconButton } from '@/ui/controls'
import { Wordmark } from '@/ui/effects'
import { Menu, useAnchor } from '@/ui/overlays'
import { Avatar, PresenceDot, presenceLabel } from '@/ui/people'
import { NotificationBell } from './Notifications'
import { adminTabs } from '@/pages/admin/tabs'

export const channelIcon = (c: Channel) => (c.is_private ? Lock : c.kind === 'forum' ? MessagesSquare : c.is_locked ? Megaphone : Hash)
/** What kind of room it is, as a small mark after its name. Plain chat rooms need none. */
const kindIcon = (c: Channel) => (c.is_private ? Lock : c.kind === 'forum' ? MessagesSquare : c.is_locked ? Megaphone : null)
const kindLabel = (c: Channel) => (c.is_private ? 'private' : c.kind === 'forum' ? 'threads' : c.is_locked ? 'announcements only' : '')

/** A room name in the index. It leans toward the cursor as it comes near. */
function Room({ channel: c, group, y }: { channel: Channel; group: string; y: MotionValue<number> }) {
  const Kind = kindIcon(c), active = useLocation().pathname.split('/').slice(1, 3).join('/') === `c/${c.slug}`
  const loud = c.unread > 0 && !active, ref = useRef<HTMLAnchorElement>(null), draft = useMessages((s) => !active && !!s.drafts[roomKey(c.id, null)]?.trim())
  const near = useTransform(y, (v) => { const r = ref.current?.getBoundingClientRect(); return r ? Math.max(0, 1 - Math.abs(v - r.top - r.height / 2) / 70) : 0 })
  const width = useSpring(near, { stiffness: 200, damping: 26 }), nudge = useTransform(width, (v) => v * 6)
  return (
    <NavLink ref={ref} to={`/c/${c.slug}`} aria-label={`${c.name}${c.unread ? `, ${c.unread} unread` : ''}${c.mentions ? `, ${c.mentions} for you` : ''}`}
      className={cx('group relative flex min-h-10 items-center gap-2 py-0.5 pr-2 pl-5 transition-colors', active ? 'text-text' : loud ? 'text-text' : 'text-muted hover:text-text')}>
      {active && <m.span layoutId={`room-${group}`} transition={spring} className="absolute top-1.5 bottom-1.5 left-0 w-[5px] rounded-r-full bg-accent" />}
      <m.span style={{ x: nudge }} className={cx('min-w-0 truncate text-[19px] leading-tight tracking-[-.015em]', active ? 'font-bold' : loud ? 'font-semibold' : 'font-normal')}>{c.name}</m.span>
      {Kind && <Kind size={13} strokeWidth={2.2} aria-label={kindLabel(c)} className="mt-1 shrink-0 text-faint" />}
      {draft && <PenLine size={13} strokeWidth={2.2} aria-label="unsent draft" data-tip="You have an unsent draft here" className="tint mt-1 shrink-0" />}
      <AnimatePresence initial={false}>
        {!active && c.mentions > 0 ? <m.span key="m" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={spring} className="num -mt-3 grid h-[18px] min-w-[18px] place-items-center rounded-[5px] bg-accent px-1 text-[11px] font-bold text-on-accent">{c.mentions}</m.span>
          : loud && <m.span key="u" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={spring} className="-mt-3 size-[7px] rounded-full bg-accent" />}
      </AnimatePresence>
    </NavLink>
  )
}

function Group({ name, channels, id, y }: { name: string; channels: Channel[]; id: string; y: MotionValue<number> }) {
  const key = `chat-closed-${name}`, [open, setOpen] = useState(() => localStorage.getItem(key) !== '1')
  const toggle = () => { setOpen(!open); try { localStorage.setItem(key, open ? '1' : '0') } catch { /* private mode */ } }
  const visible = open ? channels : channels.filter((c) => c.unread || c.mentions)
  return (
    <section className="mb-4">
      <button type="button" aria-expanded={open} onClick={toggle} className="group flex h-7 w-full items-center gap-2 pl-5 text-left quiet-label transition-colors hover:text-text">
        {name}<m.span aria-hidden animate={{ width: open ? 14 : 28 }} transition={spring} className="h-px bg-line-strong group-hover:bg-text" />{!open && <span className="sr-only">(collapsed)</span>}
      </button>
      <AnimatePresence initial={false}>
        {visible.map((c) => <m.div key={c.id} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}><Room channel={c} group={id} y={y} /></m.div>)}
      </AnimatePresence>
    </section>
  )
}

export function Sidebar({ id }: { id: string }) {
  const { channels, platform, me, permissions, openReports } = useApp(), manage = useCan('channels.manage')
  const groups = useMemo(() => { const map = new Map<string, Channel[]>(); for (const c of channels) map.set(c.category, [...(map.get(c.category) ?? []), c]); return [...map] }, [channels])
  const staff = adminTabs.some((t) => t.needs.some((p) => permissions.has(p)))
  const y = useMotionValue(-9999), track = finePointer() && !reducedMotion()
  return (
    <nav aria-label="Main" className="flex h-full flex-col" onPointerMove={(e) => { if (track && e.pointerType === 'mouse') y.set(e.clientY) }} onPointerLeave={() => y.set(-9999)}>
      <header className="flex items-start justify-between gap-2 pt-5 pr-3 pb-4 pl-5">
        <Link to="/" aria-label={`${platform.name}, home`} className="min-w-0 pt-1"><Wordmark text={platform.name.length <= 10 ? platform.name : platform.name.slice(0, 10)} className="wordmark -mt-3 block truncate pt-3 text-[30px]" /></Link>
        <NotificationBell />
      </header>
      <button type="button" onClick={() => useUi.setState({ search: true, drawer: null })} className="group mx-5 mb-6 flex h-10 items-center gap-2.5 border-b border-line-strong text-left text-[15px] text-faint transition-colors hover:border-text hover:text-text">
        <Search size={16} strokeWidth={2.2} /><span className="flex-1">Find anything</span><kbd className="hidden rounded-[5px] border border-line px-1.5 font-sans text-[11px] font-semibold md:block">{mod} K</kbd>
      </button>
      <div className="scroll-area min-h-0 flex-1 pr-1">
        <Places />
        {groups.map(([name, list]) => <Group key={name} id={id} name={name} channels={list} y={y} />)}
        {manage && <button type="button" onClick={() => useUi.getState().open({ type: 'channel' })} className="flex h-9 items-center gap-2 pl-5 text-[14px] font-medium text-faint transition-colors hover:text-text"><Plus size={15} strokeWidth={2.4} />New channel</button>}
      </div>
      {staff && (
        <NavLink to="/admin" className={({ isActive }) => cx('group relative mx-3 mt-2 flex h-10 items-center gap-2.5 rounded-control px-2 text-[14.5px] font-semibold transition-colors', isActive ? 'bg-press text-text' : 'text-muted hover:bg-hover hover:text-text')}>
          <ShieldCheck size={17} className="tint" /><span className="flex-1">{permissions.has('admin.access') ? 'Dashboard' : 'Moderation'}</span>
          {openReports > 0 && permissions.has('reports.manage') && <span className="num grid h-5 min-w-5 place-items-center rounded-[5px] bg-accent px-1.5 text-[11px] font-bold text-on-accent">{openReports}</span>}
        </NavLink>
      )}
      {me && <Me />}
    </nav>
  )
}

/** The two places that belong to you, above the rooms. */
function Places() {
  const saved = usePersonal((s) => s.savedIds.size), waiting = useApp((s) => s.channels.filter((c) => c.unread || c.mentions).length)
  const place = ({ isActive }: { isActive: boolean }) => cx('group relative flex h-9 items-center gap-2.5 pl-5 text-[15px] transition-colors', isActive ? 'font-bold text-text' : 'text-muted hover:text-text')
  return (
    <div className="mb-5 grid">
      <NavLink to="/" end className={place}>{({ isActive }) => <>{isActive && <m.span layoutId="place" transition={spring} className="absolute top-1.5 bottom-1.5 left-0 w-[5px] rounded-r-full bg-accent" />}<Roll>Desk</Roll>{waiting > 0 && <span className="num text-[12px] font-semibold text-faint"><Count value={waiting} /> waiting</span>}</>}</NavLink>
      <NavLink to="/saved" className={place}>{({ isActive }) => <>{isActive && <m.span layoutId="place" transition={spring} className="absolute top-1.5 bottom-1.5 left-0 w-[5px] rounded-r-full bg-accent" />}<Roll>Saved</Roll>{saved > 0 && <span className="num text-[12px] font-semibold text-faint"><Count value={saved} /></span>}</>}</NavLink>
    </div>
  )
}

function Me() {
  const { me, settings } = useApp(), menu = useAnchor(), navigate = useNavigate(), { theme, set } = useTheme()
  const setPresence = (presence: Presence) => void attempt(() => saveSettings({ presence }))
  const state = settings?.presence ?? 'online'
  return (
    <div className="mx-3 mt-2 mb-3 flex items-center gap-1 border-t border-line pt-3" style={{ '--c': me!.accent } as React.CSSProperties}>
      <button type="button" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle} className="glow flex min-w-0 flex-1 items-center gap-2.5 rounded-control p-1.5 text-left transition-colors hover:bg-hover">
        <span className="relative"><Avatar profile={me!} size={34} /><span className="absolute -right-1 -bottom-1"><PresenceDot state={state} size={11} ring="var(--bg)" /></span></span>
        <span className="grid min-w-0 leading-tight"><span className="truncate text-sm font-bold">{me!.display_name}</span><Swap className="text-xs text-faint">{me!.status || presenceLabel[state]}</Swap></span>
      </button>
      <button type="button" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} data-tip={theme === 'dark' ? 'Day' : 'Night'} onClick={(e) => set(theme === 'dark' ? 'light' : 'dark', centerOf(e.currentTarget))}
        className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-control text-muted transition-colors hover:bg-hover hover:text-text">
        <AnimatePresence mode="wait" initial={false}><m.span key={theme} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={{ duration: 0.18 }}>{theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}</m.span></AnimatePresence>
      </button>
      <IconButton icon={Settings} label="Settings" onClick={() => navigate('/settings')} />
      <AnimatePresence>
        {menu.open && <Menu anchor={menu.anchor} onClose={menu.close} side="top" label="Your account" items={[
          { label: me!.status ? 'Change status' : 'Set a status', icon: Smile, hint: me!.status || undefined, run: () => useUi.getState().open({ type: 'status' }) }, 'line',
          ...(['online', 'away', 'dnd', 'invisible'] as Presence[]).map((p) => ({ label: presenceLabel[p], hint: p === 'invisible' ? 'Others see you as offline' : p === 'dnd' ? 'No pop-up notifications' : undefined, checked: state === p, run: () => setPresence(p) })),
          'line', { label: 'Saved messages', icon: Bookmark, run: () => navigate('/saved') }, { label: 'Keyboard shortcuts', icon: Keyboard, run: () => useUi.getState().open({ type: 'shortcuts' }) }, { label: 'Your profile', icon: UserRound, run: () => navigate(`/u/${me!.username}`) }, { label: 'Use system theme', icon: Monitor, run: () => set('system') }, 'line', { label: 'Log out', icon: LogOut, run: () => void signOut() },
        ]} />}
      </AnimatePresence>
    </div>
  )
}

import { useMemo, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { ChevronDown, Hash, Lock, LogOut, Megaphone, MessagesSquare, Monitor, Moon, Plus, Search, Settings, ShieldCheck, Sun, UserRound } from 'lucide-react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { cx } from '@/lib/format'
import { spring } from '@/lib/motion'
import { centerOf, useTheme } from '@/lib/theme'
import type { Channel, Presence } from '@/lib/types'
import { saveSettings, signOut, useApp, useCan } from '@/store/app'
import { attempt, useUi } from '@/store/ui'
import { IconButton } from '@/ui/controls'
import { Menu, useAnchor } from '@/ui/overlays'
import { Avatar, PresenceDot, presenceLabel } from '@/ui/people'
import { NotificationBell } from './Notifications'
import { adminTabs } from '@/pages/admin/tabs'

export const channelIcon = (c: Channel) => (c.is_private ? Lock : c.kind === 'forum' ? MessagesSquare : c.is_locked ? Megaphone : Hash)

function ChannelLink({ channel: c, group }: { channel: Channel; group: string }) {
  const Icon = channelIcon(c), active = useLocation().pathname.split('/').slice(1, 3).join('/') === `c/${c.slug}`
  const loud = c.unread > 0 && !active
  return (
    <NavLink to={`/c/${c.slug}`} aria-label={`${c.name}${c.unread ? `, ${c.unread} unread` : ''}${c.mentions ? `, ${c.mentions} for you` : ''}`}
      className={cx('glow group relative flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[14.5px] transition-colors', active ? 'text-text' : loud ? 'font-semibold text-text' : 'text-muted hover:text-text')}>
      {active && <m.span layoutId={`channel-${group}`} transition={spring} className="absolute inset-0 -z-10 rounded-control border border-line bg-surface shadow-sheet" />}
      <Icon size={16} strokeWidth={2} className={cx('shrink-0 transition-colors', active ? 'tint' : 'text-faint')} />
      <span className="min-w-0 flex-1 truncate">{c.name}</span>
      <AnimatePresence initial={false}>
        {!active && c.mentions > 0 ? <m.span key="m" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={spring} className="num grid h-5 min-w-5 place-items-center rounded-md bg-accent px-1.5 text-[11px] font-bold text-on-accent">{c.mentions}</m.span>
          : loud && <m.span key="u" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={spring} className="h-3 w-2 rounded-[3px] bg-accent shadow-[0_0_10px_0_var(--accent)]" />}
      </AnimatePresence>
    </NavLink>
  )
}

function Group({ name, channels, id }: { name: string; channels: Channel[]; id: string }) {
  const key = `chat-closed-${name}`, [open, setOpen] = useState(() => localStorage.getItem(key) !== '1')
  const toggle = () => { setOpen(!open); try { localStorage.setItem(key, open ? '1' : '0') } catch { /* private mode */ } }
  const visible = open ? channels : channels.filter((c) => c.unread || c.mentions)
  return (
    <section className="mb-3">
      <button type="button" aria-expanded={open} onClick={toggle} className="flex h-8 w-full items-center gap-1.5 rounded-control px-2.5 text-[13px] font-medium text-faint transition-colors hover:text-text">
        <m.span animate={{ rotate: open ? 0 : -90 }} transition={spring}><ChevronDown size={14} /></m.span>{name}
      </button>
      <AnimatePresence initial={false}>
        {visible.map((c) => <m.div key={c.id} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}><ChannelLink channel={c} group={id} /></m.div>)}
      </AnimatePresence>
    </section>
  )
}

export function Sidebar({ id }: { id: string }) {
  const { channels, platform, me, permissions, openReports } = useApp(), manage = useCan('channels.manage')
  const groups = useMemo(() => { const map = new Map<string, Channel[]>(); for (const c of channels) map.set(c.category, [...(map.get(c.category) ?? []), c]); return [...map] }, [channels])
  const staff = adminTabs.some((t) => t.needs.some((p) => permissions.has(p)))
  return (
    <nav aria-label="Main" className="flex h-full flex-col">
      <header className="flex h-14 items-center justify-between pr-1 pl-2.5">
        <Link to="/" className="flex min-w-0 items-center gap-2.5"><img src="/icon.svg" alt="" className="size-7" /><span className="display truncate text-[19px]">{platform.name}</span></Link>
        <NotificationBell />
      </header>
      <button type="button" onClick={() => useUi.setState({ search: true, drawer: null })} className="glow mx-1 mb-3 flex h-10 items-center gap-2.5 rounded-control border border-line px-3 text-sm text-faint transition-colors hover:border-line-strong hover:text-muted">
        <Search size={16} /><span className="flex-1 text-left">Search</span><kbd className="hidden font-sans text-xs md:block">Ctrl K</kbd>
      </button>
      <div className="scroll-area -mr-1 min-h-0 flex-1 px-1 pr-2">
        {groups.map(([name, list]) => <Group key={name} id={id} name={name} channels={list} />)}
        {manage && <button type="button" onClick={() => useUi.getState().open({ type: 'channel' })} className="flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-[14.5px] text-faint transition-colors hover:bg-hover hover:text-text"><Plus size={16} />New channel</button>}
      </div>
      {staff && (
        <NavLink to="/admin" className={({ isActive }) => cx('glow mx-1 mt-2 flex h-10 items-center gap-2.5 rounded-control px-2.5 text-[14.5px] transition-colors', isActive ? 'border border-line bg-surface text-text' : 'text-muted hover:text-text')}>
          <ShieldCheck size={17} className="tint" /><span className="flex-1">{permissions.has('admin.access') ? 'Dashboard' : 'Moderation'}</span>
          {openReports > 0 && permissions.has('reports.manage') && <span className="num grid h-5 min-w-5 place-items-center rounded-md bg-accent px-1.5 text-[11px] font-bold text-on-accent">{openReports}</span>}
        </NavLink>
      )}
      {me && <Me />}
    </nav>
  )
}

function Me() {
  const { me, settings } = useApp(), menu = useAnchor(), navigate = useNavigate(), { theme, set } = useTheme()
  const setPresence = (presence: Presence) => void attempt(() => saveSettings({ presence }))
  const state = settings?.presence ?? 'online'
  return (
    <div className="mt-2 flex items-center gap-1 border-t border-line p-1 pt-2">
      <button type="button" aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle} className="glow flex min-w-0 flex-1 items-center gap-2.5 rounded-control p-1.5 text-left transition-colors hover:bg-hover">
        <span className="relative"><Avatar profile={me!} size={34} /><span className="absolute -right-0.5 -bottom-0.5"><PresenceDot state={state} size={10} ring="var(--bg)" /></span></span>
        <span className="grid min-w-0 leading-tight"><span className="truncate text-sm font-semibold">{me!.display_name}</span><span className="truncate text-xs text-faint">{presenceLabel[state]}</span></span>
      </button>
      <button type="button" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} data-tip={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={(e) => set(theme === 'dark' ? 'light' : 'dark', centerOf(e.currentTarget))}
        className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-control text-muted transition-colors hover:bg-hover hover:text-text">
        <AnimatePresence mode="wait" initial={false}><m.span key={theme} initial={{ rotate: -70, scale: 0.4, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} exit={{ rotate: 70, scale: 0.4, opacity: 0 }} transition={{ duration: 0.16 }}>{theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}</m.span></AnimatePresence>
      </button>
      <IconButton icon={Settings} label="Settings" onClick={() => navigate('/settings')} />
      <AnimatePresence>
        {menu.open && <Menu anchor={menu.anchor} onClose={menu.close} side="top" label="Your account" items={[
          ...(['online', 'away', 'dnd', 'invisible'] as Presence[]).map((p) => ({ label: presenceLabel[p], hint: p === 'invisible' ? 'Others see you as offline' : p === 'dnd' ? 'No pop-up notifications' : undefined, checked: state === p, run: () => setPresence(p) })),
          'line', { label: 'Your profile', icon: UserRound, run: () => navigate(`/u/${me!.username}`) }, { label: 'Use system theme', icon: Monitor, run: () => set('system') }, 'line', { label: 'Log out', icon: LogOut, run: () => void signOut() },
        ]} />}
      </AnimatePresence>
    </div>
  )
}

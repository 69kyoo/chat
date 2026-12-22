import { useEffect } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Bell, CheckCheck, Flag, Gavel, Shield } from 'lucide-react'
import { useNavigate } from 'react-router'
import { cx, timeAgo } from '@/lib/format'
import { spring } from '@/lib/motion'
import { loadNotifications, notificationLink, notificationTitle, readNotifications, useApp } from '@/store/app'
import { useProfiles } from '@/store/profiles'
import { toastError } from '@/store/ui'
import { IconButton } from '@/ui/controls'
import { Popover, useAnchor } from '@/ui/overlays'
import { UserAvatar } from '@/ui/people'

export function NotificationBell() {
  const count = useApp((s) => s.unreadNotifications), pop = useAnchor()
  return (
    <span className="relative">
      <IconButton icon={Bell} label={count ? `Notifications, ${count} unread` : 'Notifications'} aria-haspopup="dialog" aria-expanded={pop.open} active={pop.open} onClick={pop.toggle} />
      <AnimatePresence>{count > 0 && <m.span key={count} aria-hidden initial={{ scale: 0.3 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={spring} className="num pointer-events-none absolute top-0.5 right-0 grid h-[17px] min-w-[17px] place-items-center rounded-[5px] bg-accent px-1 text-[10.5px] font-bold text-on-accent">{count > 99 ? '99+' : count}</m.span>}</AnimatePresence>
      <AnimatePresence>{pop.open && <Panel anchor={pop.anchor} onClose={pop.close} />}</AnimatePresence>
    </span>
  )
}

function Panel({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const { notifications: list, unreadNotifications } = useApp(), navigate = useNavigate()
  useProfiles((s) => s.byId)
  useEffect(() => { loadNotifications().catch(toastError) }, [])
  return (
    <Popover anchor={anchor} onClose={onClose} label="Notifications" className="w-[360px] max-w-[calc(100vw-20px)]">
      <div className="flex h-14 items-center justify-between border-b border-line pr-2 pl-4"><h2 className="display text-[24px]">For you</h2>
        {unreadNotifications > 0 && <IconButton icon={CheckCheck} label="Mark all as read" onClick={() => void readNotifications()} />}</div>
      <div className="scroll-area max-h-[min(480px,70vh)] p-1.5">
        {!list ? [0, 1, 2].map((i) => <div key={i} className="flex gap-3 p-2.5"><div className="skeleton size-9" /><div className="grid flex-1 gap-2"><div className="skeleton h-3.5 w-3/5" /><div className="skeleton h-3 w-4/5" /></div></div>)
          : !list.length ? <p className="px-6 py-10 text-center text-sm text-muted">Nothing for you yet. When someone mentions you or replies to you, it shows up here.</p>
          : list.map((n) => {
            const Icon = n.kind === 'report' ? Flag : n.kind === 'role' ? Shield : Gavel, to = notificationLink(n)
            return (
              <button key={n.id} type="button" onClick={() => { void readNotifications(n.id); if (to) { onClose(); navigate(to) } }} className={cx('glow relative flex w-full items-start gap-3 rounded-[9px] p-2.5 text-left transition-colors hover:bg-hover', n.read_at && 'opacity-60')}>
                {n.actor_id ? <UserAvatar id={n.actor_id} size={36} /> : <span className="tint tint-bg grid size-9 shrink-0 place-items-center rounded-[9px]"><Icon size={17} /></span>}
                <span className="grid min-w-0 flex-1"><span className="text-sm leading-snug font-medium">{notificationTitle(n)}</span>
                  {(n.kind === 'mention' || n.kind === 'reply') && <span className="line-clamp-2 text-[13px] break-words text-muted">{n.body}</span>}<span className="text-xs text-faint">{timeAgo(n.created_at)}</span></span>
                {!n.read_at && <span className="absolute inset-y-3 left-0 w-[3px] rounded-full bg-accent" aria-label="Unread" />}
              </button>)
          })}
      </div>
    </Popover>
  )
}

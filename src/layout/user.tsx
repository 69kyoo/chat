import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { AtSign, Ban, Clock, Copy, Flag, RotateCcw, Shield, UserRound } from 'lucide-react'
import { Link } from 'react-router'
import { rpc, pictureUrl } from '@/lib/supabase'
import type { Profile, ProfileDetails } from '@/lib/types'
import { can, outranks, useApp } from '@/store/app'
import { attempt, toastOk, useUi } from '@/store/ui'
import { formatDate } from '@/lib/format'
import { Popover, type MenuItem } from '@/ui/overlays'
import { Avatar, PresenceDot, RoleBadge, UserName, presenceLabel } from '@/ui/people'

/** Every action the signed-in person may take on someone. Used by cards, profiles, member lists and the dashboard. */
export function userActions(user: Profile, navigate: (to: string) => void, opts: { profile?: boolean; done?: () => void } = {}): MenuItem[] {
  const { open } = useUi.getState(), above = outranks(user), self = user.id === useApp.getState().me?.id, done = opts.done
  return [
    opts.profile !== false && { label: 'View profile', icon: UserRound, run: () => navigate(`/u/${user.username}`) },
    { label: 'Copy username', icon: Copy, run: () => void navigator.clipboard.writeText(`@${user.username}`).then(() => toastOk('Username copied')) },
    'line',
    above && can('roles.manage') && { label: 'Change role', icon: Shield, run: () => open({ type: 'role', user, done }) },
    above && can('users.timeout') && { label: 'Time out', icon: Clock, run: () => open({ type: 'timeout', user, done }) },
    above && can('users.timeout') && { label: 'End timeout', icon: Clock, run: () => void attempt(() => rpc('remove_timeout', { p_user: user.id }), 'Timeout ended').then(done) },
    above && can('users.manage') && { label: 'Reset profile', icon: RotateCcw, run: () => open({ type: 'confirm', title: `Reset the profile of ${user.display_name}?`, body: 'Their name, bio and pictures go back to the defaults.', action: 'Reset profile', danger: true, run: async () => { await rpc('reset_profile', { p_user: user.id }); done?.() } }) },
    'line',
    !self && can('reports.create') && { label: 'Report', icon: Flag, danger: true, run: () => open({ type: 'report', user }) },
    above && can('users.ban') && { label: 'Ban', icon: Ban, danger: true, run: () => open({ type: 'ban', user, done }) },
  ]
}

export const Banner = ({ profile, className }: { profile?: Profile; className?: string }) => {
  const url = pictureUrl('banners', profile?.banner_path ?? null), c = profile?.accent ?? '#8fa6ad'
  return (
    <div className={className} style={{ background: `radial-gradient(120% 160% at 12% 0%, ${c}, transparent 62%), radial-gradient(90% 140% at 92% 110%, color-mix(in oklab, ${c} 55%, #3f93a8), transparent 70%), #21404b` }}>
      {url && <img src={url} alt="" className="size-full object-cover" />}
    </div>
  )
}

export function UserCard({ user, anchor, onClose }: { user: Profile; anchor: HTMLElement; onClose: () => void }) {
  const presence = useApp((s) => s.presence[user.id] ?? 'offline'), [details, setDetails] = useState<ProfileDetails | null>(null)
  useEffect(() => { let on = true; rpc<ProfileDetails>('get_profile', { p_username: user.username }).then((d) => on && setDetails(d)).catch(() => {}); return () => { on = false } }, [user.username])
  return (
    <Popover anchor={anchor} onClose={onClose} side="right" label={`About ${user.display_name}`} gap={12} className="w-[300px] overflow-hidden">
      <div style={{ '--c': user.accent } as React.CSSProperties}>
        <Banner profile={user} className="h-20" />
        <div className="px-4 pb-4">
          <div className="-mt-8 mb-2.5 flex items-end justify-between">
            <span className="rounded-[25px] bg-overlay p-1"><Avatar profile={user} size={64} /></span>
            <span className="flex items-center gap-1.5 pb-1 text-[13px] text-muted"><PresenceDot state={presence} size={10} ring="var(--overlay)" />{presenceLabel[presence]}</span>
          </div>
          <div className="flex min-w-0 items-center gap-2"><UserName profile={user} className="text-base" /><RoleBadge roleId={user.role_id} /></div>
          <p className="text-[13px] text-faint">@{user.username}</p>
          {user.bio && <p className="mt-2.5 line-clamp-4 text-sm leading-relaxed break-words whitespace-pre-line">{user.bio}</p>}
          <p className="mt-2.5 min-h-5 text-[13px] text-faint">Joined {formatDate(user.created_at)}{details?.activity ? `, ${details.activity.messages} messages` : ''}</p>
          <div className="mt-3 flex gap-2">
            <Link to={`/u/${user.username}`} onClick={onClose} className="glow flex h-9 flex-1 items-center justify-center gap-2 rounded-control border border-line-strong text-sm font-medium"><UserRound size={16} />View profile</Link>
            <button type="button" onClick={() => { onClose(); dispatchEvent(new CustomEvent('chat:mention', { detail: user.username })) }} className="glow flex h-9 flex-1 items-center justify-center gap-2 rounded-control border border-line-strong text-sm font-medium"><AtSign size={16} />Mention</button>
          </div>
        </div>
      </div>
    </Popover>
  )
}
/** Opens the card for whoever was clicked. */
export function useUserCard() {
  const [state, setState] = useState<{ user: Profile; anchor: HTMLElement } | null>(null)
  const close = useCallback(() => setState(null), [])
  const open = useCallback((user: Profile | undefined, anchor: HTMLElement) => { if (user) setState((s) => (s?.anchor === anchor ? null : { user, anchor })) }, [])
  return { open, card: <AnimatePresence>{state && <UserCard key={state.user.id} {...state} onClose={close} />}</AnimatePresence> }
}

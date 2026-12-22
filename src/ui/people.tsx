import { memo } from 'react'
import * as m from 'motion/react-m'
import { Crown, Gem, Shield, ShieldCheck } from 'lucide-react'
import { cx } from '@/lib/format'
import { pictureUrl } from '@/lib/supabase'
import type { Presence, Profile } from '@/lib/types'
import { useApp, useRole } from '@/store/app'
import { useProfile } from '@/store/profiles'
import { spring } from '@/lib/motion'

const initials = (name: string) => { const p = name.trim().split(/\s+/); return ([...p[0]][0] + (p[1] ? [...p[1]][0] : '')).toUpperCase() }
const presenceLabel: Record<string, string> = { online: 'Online', away: 'Away', dnd: 'Do not disturb', invisible: 'Invisible', offline: 'Offline' }
export { presenceLabel }

/** Shape carries the meaning too, so status does not depend on color alone. */
export function PresenceDot({ state, size = 12, ring = 'var(--surface)' }: { state: Presence | 'offline'; size?: number; ring?: string }) {
  const color = { online: '#4fcf94', away: '#f2b84b', dnd: '#f0736a', invisible: '#7f969e', offline: '#7f969e' }[state]
  return (
    <m.span key={state} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={spring} role="img" aria-label={presenceLabel[state]} className="block rounded-full" style={{ width: size, height: size, boxShadow: `0 0 0 2.5px ${ring}`, background: ring }}>
      <svg viewBox="0 0 12 12" width={size} height={size} className="block">
        {state === 'online' ? <circle cx="6" cy="6" r="6" fill={color} />
          : state === 'away' ? <path fill={color} d="M6 0a6 6 0 1 0 6 6A5 5 0 0 1 6 0Z" />
          : state === 'dnd' ? <path fill={color} fillRule="evenodd" d="M6 0a6 6 0 1 0 0 12A6 6 0 0 0 6 0ZM3.6 5h4.8a1 1 0 0 1 0 2H3.6a1 1 0 0 1 0-2Z" />
          : <circle cx="6" cy="6" r="4.5" fill="none" stroke={color} strokeWidth="2.6" />}
      </svg>
    </m.span>
  )
}

export const Avatar = memo(function Avatar({ profile, size = 40, status, ring }: { profile?: Profile; size?: number; status?: boolean; ring?: string }) {
  const presence = useApp((s) => (status && profile ? s.presence[profile.id] ?? 'offline' : null))
  const url = pictureUrl('avatars', profile?.avatar_path ?? null)
  const accent = profile?.accent ?? '#8fa6ad', dot = Math.max(9, Math.round(size * 0.28))
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      <span className="grid size-full place-items-center overflow-hidden font-bold select-none" style={{ borderRadius: size * 0.32, fontSize: size * 0.37, letterSpacing: '-.02em', background: `linear-gradient(150deg, ${accent}, color-mix(in oklab, ${accent} 68%, #12303a))`, color: '#10222a' }}>
        {url ? <img src={url} alt="" loading="lazy" decoding="async" width={size} height={size} className="size-full object-cover" /> : <span aria-hidden>{profile ? initials(profile.display_name) : ''}</span>}
      </span>
      {presence && <span className="absolute" style={{ right: -dot * 0.22, bottom: -dot * 0.22 }}><PresenceDot state={presence} size={dot} ring={ring} /></span>}
    </span>
  )
})
export const UserAvatar = ({ id, ...p }: { id: string | null | undefined; size?: number; status?: boolean; ring?: string }) => <Avatar profile={useProfile(id)} {...p} />

const roleIcon = { owner: Crown, administrator: ShieldCheck, moderator: Shield } as Record<string, typeof Crown>
/** Higher roles look weightier: owner is filled, administrator tinted, the rest outlined. Plain members have no badge. */
export const RoleBadge = memo(function RoleBadge({ roleId, always, compact }: { roleId?: string; always?: boolean; compact?: boolean }) {
  const role = useRole(roleId)
  if (!role || (role.id === 'user' && !always)) return null
  const Icon = roleIcon[role.id] ?? Gem
  return (
    <span style={{ '--c': role.color } as React.CSSProperties} data-tip={compact ? role.name : undefined}
      className={cx('inline-flex shrink-0 items-center gap-1 rounded-md align-middle text-[11px] leading-none font-semibold whitespace-nowrap', compact ? 'p-1' : 'px-1.5 py-1',
        role.id === 'owner' ? 'bg-[var(--c)] text-[#10222a] shadow-[0_0_14px_-3px_var(--c)]' : role.id === 'administrator' ? 'tint tint-bg' : 'tint border border-[color-mix(in_oklab,var(--c)_40%,transparent)]')}>
      {role.id !== 'user' && <Icon size={11} strokeWidth={2.6} aria-hidden />}{compact ? <span className="sr-only">{role.name}</span> : role.name}
    </span>
  )
})

export function UserName({ profile, className }: { profile?: Profile; className?: string }) {
  const role = useRole(profile?.role_id)
  if (!profile) return <span className="skeleton inline-block h-3.5 w-24" />
  return <span className={cx('truncate font-semibold', className, role && role.id !== 'user' && 'tint')} style={role && role.id !== 'user' ? ({ '--c': role.color } as React.CSSProperties) : undefined}>{profile.display_name}</span>
}

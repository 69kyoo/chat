import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { CalendarDays, Clock, Ellipsis, Pencil } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { formatDate, formatNumber, plural, timeAgo } from '@/lib/format'
import { rpc } from '@/lib/supabase'
import type { ProfileDetails } from '@/lib/types'
import { useApp } from '@/store/app'
import { useProfile } from '@/store/profiles'
import { Button, IconButton } from '@/ui/controls'
import { Empty, Tilt } from '@/ui/effects'
import { Menu, useAnchor } from '@/ui/overlays'
import { Avatar, PresenceDot, RoleBadge, UserName, presenceLabel } from '@/ui/people'
import { Banner, userActions } from '@/layout/user'
import { MobileNav } from '@/chat/ChannelPage'
import { PageLoading } from '@/layout/Shell'

export default function ProfilePage() {
  const { username = '' } = useParams(), navigate = useNavigate(), me = useApp((s) => s.me), [data, setData] = useState<ProfileDetails | null | undefined>(), [failed, setFailed] = useState(false), menu = useAnchor()
  const load = useCallback(() => { setFailed(false); rpc<ProfileDetails | null>('get_profile', { p_username: username }).then(setData).catch(() => setFailed(true)) }, [username])
  useEffect(() => { setData(undefined); load() }, [load])
  const live = useProfile(data?.profile.id), online = useApp((s) => (data ? s.presence[data.profile.id] : undefined))
  if (failed) return <Empty title="The profile did not load"><Button onClick={load}>Try again</Button></Empty>
  if (data === undefined) return <PageLoading />
  if (data === null) return <Empty title="No one here by that name" text="They may have changed their username."><Link to="/" className="tint font-medium hover:underline">Go to your channels</Link></Empty>
  const p = live ?? data.profile, presence = online ?? (data.presence === 'offline' ? 'offline' : data.presence), self = p.id === me?.id, a = data.activity
  return (
    <div className="scroll-area h-full" style={{ '--c': p.accent } as React.CSSProperties}>
      <div className="relative"><Banner profile={p} className="h-40 sm:h-60" /><div className="absolute top-3 left-4 rounded-control bg-overlay/80 px-2 md:hidden"><MobileNav /></div></div>
      <m.div initial="hide" animate="show" variants={{ show: { transition: { staggerChildren: 0.05 } } }} className="mx-auto max-w-4xl px-4 pb-16 sm:px-8">
        <m.div variants={{ hide: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }} className="-mt-14 flex flex-wrap items-end gap-x-5 gap-y-4 sm:-mt-16">
          <Tilt max={9}><span className="block rounded-[46px] bg-surface p-1.5 shadow-float"><Avatar profile={p} size={124} /></span></Tilt>
          <div className="min-w-0 flex-1 basis-56 pb-1"><h1 className="display flex flex-wrap items-center gap-x-3 gap-y-1 text-[28px]"><UserName profile={p} className="font-[650]!" /><RoleBadge roleId={p.role_id} always /></h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-4 text-muted"><span>@{p.username}</span><span className="flex items-center gap-2 text-sm"><PresenceDot state={presence} size={10} />{presenceLabel[presence]}</span></p></div>
          <div className="flex gap-2 pb-1.5">{self && <Button icon={Pencil} onClick={() => navigate('/settings/profile')}>Edit profile</Button>}<IconButton icon={Ellipsis} label="More" size={40} aria-haspopup="menu" className="border border-line-strong" onClick={menu.toggle} /></div>
        </m.div>
        {(data.banned || data.timeout_until) && <p className="mt-5 rounded-xl border border-[color-mix(in_oklab,var(--danger)_35%,transparent)] px-4 py-2.5 text-sm text-danger">{data.banned ? 'This member is banned.' : `Timed out until ${new Date(data.timeout_until!).toLocaleString()}.`}</p>}
        <div className="mt-8 grid items-start gap-x-12 gap-y-8 md:grid-cols-[1fr_300px]">
          <m.section variants={{ hide: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }} aria-label="About">
            <h2 className="mb-2 text-sm font-medium text-faint">About</h2>
            <p className="max-w-[62ch] text-[17px] leading-relaxed break-words whitespace-pre-line">{p.bio || <span className="text-muted">{self ? 'Your bio is empty. Tell people what you are into.' : `${p.display_name} has not written a bio yet.`}</span>}</p>
            <ul className="mt-6 grid gap-2 text-sm text-muted"><li className="flex items-center gap-2.5"><CalendarDays size={16} className="tint" />Joined {formatDate(p.created_at)}</li>{data.last_seen_at && presence === 'offline' && <li className="flex items-center gap-2.5"><Clock size={16} className="tint" />Last seen {timeAgo(data.last_seen_at)}</li>}</ul>
          </m.section>
          <m.section variants={{ hide: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }} aria-label="Activity">
            <h2 className="mb-3 text-sm font-medium text-faint">Last 12 weeks</h2>
            {a ? <><Lights days={a.days} />
              <dl className="mt-5 grid grid-cols-3 gap-3">{[['Messages', a.messages], ['Threads', a.threads], ['Reactions received', a.reactions]].map(([l, n]) => <div key={l}><dd className="text-xl font-semibold">{formatNumber(n as number)}</dd><dt className="text-[13px] leading-tight text-faint">{l}</dt></div>)}</dl></>
              : <p className="text-sm text-muted">{p.display_name} keeps their activity private.</p>}
          </m.section>
        </div>
      </m.div>
      <AnimatePresence>{menu.open && <Menu anchor={menu.anchor} onClose={menu.close} align="end" label="Member actions" items={userActions(p, navigate, { profile: false, done: load })} />}</AnimatePresence>
    </div>
  )
}
/** One window per day; the more someone wrote, the brighter it is. */
function Lights({ days }: { days: { day: string; count: number }[] }) {
  const max = Math.max(4, ...days.map((d) => d.count)), total = days.reduce((n, d) => n + d.count, 0)
  return <div role="img" aria-label={`${plural(total, 'message')} in the last 12 weeks`} className="grid grid-flow-col grid-rows-7 justify-between gap-1">{days.map((d) => <span key={d.day} data-tip={`${plural(d.count, 'message')} on ${formatDate(d.day)}`} className="h-[17px] w-[13px] rounded-[4px] transition-transform hover:scale-125" style={{ background: d.count ? `color-mix(in oklab, var(--c) ${30 + (70 * Math.sqrt(d.count)) / Math.sqrt(max)}%, var(--surface))` : 'var(--press)' }} />)}</div>
}

import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Count, Reveal } from '@/ui/text'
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
import { Avatar, PresenceDot, RoleBadge, presenceLabel } from '@/ui/people'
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
  const v = { hide: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }
  return (
    <div className="scroll-area h-full" style={{ '--c': p.accent } as React.CSSProperties}>
      <div className="relative"><Banner profile={p} big className="h-48 sm:h-72" /><div className="absolute top-3 left-4 rounded-control bg-surface px-2 md:hidden"><MobileNav /></div></div>
      <m.div initial="hide" animate="show" variants={{ show: { transition: { staggerChildren: 0.06 } } }} className="mx-auto max-w-5xl px-4 pb-20 sm:px-10">
        <m.div variants={v} className="-mt-16 flex flex-wrap items-end gap-x-6 gap-y-4 sm:-mt-20">
          <Tilt max={8}><span className="block rounded-[30px] bg-surface p-2 shadow-float"><Avatar profile={p} size={132} /></span></Tilt>
          <div className="flex flex-1 justify-end gap-2 pb-2">{self && <Button icon={Pencil} onClick={() => navigate('/settings/profile')}>Edit profile</Button>}<IconButton icon={Ellipsis} label="More" size={40} aria-haspopup="menu" className="border border-line-strong" onClick={menu.toggle} /></div>
        </m.div>
        <m.div variants={v} className="mt-6">
          <h1 className="flex flex-wrap items-center gap-x-4 gap-y-2"><Reveal by="char" delay={0.1} className="tint display text-[clamp(52px,8vw,104px)] break-words" text={p.display_name} /><RoleBadge roleId={p.role_id} always /></h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[15px] text-muted"><span className="font-semibold text-text">@{p.username}</span><span className="flex items-center gap-2"><PresenceDot state={presence} size={10} />{presenceLabel[presence]}</span>{p.status && <span className="font-medium text-text">“{p.status}”</span>}<span className="flex items-center gap-2"><CalendarDays size={15} />Joined {formatDate(p.created_at)}</span>{data.last_seen_at && presence === 'offline' && <span className="flex items-center gap-2"><Clock size={15} />Last seen {timeAgo(data.last_seen_at)}</span>}</p>
        </m.div>
        {(data.banned || data.timeout_until) && <p className="mt-6 border-l-4 border-danger py-1 pl-4 text-sm font-medium text-danger">{data.banned ? 'This member is banned.' : `Timed out until ${new Date(data.timeout_until!).toLocaleString()}.`}</p>}
        <div className="mt-12 grid items-start gap-x-16 gap-y-12 md:grid-cols-[1fr_320px]">
          <m.section variants={v} aria-label="About">
            <blockquote className="flex max-w-[34ch] gap-5 text-[clamp(22px,2.6vw,30px)] leading-snug font-medium break-words whitespace-pre-line"><span aria-hidden className="w-[5px] shrink-0 rounded-full bg-[var(--c)]" />{p.bio || <span className="text-muted">{self ? 'Your bio is empty. Tell people what you are into.' : `${p.display_name} has not written a bio yet.`}</span>}</blockquote>
          </m.section>
          <m.section variants={v} aria-label="Activity">
            {a ? <>
              <dl className="mb-7 grid grid-cols-3 border-y border-line py-4">{[['Messages', a.messages], ['Threads', a.threads], ['Reactions received', a.reactions]].map(([l, n], i) => <div key={l} className={`grid content-start ${i ? 'border-l border-line pl-4' : ''}`}><dd className="num text-[34px] leading-none font-[760]"><Count value={n as number} format={formatNumber} /></dd><dt className="mt-1 text-[13px] leading-tight text-faint">{l}</dt></div>)}</dl>
              <h2 className="quiet-label mb-3">Last 12 weeks</h2><Lights days={a.days} /></>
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
  return <div role="img" aria-label={`${plural(total, 'message')} in the last 12 weeks`} className="grid grid-flow-col grid-rows-7 justify-between gap-1">{days.map((d) => <span key={d.day} data-tip={`${plural(d.count, 'message')} on ${formatDate(d.day)}`} className="h-[18px] w-[14px] rounded-[3px] transition-transform hover:scale-125" style={{ background: d.count ? `color-mix(in oklab, var(--c) ${30 + (70 * Math.sqrt(d.count)) / Math.sqrt(max)}%, var(--surface))` : 'var(--press)' }} />)}</div>
}

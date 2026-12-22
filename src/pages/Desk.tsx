import { useEffect, useMemo, type ReactNode } from 'react'
import * as m from 'motion/react-m'
import { ArrowRight, Bookmark, CheckCheck, Keyboard, Smile } from 'lucide-react'
import { Link } from 'react-router'
import { cx, plural, timeAgo } from '@/lib/format'
import { soft } from '@/lib/motion'
import type { Profile } from '@/lib/types'
import { loadNotifications, markAllRead, notificationLink, useApp } from '@/store/app'
import { loadSaved, usePersonal } from '@/store/personal'
import { needProfiles, useProfiles } from '@/store/profiles'
import { attempt, useUi } from '@/store/ui'
import { Button } from '@/ui/controls'
import { Magnetic, MarginMark, Tilt } from '@/ui/effects'
import { Count, Reveal, Swap } from '@/ui/text'
import { mod } from '@/ui/more-dialogs'
import { Avatar, presenceLabel } from '@/ui/people'
import { MobileNav } from '@/chat/ChannelPage'

const greeting = (h: number) => (h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening')
const lastRoom = () => { try { return localStorage.getItem('chat-last-channel') } catch { return null } }
const reveal = { hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0, transition: soft } }

function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <m.section variants={reveal} className={cx('border-t border-line pt-5', className)}>
      <div className="mb-4 flex items-baseline justify-between gap-3"><Reveal as="h2" className="display text-[26px]" text={title} delay={0.15} />{aside}</div>
      {children}
    </m.section>
  )
}

/** The start page: what is waiting, who is here and what you kept. */
export default function Desk() {
  const { me, channels, presence, notifications, platform } = useApp(), byId = useProfiles((s) => s.byId)
  const { saved, recent } = usePersonal(), now = new Date()
  useEffect(() => { loadNotifications().catch(() => {}); loadSaved().catch(() => {}) }, [])
  const waiting = useMemo(() => channels.filter((c) => c.unread || c.mentions).sort((a, b) => b.mentions - a.mentions || b.unread - a.unread), [channels])
  const here = Object.keys(presence).filter((id) => id !== me?.id)
  useEffect(() => { needProfiles(here) }, [here.join()]) // eslint-disable-line
  const forYou = (notifications ?? []).filter((n) => n.kind === 'mention' || n.kind === 'reply').slice(0, 5)
  const continueIn = channels.find((c) => c.slug === lastRoom()) ?? channels[0]
  const recentRooms = recent.map((slug) => channels.find((c) => c.slug === slug)).filter((c) => !!c && c.slug !== continueIn?.slug).slice(0, 5)
  if (!me) return null
  return (
    <div className="scroll-area h-full">
      <div className="flex h-14 items-center px-4 md:hidden"><MobileNav /></div>
      <m.div initial="hidden" animate="show" transition={{ staggerChildren: 0.06 }} className="mx-auto grid max-w-[1180px] gap-10 px-5 pt-4 pb-16 sm:px-10 md:pt-12 lg:px-14">
        <m.header variants={reveal} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-muted">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 className="display mt-2 text-[clamp(42px,7vw,92px)] break-words"><Reveal text={`${greeting(now.getHours())},`} /> <Reveal by="char" delay={0.16} className="tint" style={{ '--c': me.accent } as React.CSSProperties} text={me.display_name} />.</h1>
            <Reveal as="p" delay={0.35} className="mt-4 block max-w-[52ch] text-[17px] leading-relaxed text-muted"
              text={waiting.length ? `${plural(waiting.length, 'room')} ${waiting.length === 1 ? 'has' : 'have'} something new for you in ${platform.name}.` : 'You are all caught up. Nothing new is waiting.'} />
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => useUi.getState().open({ type: 'status' })} className="group flex min-h-10 max-w-full items-center gap-2.5 rounded-control border border-line px-3 text-left text-[14px] transition-colors hover:border-line-strong">
                <Smile size={16} className="shrink-0 text-faint group-hover:text-text" />{me.status ? <span className="flex min-w-0"><span className="mr-1 shrink-0 text-faint">Status:</span><Swap className="min-w-0">{me.status}</Swap></span> : <span className="text-muted">Set a status</span>}
              </button>
              <button type="button" onClick={() => useUi.setState({ search: true })} className="hidden h-10 items-center gap-2 [@media(hover:hover)]:flex rounded-control px-3 text-[14px] text-muted transition-colors hover:bg-hover hover:text-text"><Keyboard size={16} />Press <kbd className="rounded-[5px] border border-b-2 border-line-strong px-1.5 text-[12px] font-semibold">{mod} K</kbd> to go anywhere</button>
            </div>
          </div>
          {continueIn && (
            <Magnetic strength={0.08}><Tilt max={6}><Link to={`/c/${continueIn.slug}`} style={{ '--c': 'var(--surface)' } as React.CSSProperties} className="glow group grid min-w-[240px] content-end gap-1 rounded-panel bg-text p-5 text-surface shadow-sheet">
              <span className="text-[13px] font-semibold opacity-70">Pick up where you left off</span>
              <span className="flex items-center justify-between gap-6"><span className="display truncate text-[34px]">{continueIn.name}</span><ArrowRight size={24} className="shrink-0 transition-transform duration-300 group-hover:translate-x-1.5" /></span>
              <span aria-hidden className="mt-2 h-1 w-14 rounded-full bg-accent transition-[width] duration-500 group-hover:w-24" />
            </Link></Tilt></Magnetic>
          )}
        </m.header>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
          <div className="grid content-start gap-10">
            <Section title="Waiting for you" aside={waiting.length > 0 && <Button size="sm" look="quiet" icon={CheckCheck} onClick={() => void attempt(markAllRead, 'Everything is marked as read')}>Mark all as read</Button>}>
              {waiting.length ? (
                <ol className="grid">
                  {waiting.map((c) => (
                    <m.li key={c.id} layout transition={soft} className="border-b border-line last:border-b-0">
                      <Link to={`/c/${c.slug}`} className="glow group relative -mx-2 flex items-baseline gap-4 rounded-[9px] px-2 py-3.5 pl-6 transition-colors">
                        <span aria-hidden className={cx('absolute top-4 bottom-4 left-2 w-[3px] rounded-full transition-colors', c.mentions ? 'bg-accent' : 'bg-line-strong group-hover:bg-text')} />
                        <span className="display min-w-0 flex-1 truncate text-[26px] transition-transform duration-300 group-hover:translate-x-1">{c.name}</span>
                        {c.mentions > 0 && <span className="tint shrink-0 text-[14px] font-bold"><Count value={c.mentions} /> for you</span>}
                        <span className="num shrink-0 text-[14px] text-muted"><Count value={Math.min(c.unread, 99)} format={(n) => (c.unread >= 100 && n === 99 ? '99+' : String(n))} /> new</span>
                      </Link>
                    </m.li>
                  ))}
                </ol>
              ) : <Calm text="Every room is read. New messages will gather here." />}
            </Section>

            <Section title="Mentions and replies" aside={forYou.length > 0 && <span className="text-[13px] text-faint">Latest {forYou.length}</span>}>
              {!notifications ? <Lines /> : forYou.length ? (
                <ol className="grid gap-1">
                  {forYou.map((n) => {
                    const who = byId[n.actor_id ?? ''], room = channels.find((c) => c.id === n.channel_id), to = notificationLink(n)
                    return (
                      <li key={n.id}>
                        <Link to={to ?? '#'} className={cx('grid gap-x-5 rounded-[9px] px-3 py-2.5 transition-colors hover:bg-hover sm:grid-cols-[150px_minmax(0,1fr)]', n.read_at && 'opacity-65')}>
                          <span className="grid content-start leading-tight sm:text-right" style={{ '--c': who?.accent } as React.CSSProperties}><b className="tint truncate text-[14.5px] font-bold">{who?.display_name ?? 'Someone'}</b><span className="text-[12px] text-faint">{n.kind === 'reply' ? 'replied' : 'mentioned you'}, {timeAgo(n.created_at)}</span></span>
                          <span className="min-w-0"><span className="line-clamp-2 text-[15px] break-words">{n.body}</span>{room && <span className="text-[12.5px] text-faint">in {room.name}</span>}</span>
                        </Link>
                      </li>)
                  })}
                </ol>
              ) : <Calm text="When someone mentions you or replies to you, it shows up here." />}
            </Section>
          </div>

          <aside className="grid content-start gap-10">
            <Section title="Here now" aside={<span className="num text-[13px] text-faint"><Count value={here.length + 1} /> online</span>}>
              <ul className="grid gap-1">
                {[me.id, ...here].slice(0, 8).map((id) => <Person key={id} profile={byId[id] ?? (id === me.id ? me : undefined)} state={presence[id] ?? 'online'} you={id === me.id} />)}
              </ul>
              {here.length > 7 && <p className="mt-2 pl-1 text-[13px] text-faint">and {here.length - 7} more</p>}
            </Section>

            <Section title="Saved" aside={<Link to="/saved" className="text-[13px] font-semibold text-muted underline-offset-4 hover:text-text hover:underline">All saved</Link>}>
              {!saved ? <Lines /> : saved.length ? (
                <ul className="grid gap-3">
                  {saved.slice(0, 3).map((s) => { const room = channels.find((c) => c.id === s.channel_id), who = byId[s.author_id ?? '']
                    return <li key={s.id}><Link to={`/c/${room?.slug}${s.thread_id ? `/t/${s.thread_id}` : ''}?m=${s.id}`} className="block border-l-[3px] py-0.5 pl-3 transition-colors hover:border-[var(--c)]" style={{ '--c': who?.accent, borderColor: 'var(--line-strong)' } as React.CSSProperties}><span className="line-clamp-2 text-[14.5px] break-words">{s.content}</span><span className="text-[12px] text-faint">{who?.display_name ?? 'Someone'} in {room?.name}</span></Link></li> })}
                </ul>
              ) : <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-muted"><Bookmark size={16} className="mt-0.5 shrink-0" />Save a message from its toolbar to keep it here.</p>}
            </Section>

            {recentRooms.length > 0 && (
              <Section title="Recently visited">
                <div className="flex flex-wrap gap-x-4 gap-y-1">{recentRooms.map((c) => <Link key={c!.id} to={`/c/${c!.slug}`} className="text-[17px] font-semibold text-muted underline decoration-line-strong decoration-2 underline-offset-[6px] transition-colors hover:text-text hover:decoration-[var(--c-accent-text)]">{c!.name}</Link>)}</div>
              </Section>
            )}
          </aside>
        </div>
      </m.div>
    </div>
  )
}

function Person({ profile: p, state, you }: { profile?: Profile; state: string; you?: boolean }) {
  if (!p) return <li className="flex items-center gap-3 p-1"><span className="skeleton size-8" /><span className="skeleton h-3 w-28" /></li>
  return (
    <li><Link to={`/u/${p.username}`} className="flex items-center gap-3 rounded-[9px] p-1 transition-colors hover:bg-hover" style={{ '--c': p.accent } as React.CSSProperties}>
      <Avatar profile={p} size={34} status />
      <span className="grid min-w-0 leading-tight"><span className="tint truncate text-[14.5px] font-bold">{p.display_name}{you && <span className="ml-1.5 font-medium text-faint">(you)</span>}</span><span className="truncate text-[12.5px] text-muted">{p.status || presenceLabel[state as 'online']}</span></span>
    </Link></li>
  )
}
const Calm = ({ text }: { text: string }) => <div className="flex items-center gap-4 py-2 text-[15px] text-muted"><MarginMark size={0.7} /><p className="max-w-[46ch]">{text}</p></div>
const Lines = () => <div className="grid gap-3 py-1" aria-busy="true"><div className="skeleton h-4 w-4/5" /><div className="skeleton h-4 w-3/5" /></div>

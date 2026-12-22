import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { ArrowLeft, Lock, LockOpen, Menu as MenuIcon, MessageSquare, Pin, PinOff, Search, SlidersHorizontal, SquarePen, Trash2, Users } from 'lucide-react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { cx, formatNumber, timeAgo } from '@/lib/format'
import { soft, spring } from '@/lib/motion'
import { rpc } from '@/lib/supabase'
import type { Channel, Message, Thread } from '@/lib/types'
import { loadThread, loadThreads, markRead, useApp, useCan, watchTyping } from '@/store/app'
import { roomKey, useMessages } from '@/store/messages'
import { useProfile, useProfiles } from '@/store/profiles'
import { attempt, toastError, useUi } from '@/store/ui'
import { Button, IconButton } from '@/ui/controls'
import { Empty } from '@/ui/effects'
import { useAnchor } from '@/ui/overlays'
import { Avatar } from '@/ui/people'
import { channelIcon } from '@/layout/Sidebar'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { MembersPanel, PinnedPanel } from './Panels'

const last = 'chat-last-channel'
export function Home() {
  const channels = useApp((s) => s.channels)
  let slug: string | null = null; try { slug = localStorage.getItem(last) } catch { /* private mode */ }
  const c = channels.find((x) => x.slug === slug) ?? channels.find((x) => x.slug === 'general') ?? channels[0]
  return c ? <Navigate to={`/c/${c.slug}`} replace /> : <Empty title="No channels yet" text="Channels you can see will appear here." />
}

export function MobileNav() { return <IconButton icon={MenuIcon} label="Open channels" tip={false} className="-ml-2 md:hidden" onClick={() => useUi.setState({ drawer: 'nav' })} /> }

export default function ChannelPage() {
  const { slug, threadId } = useParams(), channel = useApp((s) => s.channels.find((c) => c.slug === slug)), [params, setParams] = useSearchParams(), navigate = useNavigate()
  const thread = useApp((s) => (channel && threadId ? s.threads[channel.id]?.find((t) => t.id === threadId) : undefined)), [missing, setMissing] = useState(false)
  const pins = useAnchor(), { membersOpen, drawer } = useUi(), moderate = useCan('channels.moderate')
  useEffect(() => { setMissing(false); if (threadId) loadThread(threadId).then((t) => setMissing(!t)).catch(() => setMissing(true)) }, [threadId])
  useEffect(() => {
    if (!channel) return
    try { localStorage.setItem(last, channel.slug) } catch { /* private mode */ }
    const stop = watchTyping(channel.id)
    return () => { stop() }
  }, [channel?.id]) // eslint-disable-line
  useEffect(() => {
    if (!channel) return
    useApp.setState({ viewing: { channel: channel.id, thread: threadId ?? null } })
    if (document.hasFocus()) setTimeout(() => markRead(channel.id))
    return () => useApp.setState({ viewing: null })
  }, [channel?.id, threadId]) // eslint-disable-line
  if (!channel) return <div className="grid h-full place-items-center"><Empty title="This channel is not available" text="It may have been deleted or made private."><Link to="/" className="tint font-medium hover:underline">Go to your channels</Link></Empty></div>
  const Icon = channelIcon(channel), forum = channel.kind === 'forum' && !threadId
  return (
    <div className="flex h-full flex-col">
      <header className="flex min-h-[76px] shrink-0 items-center gap-2 border-b border-line px-4 py-3 sm:px-8">
        <MobileNav />
        {threadId && <IconButton icon={ArrowLeft} label={`Back to ${channel.name}`} className="-ml-2" onClick={() => navigate(`/c/${channel.slug}`)} />}
        <div className="grid min-w-0 flex-1">
          {threadId && <Link to={`/c/${channel.slug}`} className="w-fit truncate text-[13px] font-semibold text-faint hover:text-text">{channel.name}</Link>}
          <h1 className="display flex min-w-0 items-center gap-2 text-[30px]"><span className="truncate">{threadId ? thread?.title ?? '…' : channel.name}</span>{!threadId && channel.is_private && <Lock size={16} strokeWidth={2.4} aria-label="Private" className="shrink-0 text-faint" />}{!threadId && channel.is_locked && <Icon size={16} strokeWidth={2.4} aria-label="Announcements only" className="shrink-0 text-faint" />}</h1>
          {!threadId && channel.topic && <p className="truncate text-[13.5px] text-muted">{channel.topic}</p>}
        </div>
        {thread && <ThreadTools thread={thread} slug={channel.slug} />}
        {moderate && !threadId && <IconButton icon={SlidersHorizontal} label="Moderate channel" onClick={() => useUi.getState().open({ type: 'moderate-channel', channel })} />}
        {!forum && <IconButton icon={Pin} label="Pinned messages" active={pins.open} onClick={pins.toggle} />}
        <IconButton icon={Search} label="Search" className="hidden sm:grid" onClick={() => useUi.setState({ search: true })} />
        <HereNow open={membersOpen} onClick={() => { if (matchMedia('(min-width: 1024px)').matches) useUi.setState({ membersOpen: !membersOpen }); else useUi.setState({ drawer: 'members' }) }} />
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <m.div key={channel.id + (threadId ?? '')} className="flex h-full flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
              {forum ? <Forum channel={channel} /> : missing ? <Empty title="This thread is gone" text="Its author or a moderator deleted it."><Link to={`/c/${channel.slug}`} className="tint font-medium hover:underline">Back to {channel.name}</Link></Empty>
                : (!threadId || thread) && <Conversation channel={channel} thread={thread ?? null} target={params.get('m')} onTargetShown={() => setParams({}, { replace: true })} />}
            </m.div>
          </AnimatePresence>
        </div>
        <m.div initial={false} animate={{ width: membersOpen ? 289 : 0 }} transition={soft} className="hidden shrink-0 overflow-hidden border-l border-line lg:block" inert={!membersOpen}><MembersPanel channel={channel} /></m.div>
      </div>
      <AnimatePresence>
        {drawer === 'members' && <m.div key="members" className="fixed inset-0 z-30 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><div className="absolute inset-0 bg-[color-mix(in_oklab,var(--bg)_70%,transparent)]" onClick={() => useUi.setState({ drawer: null })} />
          <m.div initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={soft} className="absolute inset-y-0 right-0 max-w-[88vw] border-l border-line bg-surface shadow-float"><MembersPanel channel={channel} /></m.div></m.div>}
      </AnimatePresence>
      <AnimatePresence>{pins.open && <PinnedPanel channel={channel} thread={threadId ?? null} anchor={pins.anchor} onClose={pins.close} onJump={(x) => { pins.close(); setParams({ m: x.id }, { replace: true }) }} />}</AnimatePresence>
    </div>
  )
}

/** The people in the room right now, as a short stack of faces. Opens the room notes. */
function HereNow({ open, onClick }: { open: boolean; onClick: () => void }) {
  const presence = useApp((s) => s.presence), byId = useProfiles((s) => s.byId)
  const here = Object.keys(presence).map((id) => byId[id]).filter(Boolean)
  return (
    <button type="button" onClick={onClick} aria-pressed={open} aria-label={open ? 'Hide room notes' : `Room notes, ${here.length} online`} data-tip="People and notes"
      className={cx('ml-1 flex h-10 shrink-0 items-center gap-2 rounded-control pr-2.5 pl-1.5 transition-colors hover:bg-hover', open && 'bg-press')}>
      <span className="flex">{here.slice(0, 3).map((p, i) => <span key={p.id} className="-ml-1.5 rounded-[9px] border-2 border-surface first:ml-0" style={{ zIndex: 3 - i }}><Avatar profile={p} size={26} /></span>)}{!here.length && <Users size={18} className="text-muted" />}</span>
      <span className="num hidden text-[13px] font-bold sm:block">{here.length}<span className="ml-1 font-medium text-faint">online</span></span>
    </button>
  )
}

function Conversation({ channel, thread, target, onTargetShown }: { channel: Channel; thread: Thread | null; target: string | null; onTargetShown: () => void }) {
  const [replyTo, setReplyTo] = useState<Message | null>(null), [editing, setEditing] = useState<string | null>(null), cancel = useCallback(() => setReplyTo(null), [])
  const editLast = () => { const { me } = useApp.getState(), mine = useMessages.getState().rooms[roomKey(channel.id, thread?.id ?? null)]?.items.filter((x) => x.author_id === me?.id && !x.state).at(-1); if (mine) setEditing(mine.id) }
  return <><MessageList channel={channel} thread={thread} target={target} onTargetShown={onTargetShown} onReply={setReplyTo} editing={editing} onEdit={setEditing} /><Composer channel={channel} thread={thread} replyTo={replyTo} onCancelReply={cancel} onEditLast={editLast} /></>
}

function ThreadTools({ thread: t, slug }: { thread: Thread; slug: string }) {
  const lock = useCan('channels.moderate'), pin = useCan('messages.pin'), any = useCan('messages.delete_any'), me = useApp((s) => s.me?.id), navigate = useNavigate()
  const act = (action: string, ok: string) => void attempt(() => rpc('moderate_thread', { p_thread: t.id, p_action: action }), ok)
  return (
    <>
      {pin && <IconButton icon={t.is_pinned ? PinOff : Pin} label={t.is_pinned ? 'Unpin thread' : 'Pin thread to the top'} onClick={() => act(t.is_pinned ? 'unpin' : 'pin', t.is_pinned ? 'Thread unpinned' : 'Thread pinned')} />}
      {lock && <IconButton icon={t.is_locked ? LockOpen : Lock} label={t.is_locked ? 'Unlock thread' : 'Lock thread'} onClick={() => act(t.is_locked ? 'unlock' : 'lock', t.is_locked ? 'Thread unlocked' : 'Thread locked')} />}
      {(any || (t.author_id === me && !t.reply_count)) && <IconButton icon={Trash2} label="Delete thread" onClick={() => useUi.getState().open({ type: 'confirm', title: 'Delete this thread?', body: 'All of its messages are deleted too. This cannot be undone.', action: 'Delete thread', danger: true, run: async () => { await rpc('moderate_thread', { p_thread: t.id, p_action: 'delete' }); navigate(`/c/${slug}`) } })} />}
    </>
  )
}

function Forum({ channel }: { channel: Channel }) {
  const threads = useApp((s) => s.threads[channel.id]), [state, setState] = useState<'loading' | 'ready' | 'error'>('loading'), [more, setMore] = useState(false), create = useCan('threads.create'), moderate = useCan('channels.moderate')
  const load = useCallback((offset = 0) => loadThreads(channel.id, offset).then((x) => { setMore(x); setState('ready') }).catch((e) => (offset ? toastError(e) : setState('error'))), [channel.id])
  useEffect(() => { void load() }, [load])
  const start = create && (!channel.is_locked || moderate) && <Button look="primary" icon={SquarePen} onClick={() => useUi.getState().open({ type: 'thread', channel })}>Start a thread</Button>
  return (
    <div className="scroll-area h-full"><div className="mx-auto max-w-4xl px-4 py-10 sm:px-8">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4"><div><h2 className="display text-[clamp(44px,7vw,80px)]">{channel.name}</h2><p className="mt-2 max-w-[56ch] text-[17px] text-muted">{channel.topic}</p></div>{start}</div>
      {state === 'loading' ? [0, 1, 2].map((i) => <div key={i} className="skeleton mb-3 h-24" />) : state === 'error' ? <Empty title="Threads did not load"><Button onClick={() => void load()}>Try again</Button></Empty>
        : !threads?.length ? <Empty title="No threads yet" text="Ask a question or share something worth a longer talk." />
        : <div className="grid border-t border-line"><AnimatePresence initial={false}>{threads.map((t) => <ThreadCard key={t.id} thread={t} slug={channel.slug} />)}</AnimatePresence>{more && <Button className="mt-2 justify-self-center" onClick={() => void load(threads.length)}>Show older threads</Button>}</div>}
    </div></div>
  )
}
function ThreadCard({ thread: t, slug }: { thread: Thread; slug: string }) {
  const author = useProfile(t.author_id)
  return (
    <m.div layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={spring}>
      <Link to={`/c/${slug}/t/${t.id}`} style={{ '--c': author?.accent } as React.CSSProperties} className="glow group grid gap-x-6 gap-y-2 border-b border-line px-2 py-5 transition-colors hover:bg-hover sm:grid-cols-[1fr_150px] sm:px-4">
        <span className="grid min-w-0 gap-1.5"><span className="flex items-start gap-2.5"><span className="display min-w-0 text-[26px] break-words transition-[font-stretch] duration-300 group-hover:[font-stretch:88%]">{t.title}</span>{t.is_pinned && <Pin size={15} className="tint mt-2 shrink-0" aria-label="Pinned" />}{t.is_locked && <Lock size={15} className="mt-2 shrink-0 text-faint" aria-label="Locked" />}</span>
          <span className="line-clamp-2 max-w-[62ch] text-[15px] leading-relaxed break-words text-muted">{t.excerpt}</span>
          <span className="flex items-center gap-2 text-[13px]"><Avatar profile={author} size={20} /><span className="tint font-semibold">{author?.display_name ?? 'Deleted member'}</span></span></span>
        <span className="flex gap-5 text-[13px] text-faint sm:grid sm:content-start sm:justify-items-end sm:gap-1 sm:text-right"><span className="flex items-baseline gap-1.5"><span className="num text-[26px] leading-none font-bold text-text sm:text-[32px]">{formatNumber(t.reply_count)}</span><span className="sr-only">replies</span><MessageSquare size={14} aria-hidden /></span><span>Active {timeAgo(t.last_activity_at)}</span></span>
      </Link>
    </m.div>
  )
}

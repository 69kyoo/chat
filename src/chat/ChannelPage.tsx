import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { ArrowLeft, Lock, LockOpen, Menu as MenuIcon, MessageSquare, Pin, PinOff, Search, SlidersHorizontal, SquarePen, Trash2, Users } from 'lucide-react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { formatNumber, timeAgo } from '@/lib/format'
import { soft, spring } from '@/lib/motion'
import { rpc } from '@/lib/supabase'
import type { Channel, Message, Thread } from '@/lib/types'
import { loadThread, loadThreads, markRead, useApp, useCan, watchTyping } from '@/store/app'
import { roomKey, useMessages } from '@/store/messages'
import { useProfile } from '@/store/profiles'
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
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4 sm:px-6">
        <MobileNav />
        {threadId ? <IconButton icon={ArrowLeft} label={`Back to ${channel.name}`} className="-ml-2" onClick={() => navigate(`/c/${channel.slug}`)} /> : <Icon size={18} className="tint shrink-0" />}
        <div className="flex min-w-0 flex-1 items-baseline gap-3"><h1 className="display truncate text-[17px]">{threadId ? thread?.title ?? '…' : channel.name}</h1>{!threadId && !forum && channel.topic && <p className="hidden truncate text-sm text-faint lg:block">{channel.topic}</p>}</div>
        {thread && <ThreadTools thread={thread} slug={channel.slug} />}
        {moderate && !threadId && <IconButton icon={SlidersHorizontal} label="Moderate channel" onClick={() => useUi.getState().open({ type: 'moderate-channel', channel })} />}
        {!forum && <IconButton icon={Pin} label="Pinned messages" active={pins.open} onClick={pins.toggle} />}
        <IconButton icon={Search} label="Search" className="hidden sm:grid" onClick={() => useUi.setState({ search: true })} />
        <IconButton icon={Users} label={membersOpen ? 'Hide members' : 'Show members'} active={membersOpen} className="hidden lg:grid" onClick={() => useUi.setState({ membersOpen: !membersOpen })} />
        <IconButton icon={Users} label="Members" tip={false} className="lg:hidden" onClick={() => useUi.setState({ drawer: 'members' })} />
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
        <m.div initial={false} animate={{ width: membersOpen ? 249 : 0 }} transition={soft} className="hidden shrink-0 overflow-hidden border-l border-line lg:block" inert={!membersOpen}><MembersPanel channel={channel} /></m.div>
      </div>
      <AnimatePresence>
        {drawer === 'members' && <m.div key="members" className="fixed inset-0 z-30 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><div className="absolute inset-0 bg-black/45 backdrop-blur-[3px]" onClick={() => useUi.setState({ drawer: null })} />
          <m.div initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={soft} className="absolute inset-y-0 right-0 border-l border-line bg-surface"><MembersPanel channel={channel} /></m.div></m.div>}
      </AnimatePresence>
      <AnimatePresence>{pins.open && <PinnedPanel channel={channel} thread={threadId ?? null} anchor={pins.anchor} onClose={pins.close} onJump={(x) => { pins.close(); setParams({ m: x.id }, { replace: true }) }} />}</AnimatePresence>
    </div>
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
    <div className="scroll-area h-full"><div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h2 className="display text-[26px]">{channel.name}</h2><p className="mt-1 text-muted">{channel.topic}</p></div>{start}</div>
      {state === 'loading' ? [0, 1, 2].map((i) => <div key={i} className="skeleton mb-2.5 h-28 rounded-2xl!" />) : state === 'error' ? <Empty title="Threads did not load"><Button onClick={() => void load()}>Try again</Button></Empty>
        : !threads?.length ? <Empty title="No threads yet" text="Ask a question or share something worth a longer talk." />
        : <div className="grid gap-2.5"><AnimatePresence initial={false}>{threads.map((t) => <ThreadCard key={t.id} thread={t} slug={channel.slug} />)}</AnimatePresence>{more && <Button className="mt-2 justify-self-center" onClick={() => void load(threads.length)}>Show older threads</Button>}</div>}
    </div></div>
  )
}
function ThreadCard({ thread: t, slug }: { thread: Thread; slug: string }) {
  const author = useProfile(t.author_id)
  return (
    <m.div layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={spring}>
      <Link to={`/c/${slug}/t/${t.id}`} style={{ '--c': author?.accent } as React.CSSProperties} className="glow flex gap-4 rounded-2xl border border-line p-4 transition-colors hover:border-line-strong sm:p-5">
        <Avatar profile={author} size={42} />
        <span className="grid min-w-0 flex-1 gap-1"><span className="flex items-center gap-2 text-[16px] leading-snug font-semibold">{t.is_pinned && <Pin size={14} className="tint shrink-0" aria-label="Pinned" />}{t.is_locked && <Lock size={14} className="shrink-0 text-faint" aria-label="Locked" />}<span className="min-w-0 break-words">{t.title}</span></span>
          <span className="line-clamp-2 text-sm leading-relaxed break-words text-muted">{t.excerpt}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-faint"><span className="font-medium text-muted">{author?.display_name ?? 'Deleted member'}</span><span className="flex items-center gap-1.5"><MessageSquare size={14} /><span className="num">{formatNumber(t.reply_count)}</span><span className="sr-only">replies</span></span><span>Active {timeAgo(t.last_activity_at)}</span></span></span>
      </Link>
    </m.div>
  )
}

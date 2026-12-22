import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { ArrowDown } from 'lucide-react'
import { formatDay, isSameDay, plural } from '@/lib/format'
import { spring } from '@/lib/motion'
import type { Channel, Message, Thread } from '@/lib/types'
import { useApp } from '@/store/app'
import { loadAround, loadNewer, loadOlder, loadRoom, roomKey, useMessages } from '@/store/messages'
import { toastError, useUi } from '@/store/ui'
import { Button } from '@/ui/controls'
import { Empty } from '@/ui/effects'
import { useUserCard } from '@/layout/user'
import { MessageItem } from './MessageItem'

const Loading = () => (
  <div aria-busy="true" aria-label="Loading messages" className="grid gap-6 px-6 py-4">{[52, 78, 40, 66, 58, 30].map((w, i) => <div key={i} className="flex gap-3.5" style={{ opacity: 1 - i * 0.13 }}><div className="skeleton size-10 !rounded-[13px]" /><div className="grid flex-1 content-start gap-2 pt-1"><div className="skeleton h-3.5 w-28" /><div className="skeleton h-3.5" style={{ width: `${w}%` }} /></div></div>)}</div>
)

export function MessageList({ channel, thread, target, onTargetShown, onReply, editing, onEdit }: { channel: Channel; thread: Thread | null; target: string | null; onTargetShown: () => void; onReply: (m: Message) => void; editing: string | null; onEdit: (id: string | null) => void }) {
  const threadId = thread?.id ?? null, room = useMessages((s) => s.rooms[roomKey(channel.id, threadId)]), me = useApp((s) => s.me?.id)
  const scroller = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null), pinned = useRef(true), lastTop = useRef(0), edge = useRef<{ first?: string; last?: string; height: number }>({ height: 0 })
  const [away, setAway] = useState(false), [missed, setMissed] = useState(0), [flash, setFlash] = useState<string | null>(null), { open, card } = useUserCard()
  // Where "new" starts is fixed when the conversation opens.
  const [readUntil] = useState(() => (channel.unread ? channel.last_read_at : null))
  const items = room?.items ?? []

  useEffect(() => { if (!target) void loadRoom(channel.id, threadId) }, [channel.id, threadId, target])

  const jump = useCallback(async (id: string) => {
    try {
      pinned.current = false
      if (!(await loadAround(channel.id, threadId, id))) { useUi.getState().toast({ tone: 'error', title: 'That message no longer exists.' }); return }
      setTimeout(() => {
        document.getElementById(`m-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        setFlash(id); setTimeout(() => setFlash(null), 2300)
      }, 60)
    } catch (e) { toastError(e) }
  }, [channel.id, threadId])
  useEffect(() => { if (target) void jump(target).finally(onTargetShown) }, [target]) // eslint-disable-line

  const toBottom = (smooth = false) => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !items.length) return
    const first = items[0].id, last = items.at(-1)!, before = edge.current
    if (before.first && before.first !== first && before.last === last.id) el.scrollTop += el.scrollHeight - before.height // older messages were added above
    else if (before.last !== last.id) {
      if (pinned.current || (last.author_id === me && last.fresh)) { pinned.current = true; toBottom(!!before.last && last.fresh) }
      else if (before.last && last.fresh) setMissed((n) => n + 1)
    }
    edge.current = { first, last: last.id, height: el.scrollHeight }
  }, [items, me])
  useEffect(() => { // Reactions, pictures and the editor change heights; stay at the bottom if we were there.
    if (!content.current || !scroller.current) return
    const ro = new ResizeObserver(() => { if (pinned.current) toBottom(); edge.current.height = scroller.current?.scrollHeight ?? 0 })
    ro.observe(content.current); ro.observe(scroller.current)
    return () => ro.disconnect()
  }, [room?.status])

  const onScroll = () => {
    const el = scroller.current!, gap = el.scrollHeight - el.scrollTop - el.clientHeight
    // Content that grows also moves the end away; only a person scrolling up lets go of it.
    if (gap < 60) pinned.current = !room?.hasNewer; else if (el.scrollTop < lastTop.current - 2) pinned.current = false
    lastTop.current = el.scrollTop; setAway(gap > 320 || !!room?.hasNewer); if (pinned.current) setMissed(0)
    if (el.scrollTop < 500) void loadOlder(channel.id, threadId)
    if (gap < 300 && room?.hasNewer) void loadNewer(channel.id, threadId)
  }
  const rows = useMemo(() => {
    const firstNew = readUntil ? items.findIndex((x) => x.author_id !== me && x.created_at > readUntil) : -1
    return items.map((msg, i) => {
    const prev = items[i - 1], day = !prev || !isSameDay(prev.created_at, msg.created_at), isNew = i === firstNew
    return { msg, day, isNew, grouped: !day && !isNew && !msg.reply_to && prev.author_id === msg.author_id && +new Date(msg.created_at) - +new Date(prev.created_at) < 5 * 60_000 }
    })
  }, [items, me, readUntil])

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} tabIndex={0} role="log" aria-label={`Messages in ${thread?.title ?? channel.name}`} className="scroll-area flex h-full flex-col outline-none [overflow-anchor:none]">
        <div className="flex-1" />
        {!room || room.status === 'loading' ? <Loading />
          : room.status === 'error' ? <Empty title="Messages did not load" text="Check your connection, then try again."><Button onClick={() => void loadRoom(channel.id, threadId, true)}>Try again</Button></Empty>
          : <div ref={content} className="pt-6 pb-3">
            {room.hasOlder ? <div className="grid h-10 place-items-center text-[13px] text-faint">{room.busy ? 'Loading older messages' : ''}</div>
              : !thread && <div className="px-6 pt-10 pb-4"><h2 className="display text-[26px]">{channel.name}</h2><p className="mt-1 max-w-[60ch] text-muted">{items.length ? `This is the beginning of the channel. ${channel.topic}` : 'No messages yet. Write the first one.'}</p></div>}
            <AnimatePresence initial={false}>
              {rows.flatMap(({ msg, day, isNew, grouped }) => [
                (day || isNew) && <div key={`d-${msg.id}`} role="separator" className="flex items-center gap-4 px-6 pt-6 pb-1 text-[13px] font-medium text-faint">
                  <span className={`h-px flex-1 ${isNew ? 'bg-accent opacity-60' : 'bg-line'}`} />{day && formatDay(msg.created_at)}{isNew && <span className="tint font-semibold">New</span>}<span className={`h-px flex-1 ${isNew ? 'bg-accent opacity-60' : 'bg-line'}`} /></div>,
                <MessageItem key={msg.id} message={msg} grouped={grouped} editing={editing === msg.id} flash={flash === msg.id} onReply={onReply} onEdit={onEdit} openCard={open} onJump={jump} />,
              ])}
            </AnimatePresence>
          </div>}
      </div>
      <AnimatePresence>
        {(away || missed > 0) && (
          <m.div key="jump" initial={{ opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.9 }} transition={spring} className="absolute inset-x-0 bottom-3 flex justify-center">
            <button type="button" className="float-panel flex h-9 items-center gap-2 rounded-full! px-4 text-[13px] font-medium" onClick={async () => { setMissed(0); if (room?.hasNewer) { await loadRoom(channel.id, threadId, true); pinned.current = true; setTimeout(() => toBottom(), 30) } else { pinned.current = true; toBottom(true) } }}><ArrowDown size={15} className="tint" />{missed ? plural(missed, 'new message') : 'Jump to latest'}</button>
          </m.div>
        )}
      </AnimatePresence>
      {card}
    </div>
  )
}

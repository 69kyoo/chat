import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { ArrowUp, Clock, Lock, Smile, X } from 'lucide-react'
import { cx, duration, formatNumber } from '@/lib/format'
import { quick, spring } from '@/lib/motion'
import { read, supabase } from '@/lib/supabase'
import type { Channel, Message, Profile, Thread } from '@/lib/types'
import { sendTyping, stopTyping, useApp, useCan } from '@/store/app'
import { roomKey, sendMessage, setDraft, useMessages } from '@/store/messages'
import { nameOf, putProfiles, useProfiles } from '@/store/profiles'
import { IconButton } from '@/ui/controls'
import { Magnetic } from '@/ui/effects'
import { useAnchor } from '@/ui/overlays'
import { Avatar } from '@/ui/people'

const EmojiPicker = lazy(() => import('./EmojiPicker'))
const noTyping: { user: string; thread: string | null; until: number }[] = []

export function TypingLine({ channel, thread }: { channel: string; thread: string | null }) {
  const list = useApp((s) => s.typing[channel] ?? noTyping).filter((t) => t.thread === thread)
  useProfiles((s) => (list.length ? s.byId : null))
  const names = list.slice(0, 3).map((t) => nameOf(t.user))
  const text = list.length > 3 ? 'Several people are typing' : `${names.join(names.length > 2 ? ', ' : ' and ')} ${names.length === 1 ? 'is' : 'are'} typing`
  return (
    <div aria-live="polite" className="h-6 px-1 text-[13px] text-muted">
      <AnimatePresence>{list.length > 0 && <m.span initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 5 }} transition={quick} className="flex items-center gap-2"><span aria-hidden className="flex gap-1">{[0, 1, 2].map((i) => <i key={i} className="h-2 w-[5px] rounded-[2px] bg-accent" style={{ animation: `typing 1.1s ${i * 0.14}s infinite` }} />)}</span>{text}</m.span>}</AnimatePresence>
    </div>
  )
}

/** Counts down to a moment and returns the seconds left. */
function useCountdown(until: number) {
  const [, tick] = useState(0), left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => tick((n) => n + 1), Math.min(1000, until - Date.now())); return () => clearTimeout(t) })
  return left
}

export function Composer({ channel, thread, replyTo, onCancelReply, onEditLast }: { channel: Channel; thread: Thread | null; replyTo: Message | null; onCancelReply: () => void; onEditLast: () => void }) {
  const threadId = thread?.id ?? null, key = roomKey(channel.id, threadId), text = useMessages((s) => s.drafts[key] ?? ''), setText = (t: string) => setDraft(key, t)
  const { me, timeout, platform } = useApp(), maySend = useCan('messages.send'), mayModerate = useCan('channels.moderate'), replyAuthor = useProfiles((s) => s.byId[replyTo?.author_id ?? ''])
  const area = useRef<HTMLTextAreaElement>(null), emoji = useAnchor(), [notice, setNotice] = useState(''), [waitUntil, setWaitUntil] = useState(0)
  const [query, setQuery] = useState<string | null>(null), [people, setPeople] = useState<Profile[]>([]), [index, setIndex] = useState(0)
  const muted = useCountdown(timeout ? +new Date(timeout.until) : 0), wait = useCountdown(waitUntil)
  const locked = (channel.is_locked || thread?.is_locked) && !mayModerate, over = text.length - platform.max_message_length

  useLayoutEffect(() => { const el = area.current; if (el) { el.style.height = '0'; el.style.height = `${Math.min(el.scrollHeight, 220)}px` } }, [text, muted, locked])
  useEffect(() => { if (matchMedia('(hover: hover)').matches) area.current?.focus() }, [key, replyTo])
  useEffect(() => {
    const on = (e: Event) => { const now = useMessages.getState().drafts[key] ?? ''; setDraft(key, `${now}${now && !now.endsWith(' ') ? ' ' : ''}@${(e as CustomEvent).detail} `); area.current?.focus() }
    addEventListener('chat:mention', on); return () => removeEventListener('chat:mention', on)
  }, [key])
  useEffect(() => {
    if (query === null) return setPeople([])
    const local = Object.values(useProfiles.getState().byId).filter((p) => p.username.startsWith(query) || p.display_name.toLowerCase().startsWith(query)).slice(0, 6)
    setPeople(local); setIndex(0)
    if (!query || local.length >= 6) return
    let on = true
    const t = setTimeout(() => void read<Profile[]>(supabase.from('profiles').select('*').ilike('username', `${query}*`).limit(6)).then((list) => { if (!on) return; putProfiles(list); setPeople([...local, ...list.filter((p) => !local.some((l) => l.id === p.id))].slice(0, 6)) }).catch(() => {}), 160)
    return () => { on = false; clearTimeout(t) }
  }, [query])

  const findMention = (value: string, caret: number) => setQuery(value.slice(0, caret).match(/(?:^|\s)@([\p{L}0-9_]{0,20})$/u)?.[1].toLowerCase() ?? null)
  const insert = (value: string, dropBefore = 0) => {
    const el = area.current!, at = el.selectionStart, next = text.slice(0, at - dropBefore) + value + text.slice(el.selectionEnd)
    setText(next); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(at - dropBefore + value.length, at - dropBefore + value.length) })
  }
  const pickPerson = (p: Profile) => { insert(`@${p.username} `, (query?.length ?? 0) + 1); setQuery(null) }
  const submit = async () => {
    const value = text.trim()
    if (!value || over > 0 || wait || !me) return
    setText(''); setNotice(''); setQuery(null); onCancelReply(); stopTyping()
    const r = await sendMessage(me.id, channel.id, threadId, value, replyTo)
    if (!r.ok) { if (!useMessages.getState().drafts[key]) setText(value); setNotice(r.message); if (r.retry_after && r.code !== 'timeout') setWaitUntil(Date.now() + r.retry_after * 1000) }
  }
  if (!maySend || locked || muted) return (
    <div className="px-4 pb-4 sm:px-6"><TypingLine channel={channel.id} thread={threadId} />
      <div className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-line bg-hover px-4 py-3 text-sm text-muted">{muted ? <Clock size={17} className="shrink-0" /> : <Lock size={17} className="shrink-0" />}
        {muted ? <span>You are timed out for another <b className="num font-semibold text-text">{duration(muted)}</b>.{timeout?.reason && ` ${timeout.reason}`}</span> : locked ? `This ${thread?.is_locked ? 'thread' : 'channel'} is locked. Only moderators can write here.` : 'You do not have permission to write here.'}</div></div>
  )
  const problem = over > 0 ? `${formatNumber(over)} characters too long` : wait ? `${notice} Try again in ${duration(wait)}.` : notice
  return (
    <div className="relative px-3 pb-3 sm:px-6 sm:pb-5">
      <TypingLine channel={channel.id} thread={threadId} />
      <AnimatePresence>
        {query !== null && people.length > 0 && (
          <m.div key="people" role="listbox" id="people" aria-label="Mention someone" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={quick} className="float-panel absolute bottom-full left-3 z-20 grid w-72 p-1.5 sm:left-6">
            {people.map((p, i) => <button key={p.id} id={`person-${i}`} type="button" role="option" aria-selected={i === index} onPointerMove={() => setIndex(i)} onPointerDown={(e) => { e.preventDefault(); pickPerson(p) }} className={cx('flex items-center gap-2.5 rounded-lg p-1.5 text-left text-sm', i === index && 'bg-hover')}><Avatar profile={p} size={28} status ring="var(--overlay)" /><span className="truncate font-medium">{p.display_name}</span><span className="truncate text-faint">@{p.username}</span></button>)}
          </m.div>
        )}
      </AnimatePresence>
      <div className="rounded-2xl border border-line-strong bg-raised transition-[border-color,box-shadow] duration-200 focus-within:border-[color-mix(in_oklab,var(--accent)_60%,transparent)] focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_12%,transparent),0_10px_40px_-18px_var(--accent)]">
        <AnimatePresence initial={false}>
          {replyTo && <m.div key="reply" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={quick} className="overflow-hidden"><div className="flex items-center gap-2 border-b border-line py-1 pr-1.5 pl-4 text-[13px] text-muted"><span className="shrink-0">Replying to <b className="font-semibold text-text">{replyAuthor?.display_name}</b></span><span className="flex-1 truncate text-faint">{replyTo.content}</span><IconButton icon={X} label="Cancel reply" size={30} iconSize={15} onClick={onCancelReply} /></div></m.div>}
        </AnimatePresence>
        <div className="flex items-end gap-1 p-1.5">
          <textarea ref={area} rows={1} value={text} placeholder={thread ? 'Reply to this thread' : `Message ${channel.name}`} aria-label={thread ? 'Reply to this thread' : `Message ${channel.name}`} aria-invalid={over > 0 || undefined} aria-controls={query !== null ? 'people' : undefined} aria-activedescendant={query !== null && people.length ? `person-${index}` : undefined}
            className="max-h-[220px] min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 leading-6 outline-none placeholder:text-faint"
            onChange={(e) => { setText(e.target.value); if (notice && !wait) setNotice(''); findMention(e.target.value, e.target.selectionStart); if (e.target.value.trim()) sendTyping(channel.id, threadId) }}
            onSelect={(e) => findMention(text, e.currentTarget.selectionStart)} onBlur={() => setQuery(null)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (query !== null && people.length) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : people.length - 1)) % people.length) }
                // A username that is already complete needs no picking: Enter sends.
                if (e.key === 'Tab' || (e.key === 'Enter' && people[index].username !== query)) { e.preventDefault(); return pickPerson(people[index]) }
                if (e.key === 'Escape') { e.preventDefault(); return setQuery(null) }
              }
              if (e.key === 'Enter' && !e.shiftKey && matchMedia('(hover: hover)').matches) { e.preventDefault(); void submit() }
              else if (e.key === 'ArrowUp' && !text) { e.preventDefault(); onEditLast() } else if (e.key === 'Escape' && replyTo) onCancelReply()
            }} />
          <IconButton icon={Smile} label="Emoji" size={40} iconSize={20} active={emoji.open} onClick={emoji.toggle} />
          <Magnetic strength={0.3}><m.button type="button" aria-label="Send message" disabled={!text.trim() || over > 0 || wait > 0} onClick={submit} animate={{ scale: text.trim() ? 1 : 0.9 }} whileTap={{ scale: 0.86 }} transition={spring} className="grid size-10 place-items-center rounded-xl bg-accent text-on-accent transition-[opacity,filter,background-color] hover:brightness-105 disabled:bg-press disabled:text-faint">{wait ? <span className="num text-[13px] font-bold">{wait > 99 ? '…' : wait}</span> : <ArrowUp size={20} strokeWidth={2.4} />}</m.button></Magnetic>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {(problem || channel.slow_mode_seconds > 0 || over > -200) && <m.p key={problem ? 'p' : 'i'} role={problem ? 'alert' : undefined} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={quick} className={cx('overflow-hidden px-1 text-[13px] leading-6', problem ? 'text-danger' : 'text-faint')}>{problem || (over > -200 ? `${formatNumber(-over)} characters left` : `Slow mode: one message every ${duration(channel.slow_mode_seconds)}`)}</m.p>}
      </AnimatePresence>
      <AnimatePresence>{emoji.open && <Suspense key="e"><EmojiPicker anchor={emoji.anchor} onClose={emoji.close} onPick={(e) => { insert(e); emoji.close() }} /></Suspense>}</AnimatePresence>
    </div>
  )
}

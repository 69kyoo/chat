import { lazy, memo, Suspense, useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Clock, Copy, CornerUpLeft, Ellipsis, Flag, Link2, Pencil, Pin, PinOff, RotateCw, SmilePlus, Trash2, X } from 'lucide-react'
import { Link } from 'react-router'
import { cx, formatFull, formatTime } from '@/lib/format'
import { quick, spring } from '@/lib/motion'
import { isEmojiOnly, renderRich } from '@/lib/richtext'
import { rpc } from '@/lib/supabase'
import type { Message, Profile, Reaction, SendResult } from '@/lib/types'
import { can, outranks, useApp } from '@/store/app'
import { receive, removeLocal, roomKey, sendMessage, toggleReaction, useMessages } from '@/store/messages'
import { nameOf, useProfile, useProfiles } from '@/store/profiles'
import { attempt, toastError, toastOk, useUi } from '@/store/ui'
import { Button, IconButton } from '@/ui/controls'
import { Menu, useAnchor, type MenuItem } from '@/ui/overlays'
import { Avatar, RoleBadge, UserName } from '@/ui/people'

const EmojiPicker = lazy(() => import('./EmojiPicker'))
const none: Reaction[] = []
type OpenCard = (user: Profile | undefined, anchor: HTMLElement) => void

export function RichText({ message, openCard }: { message: Message; openCard?: OpenCard }) {
  const channels = useApp((s) => s.channels), me = useApp((s) => s.me), byId = useProfiles((s) => s.byId)
  const mentioned = message.mentions.map((id) => byId[id]).filter(Boolean)
  const key = mentioned.map((p) => p.id + p.username).join()
  return useMemo(() => renderRich(message.content, {
    mention: (name) => {
      if (name === 'everyone') return message.mentions_everyone ? <span className="tint tint-bg rounded-md px-1 font-medium">@everyone</span> : null
      const p = mentioned.find((x) => x.username === name)
      return p ? <button type="button" onClick={(e) => openCard?.(p, e.currentTarget)} style={{ '--c': p.accent } as React.CSSProperties} className={cx('tint tint-bg rounded-md px-1 font-medium transition-[filter] hover:brightness-110', p.id === me?.id && 'font-bold')}>@{p.display_name}</button> : null
    },
    channel: (slug) => (channels.some((c) => c.slug === slug) ? <Link to={`/c/${slug}`} className="tint tint-bg rounded-md px-1 font-medium">#{slug}</Link> : null),
  }), [message.content, message.mentions_everyone, key, channels, me?.id, openCard]) // eslint-disable-line
}

function Reactions({ message }: { message: Message }) {
  const list = useMessages((s) => s.reactions[message.id] ?? none), me = useApp((s) => s.me?.id), pop = useAnchor()
  const groups = useMemo(() => { const map = new Map<string, string[]>(); for (const r of list) map.set(r.emoji, [...(map.get(r.emoji) ?? []), r.user_id]); return [...map] }, [list])
  useProfiles((s) => (list.length ? s.byId : null))
  const react = (e: string) => { pop.close(); void toggleReaction(me!, message, e).catch(toastError) }
  return (
    <AnimatePresence initial={false}>
      {groups.length > 0 && (
        <m.div key="row" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={quick}>
          <div className="flex flex-wrap gap-1.5 pt-1.5 pb-0.5">
            <AnimatePresence initial={false} mode="popLayout">
              {groups.map(([emoji, users]) => {
                const mine = users.includes(me!), names = users.slice(0, 8).map((id) => (id === me ? 'You' : nameOf(id))).join(', ') + (users.length > 8 ? ` and ${users.length - 8} more` : '')
                return (
                  <m.button key={emoji} layout type="button" aria-pressed={mine} aria-label={`${emoji} ${users.length}, ${names}`} data-tip={names} onClick={() => react(emoji)} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} whileTap={{ scale: 0.88 }} transition={spring}
                    className={cx('flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[13px] font-semibold transition-colors', mine ? 'tint tint-bg border-[color-mix(in_oklab,var(--accent)_46%,transparent)]' : 'border-line bg-hover text-muted hover:border-line-strong')}>
                    <span className="text-[15px] leading-none">{emoji}</span><m.span key={users.length} initial={{ y: 7, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="num">{users.length}</m.span>
                  </m.button>)
              })}
            </AnimatePresence>
            {can('messages.react') && <button type="button" aria-label="Add reaction" onClick={pop.toggle} className="grid h-7 w-8 place-items-center rounded-lg border border-line text-faint transition-colors hover:border-line-strong hover:text-text"><SmilePlus size={15} /></button>}
          </div>
          <AnimatePresence>{pop.open && <Suspense><EmojiPicker anchor={pop.anchor} onClose={pop.close} onPick={react} /></Suspense>}</AnimatePresence>
        </m.div>
      )}
    </AnimatePresence>
  )
}

function Editor({ message, onDone }: { message: Message; onDone: () => void }) {
  const [text, setText] = useState(message.content), [busy, setBusy] = useState(false)
  const save = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try { const r = await rpc<SendResult>('edit_message', { p_id: message.id, p_content: text }); if (!r.ok) throw new Error(r.message); receive(r.message); onDone() } catch (e) { toastError(e); setBusy(false) }
  }
  return (
    <m.div initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} className="grid gap-2 py-1">
      <textarea autoFocus aria-label="Edit message" value={text} rows={Math.min(10, text.split('\n').length)} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone() } if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save() } }} className="field resize-none [field-sizing:content]" />
      <div className="flex gap-2"><Button size="sm" look="primary" busy={busy} onClick={save}>Save changes</Button><Button size="sm" look="quiet" onClick={onDone}>Cancel</Button></div>
    </m.div>
  )
}

export type RowProps = { message: Message; grouped: boolean; editing: boolean; flash: boolean; lastRead?: boolean; onReply: (m: Message) => void; onEdit: (id: string | null) => void; openCard: OpenCard; onJump: (id: string) => void }
export const MessageItem = memo(function MessageItem({ message: msg, grouped, editing, flash, onReply, onEdit, openCard, onJump }: RowProps) {
  const author = useProfile(msg.author_id), me = useApp((s) => s.me), quoted = useMessages((s) => (msg.reply_to ? s.quoted[msg.reply_to] : undefined))
  const quotedAuthor = useProfile(quoted?.author_id), more = useAnchor(), emoji = useAnchor(), [touched, setTouched] = useState(false), row = useRef<HTMLDivElement>(null)
  const mine = msg.author_id === me?.id, ready = !msg.state, key = roomKey(msg.channel_id, msg.thread_id)
  const forMe = !mine && (msg.mentions.includes(me?.id ?? '') || msg.mentions_everyone || (quoted && quoted.author_id === me?.id))
  const react = (e: string) => { emoji.close(); void toggleReaction(me!.id, msg, e).catch(toastError) }
  const remove = () => useUi.getState().open({ type: 'confirm', title: 'Delete this message?', body: mine ? 'It disappears for everyone. This cannot be undone.' : 'It disappears for everyone, and the deletion is written to the moderation log.', action: 'Delete message', danger: true, run: async () => { await rpc('delete_message', { p_id: msg.id }); removeLocal(key, msg.id) } })
  const canDelete = mine ? can('messages.delete_own') : can('messages.delete_any') && (!author || outranks(author))
  const items = (): MenuItem[] => [
    can('messages.send') && { label: 'Reply', icon: CornerUpLeft, run: () => onReply(msg) },
    mine && can('messages.edit_own') && { label: 'Edit', icon: Pencil, run: () => onEdit(msg.id) },
    { label: 'Copy text', icon: Copy, run: () => void navigator.clipboard.writeText(msg.content).then(() => toastOk('Text copied')) },
    { label: 'Copy link', icon: Link2, run: () => void navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}?m=${msg.id}`).then(() => toastOk('Link copied')) },
    can('messages.pin') && { label: msg.pinned_at ? 'Unpin' : 'Pin', icon: msg.pinned_at ? PinOff : Pin, run: () => void attempt(() => rpc('set_pinned', { p_message: msg.id, p_pinned: !msg.pinned_at }), msg.pinned_at ? 'Message unpinned' : 'Message pinned') },
    'line',
    !mine && outranks(author) && can('users.timeout') && { label: `Time out ${author!.display_name}`, icon: Clock, run: () => useUi.getState().open({ type: 'timeout', user: author! }) },
    !mine && can('reports.create') && { label: 'Report', icon: Flag, danger: true, run: () => useUi.getState().open({ type: 'report', message: msg }) },
    canDelete && { label: 'Delete', icon: Trash2, danger: true, run: remove },
  ]
  const show = more.open || emoji.open || touched
  return (
    <m.div ref={row} id={`m-${msg.id}`} role="article" aria-label={`${author?.display_name ?? 'Deleted member'}, ${formatTime(msg.created_at)}`} data-tools={show || undefined}
      initial={msg.fresh ? { opacity: 0, y: 14 } : false} animate={{ opacity: msg.state === 'sending' ? 0.6 : 1, y: 0 }} exit={{ opacity: 0, height: 0, transition: { duration: 0.2 } }} transition={spring}
      onPointerUp={(e) => { if (e.pointerType === 'touch' && !(e.target as Element).closest('button,a,textarea')) setTouched(!touched) }} onBlur={() => setTouched(false)}
      className={cx('group relative flex gap-3.5 px-4 transition-[background-color] duration-150 hover:bg-hover data-tools:bg-hover sm:px-6', grouped ? 'py-[3px]' : 'mt-3 pt-1 pb-[3px]', forMe && 'bg-[color-mix(in_oklab,var(--accent)_8%,transparent)]', flash && 'flash')}>
      {forMe && <span aria-hidden className="absolute inset-y-1 left-0 w-[3px] rounded-r-full bg-accent" />}
      <div className="w-10 shrink-0">
        {grouped ? <time dateTime={msg.created_at} className="num block pt-[3px] text-right text-[11px] text-faint opacity-0 transition-opacity group-hover:opacity-100">{formatTime(msg.created_at)}</time>
          : <button type="button" aria-label={`About ${author?.display_name ?? 'this member'}`} onClick={(e) => openCard(author, e.currentTarget)} className="mt-0.5 block rounded-[13px] transition-transform duration-200 ease-out hover:scale-105 active:scale-95"><Avatar profile={author} size={40} /></button>}
      </div>
      <div className="min-w-0 flex-1">
        {msg.reply_to && (
          <button type="button" disabled={!quoted} onClick={() => quoted && onJump(quoted.id)} className="mb-0.5 flex max-w-full items-center gap-1.5 text-[13px] text-faint transition-colors enabled:hover:text-text">
            <CornerUpLeft size={13} className="shrink-0" />{quoted === undefined ? <span className="skeleton h-3 w-40" /> : quoted === null ? <span>The original message was deleted</span> : <><b className="shrink-0 font-semibold">{quotedAuthor?.display_name ?? '…'}</b><span className="truncate">{quoted.content.replace(/\s+/g, ' ')}</span></>}
          </button>
        )}
        {!grouped && (
          <div className="flex min-w-0 items-center gap-2 leading-snug">
            {msg.author_id ? <button type="button" onClick={(e) => openCard(author, e.currentTarget)} className="flex min-w-0 hover:underline"><UserName profile={author} /></button> : <span className="font-semibold text-muted">Deleted member</span>}
            <RoleBadge roleId={author?.role_id} /><time dateTime={msg.created_at} data-tip={formatFull(msg.created_at)} className="num shrink-0 text-xs text-faint">{formatTime(msg.created_at)}</time>
            {msg.pinned_at && <Pin size={12} className="tint shrink-0" aria-label="Pinned" />}
          </div>
        )}
        {editing ? <Editor message={msg} onDone={() => onEdit(null)} /> : (
          <div className={cx('max-w-[78ch] leading-[1.55] break-words whitespace-pre-wrap', isEmojiOnly(msg.content) && 'text-[34px] leading-tight')}>
            <RichText message={msg} openCard={openCard} />{msg.edited_at && <span data-tip={formatFull(msg.edited_at)} className="ml-1.5 text-[11px] text-faint">edited</span>}
          </div>
        )}
        {msg.state === 'failed' && (
          <div role="alert" className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-danger">{msg.error}
            <Button size="sm" icon={RotateCw} onClick={() => void sendMessage(me!.id, msg.channel_id, msg.thread_id, msg.content, null, msg).then((r) => { if (!r.ok) toastError(new Error(r.message)) })}>Send again</Button><Button size="sm" look="quiet" icon={X} onClick={() => removeLocal(key, msg.id)}>Discard</Button></div>
        )}
        <Reactions message={msg} />
      </div>
      {ready && !editing && (
        <div className="pointer-events-none absolute -top-4 right-3 z-10 flex translate-y-1 gap-px rounded-xl border border-line bg-overlay p-0.5 opacity-0 shadow-float transition-[opacity,transform] duration-150 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 group-data-tools:pointer-events-auto group-data-tools:translate-y-0 group-data-tools:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 sm:right-5">
          {can('messages.react') && ['👍', '❤️', '😂'].map((e) => <button key={e} type="button" aria-label={`React with ${e}`} onClick={() => react(e)} className="hidden size-8 place-items-center rounded-[9px] text-[15px] transition-transform hover:scale-115 hover:bg-hover active:scale-90 sm:grid">{e}</button>)}
          {can('messages.react') && <IconButton icon={SmilePlus} label="Add reaction" size={32} iconSize={16} onClick={emoji.toggle} />}
          {can('messages.send') && <IconButton icon={CornerUpLeft} label="Reply" size={32} iconSize={16} onClick={() => onReply(msg)} />}
          <IconButton icon={Ellipsis} label="More" aria-haspopup="menu" size={32} iconSize={16} onClick={more.toggle} />
        </div>
      )}
      <AnimatePresence>{more.open && <Menu key="menu" anchor={more.anchor} onClose={more.close} align="end" label="Message actions" items={items()} />}</AnimatePresence>
      <AnimatePresence>{emoji.open && <Suspense key="emoji"><EmojiPicker anchor={emoji.anchor} onClose={emoji.close} onPick={react} /></Suspense>}</AnimatePresence>
    </m.div>
  )
})

import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Count, Reveal } from '@/ui/text'
import { ArrowUpRight, BookmarkX } from 'lucide-react'
import { Link } from 'react-router'
import { formatDate, formatTime, timeAgo } from '@/lib/format'
import { soft } from '@/lib/motion'
import { useApp } from '@/store/app'
import { loadSaved, toggleSaved, usePersonal, type Saved } from '@/store/personal'
import { useProfile } from '@/store/profiles'
import { toastError, toastOk } from '@/store/ui'
import { IconButton } from '@/ui/controls'
import { Empty } from '@/ui/effects'
import { RichText } from '@/chat/MessageItem'
import { MobileNav } from '@/chat/ChannelPage'

/** Messages you kept for later. Only you can see this list. */
export default function SavedPage() {
  const saved = usePersonal((s) => s.saved), [error, setError] = useState('')
  useEffect(() => { loadSaved().catch((e) => setError((e as Error).message)) }, [])
  return (
    <div className="scroll-area h-full [--margin:150px] lg:[--margin:176px]">
      <div className="flex h-14 items-center px-4 md:hidden"><MobileNav /></div>
      <div className="mx-auto max-w-[980px] px-5 pt-4 pb-16 sm:px-10 md:pt-12">
        <header className="mb-10 grid gap-x-5 sm:grid-cols-[var(--margin)_minmax(0,1fr)]">
          <span aria-hidden className="hidden justify-self-end sm:block"><span className="block h-16 w-[5px] rounded-full bg-accent" /></span>
          <div>
            <Reveal as="h1" by="char" className="display text-[clamp(44px,7vw,80px)]" text="Saved" />
            <p className="mt-2 max-w-[56ch] text-[16px] text-muted">{saved?.length ? <><Count value={saved.length} /> {saved.length === 1 ? 'message' : 'messages'} kept for later. </> : ''}Only you can see what you save.</p>
          </div>
        </header>
        {error ? <p role="alert" className="text-danger">{error}</p> : !saved ? (
          <div className="grid gap-6" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="grid gap-x-5 sm:grid-cols-[var(--margin)_1fr]"><div className="skeleton hidden h-4 w-24 justify-self-end sm:block" /><div className="grid gap-2"><div className="skeleton h-4 w-4/5" /><div className="skeleton h-4 w-1/2" /></div></div>)}</div>
        ) : !saved.length ? (
          <Empty title="Nothing saved yet" text="Hover a message and press the bookmark, or choose Save for later from its menu. It will wait for you here." />
        ) : (
          <ol className="grid">
            <AnimatePresence initial={false}>{saved.map((s, i) => <Item key={s.id} saved={s} index={i} />)}</AnimatePresence>
          </ol>
        )}
      </div>
    </div>
  )
}

function Item({ saved: s, index }: { saved: Saved; index: number }) {
  const author = useProfile(s.author_id), room = useApp((x) => x.channels.find((c) => c.id === s.channel_id))
  const to = `/c/${room?.slug}${s.thread_id ? `/t/${s.thread_id}` : ''}?m=${s.id}`
  const remove = () => void toggleSaved(s).then(() => toastOk('Removed from saved')).catch(toastError)
  return (
    <m.li layout initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0, transition: { ...soft, delay: Math.min(index, 8) * 0.04 } }} exit={{ opacity: 0, x: -24, transition: { duration: 0.2 } }}
      className="group grid gap-x-5 gap-y-1 border-t border-line py-5 sm:grid-cols-[var(--margin)_minmax(0,1fr)]" aria-label={`Saved message from ${author?.display_name ?? 'a member'}`}>
      <div className="grid content-start leading-tight sm:text-right" style={{ '--c': author?.accent ?? 'var(--faint)' } as React.CSSProperties}>
        <b className="tint truncate text-[14.5px] font-bold">{author?.display_name ?? 'Deleted member'}</b>
        <span className="num text-[12px] text-faint">{formatDate(s.created_at)}, {formatTime(s.created_at)}</span>
      </div>
      <div className="min-w-0">
        <div className="max-w-[72ch] text-[15.5px] leading-[1.6] break-words whitespace-pre-wrap"><RichText message={s} /></div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-faint">
          {room && <Link to={to} className="flex items-center gap-1 font-semibold text-muted underline-offset-4 hover:text-text hover:underline">Open in {room.name}<ArrowUpRight size={14} /></Link>}
          <span>Saved {timeAgo(s.saved_at)}</span>
          <IconButton icon={BookmarkX} label="Remove from saved" size={30} iconSize={15} onClick={remove} className="ml-auto opacity-60 group-hover:opacity-100" />
        </div>
      </div>
    </m.li>
  )
}

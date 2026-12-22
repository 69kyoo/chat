import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CornerDownLeft, LoaderCircle, Search } from 'lucide-react'
import { useNavigate } from 'react-router'
import { cx, timeAgo } from '@/lib/format'
import { read, rpc, supabase } from '@/lib/supabase'
import type { Message, Profile } from '@/lib/types'
import { useApp } from '@/store/app'
import { needProfiles, putProfiles, useProfiles } from '@/store/profiles'
import { useUi } from '@/store/ui'
import { ModalFrame } from '@/ui/overlays'
import { Avatar } from '@/ui/people'
import { channelIcon } from './Sidebar'

type Hit = { id: string; to: string; group: string; node: React.ReactNode }
function Marked({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0) return <>{text}</>
  const from = Math.max(0, i - 40)
  return <>{from > 0 && '…'}{text.slice(from, i)}<mark className="rounded-[3px] bg-[color-mix(in_oklab,var(--accent)_34%,transparent)] font-semibold text-text">{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length, i + 140)}</>
}

export function SearchPalette() {
  const channels = useApp((s) => s.channels), byId = useProfiles((s) => s.byId), navigate = useNavigate()
  const [q, setQ] = useState(''), [here, setHere] = useState(false), [people, setPeople] = useState<Profile[]>([]), [messages, setMessages] = useState<Message[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null), current = channels.find((c) => location.pathname.split('/')[2] === c.slug), term = q.trim()
  const close = () => useUi.setState({ search: false })
  useEffect(() => {
    setIndex(0); setError('')
    if (term.length < 2) { setPeople([]); setMessages([]); setBusy(false); return }
    let on = true; setBusy(true)
    const t = setTimeout(async () => {
      try {
        const name = term.toLowerCase().replace(/[^\p{L}0-9_ ]/gu, '')
        const [u, msgs] = await Promise.all([
          name && !here ? read<Profile[]>(supabase.from('profiles').select('*').ilike('username', `*${name.replace(/ /g, '')}*`).limit(4)) : [],
          rpc<Message[]>('search_messages', { p_query: term, p_channel: here && current ? current.id : null }),
        ])
        if (!on) return
        putProfiles(u); needProfiles(msgs.map((x) => x.author_id)); setPeople(u); setMessages(msgs)
      } catch (e) { if (on) setError((e as Error).message) } finally { if (on) setBusy(false) }
    }, 220)
    return () => { on = false; clearTimeout(t) }
  }, [term, here, current?.id]) // eslint-disable-line
  const hits: Hit[] = [
    ...(here ? [] : channels.filter((c) => !term || c.name.includes(term.toLowerCase())).slice(0, term ? 4 : 8)).map((c) => { const Icon = channelIcon(c); return { id: c.id, to: `/c/${c.slug}`, group: 'Channels', node: <><span className="grid size-8 shrink-0 place-items-center rounded-[7px] bg-hover text-muted"><Icon size={16} /></span><span className="text-[19px] font-semibold [font-stretch:80%]">{c.name}</span><span className="truncate text-[13px] text-faint">{c.topic}</span></> } }),
    ...people.map((p) => ({ id: p.id, to: `/u/${p.username}`, group: 'People', node: <><Avatar profile={p} size={32} /><span className="font-medium">{p.display_name}</span><span className="text-[13px] text-faint">@{p.username}</span></> })),
    ...messages.map((x) => { const c = channels.find((y) => y.id === x.channel_id); return { id: x.id, to: `/c/${c?.slug}${x.thread_id ? `/t/${x.thread_id}` : ''}?m=${x.id}`, group: 'Messages', node: <><Avatar profile={byId[x.author_id ?? '']} size={32} /><span className="grid min-w-0 flex-1"><span className="flex gap-2 text-[13px]"><b className="font-semibold">{byId[x.author_id ?? '']?.display_name ?? 'Deleted member'}</b><span className="text-faint">{c?.name}, {timeAgo(x.created_at)}</span></span><span className="truncate text-sm text-muted"><Marked text={x.content.replace(/\s+/g, ' ')} q={term} /></span></span></> } }),
  ]
  const go = (h?: Hit) => { if (h) { close(); navigate(h.to) } }
  useEffect(() => { list.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: 'nearest' }) }, [index])
  return createPortal(
    <ModalFrame title="Search" onClose={close} width={620} top>
      <div className="flex items-center gap-3 border-b border-line pr-5 pl-7">
        {busy ? <LoaderCircle size={19} className="animate-spin text-faint" /> : <Search size={19} className="text-faint" />}
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages, people and channels" role="combobox" aria-expanded aria-controls="hits" aria-activedescendant={hits[index] && `hit-${index}`} aria-label="Search" className="h-16 flex-1 bg-transparent text-[22px] font-medium tracking-[-.01em] outline-none placeholder:text-faint placeholder:font-normal"
          onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(hits.length - 1, i + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)) } else if (e.key === 'Enter') go(hits[index]) }} />
        {current && <button type="button" aria-pressed={here} onClick={() => setHere(!here)} className={cx('h-8 shrink-0 rounded-[7px] border px-2.5 text-[13px] font-semibold transition-colors', here ? 'border-transparent bg-text text-surface' : 'border-line-strong text-muted hover:text-text')}>Only in {current.name}</button>}
      </div>
      <div ref={list} id="hits" role="listbox" aria-label="Results" className="scroll-area max-h-[min(460px,56vh)] p-2">
        {hits.map((h, i) => (
          <div key={h.id}>{h.group !== hits[i - 1]?.group && <p className="quiet-label px-3 pt-3 pb-1">{h.group}</p>}
            <div id={`hit-${i}`} data-i={i} role="option" aria-selected={i === index} onPointerMove={() => setIndex(i)} onClick={() => go(h)} className={cx('relative flex items-center gap-3 rounded-[8px] px-3 py-2 text-sm transition-colors', i === index && 'bg-press')}>{i === index && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent" />}{h.node}{i === index && <CornerDownLeft size={15} className="ml-auto shrink-0 text-faint" />}</div></div>
        ))}
        {error ? <p className="px-3 py-8 text-center text-sm text-danger">{error}</p> : term.length >= 2 && !busy && !hits.length && <p className="px-3 py-10 text-center text-sm text-muted">Nothing matches “{term}”. Try a shorter word.</p>}
      </div>
    </ModalFrame>, document.getElementById('layers')!)
}

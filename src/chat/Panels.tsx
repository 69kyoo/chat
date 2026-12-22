import { useEffect, useMemo, useState } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { cx, formatDate, formatTime } from '@/lib/format'
import { read, rpc, supabase } from '@/lib/supabase'
import type { Channel, Message, Profile } from '@/lib/types'
import { useApp, useCan } from '@/store/app'
import { needProfiles, putProfiles, useProfiles } from '@/store/profiles'
import { attempt, toastError } from '@/store/ui'
import { IconButton } from '@/ui/controls'
import { Popover } from '@/ui/overlays'
import { Avatar, RoleBadge, UserAvatar, UserName } from '@/ui/people'
import { useUserCard } from '@/layout/user'
import { RichText } from './MessageItem'

export function PinnedPanel({ channel, thread, anchor, onClose, onJump }: { channel: Channel; thread: string | null; anchor: HTMLElement | null; onClose: () => void; onJump: (m: Message) => void }) {
  const [list, setList] = useState<Message[] | null>(null), manage = useCan('messages.pin')
  useEffect(() => {
    const q = supabase.from('messages').select('*').eq('channel_id', channel.id).not('pinned_at', 'is', null).order('pinned_at', { ascending: false }).limit(50)
    read<Message[]>(thread ? q.eq('thread_id', thread) : q.is('thread_id', null)).then((l) => { needProfiles(l.map((x) => x.author_id)); setList(l) }).catch(toastError)
  }, [channel.id, thread])
  return (
    <Popover anchor={anchor} onClose={onClose} align="end" label="Pinned messages" className="w-[380px] max-w-[calc(100vw-20px)]">
      <h2 className="border-b border-line px-4 py-3 font-semibold">Pinned messages</h2>
      <div className="scroll-area grid max-h-[60vh] gap-1 p-1.5">
        {!list ? <div className="skeleton m-2 h-16" /> : !list.length ? <p className="px-6 py-10 text-center text-sm text-muted"><Pin size={20} className="tint mx-auto mb-3" />Nothing is pinned here yet.</p>
          : list.map((x) => (
            <div key={x.id} className="group flex gap-3 rounded-xl p-2.5 hover:bg-hover"><UserAvatar id={x.author_id} size={32} />
              <div className="min-w-0 flex-1 text-sm"><Author id={x.author_id} date={x.created_at} /><div className="line-clamp-4 break-words whitespace-pre-wrap"><RichText message={x} /></div>
                <button type="button" onClick={() => onJump(x)} className="tint mt-1 text-[13px] font-medium hover:underline">Show in conversation</button></div>
              {manage && <IconButton icon={PinOff} label="Unpin" size={30} iconSize={15} onClick={() => void attempt(async () => { await rpc('set_pinned', { p_message: x.id, p_pinned: false }); setList((l) => l!.filter((y) => y.id !== x.id)) })} />}
            </div>))}
      </div>
    </Popover>
  )
}
const Author = ({ id, date }: { id: string | null; date: string }) => { const p = useProfiles((s) => s.byId[id ?? '']); return <div className="flex items-baseline gap-2"><UserName profile={p} /><span className="shrink-0 text-xs text-faint">{formatDate(date)}, {formatTime(date)}</span></div> }

export function MembersPanel({ channel }: { channel: Channel }) {
  const presence = useApp((s) => s.presence), roles = useApp((s) => s.roles), byId = useProfiles((s) => s.byId), [ids, setIds] = useState<string[] | null>(null), { open, card } = useUserCard()
  useEffect(() => {
    let on = true
    void (async () => {
      try {
        if (channel.is_private) { const l = await read<{ user_id: string }[]>(supabase.from('channel_members').select('user_id').eq('channel_id', channel.id).limit(300)); needProfiles(l.map((x) => x.user_id)); if (on) setIds(l.map((x) => x.user_id)) }
        else { const l = await read<Profile[]>(supabase.from('profiles').select('*').order('created_at').limit(150)); putProfiles(l); if (on) setIds(l.map((p) => p.id)) }
      } catch { if (on) setIds([]) }
    })()
    return () => { on = false }
  }, [channel.id, channel.is_private])
  useEffect(() => needProfiles(Object.keys(presence)), [presence])
  const groups = useMemo(() => {
    const all = [...new Set([...(ids ?? []), ...(channel.is_private ? [] : Object.keys(presence))])].map((id) => byId[id]).filter(Boolean).sort((a, b) => a.display_name.localeCompare(b.display_name))
    const online = all.filter((p) => presence[p.id]), staff = roles.filter((r) => r.id !== 'user')
    return [...staff.map((r) => ({ name: r.name, list: online.filter((p) => p.role_id === r.id) })), { name: 'Online', list: online.filter((p) => p.role_id === 'user') }, { name: 'Offline', list: all.filter((p) => !presence[p.id]) }].filter((g) => g.list.length)
  }, [ids, presence, byId, roles, channel.is_private])
  return (
    <aside aria-label="Members" className="scroll-area h-full w-[248px] px-2.5 py-4">
      {!ids ? [0, 1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-3 px-2 py-2"><div className="skeleton size-8" /><div className="skeleton h-3.5 w-28" /></div>)
        : groups.map((g) => (
          <section key={g.name} className="mb-4"><h3 className="px-2 pb-1 text-[13px] font-medium text-faint">{g.name} <span className="num">{g.list.length}</span></h3>
            {g.list.map((p) => <button key={p.id} type="button" onClick={(e) => open(p, e.currentTarget)} style={{ '--c': p.accent } as React.CSSProperties} className={cx('glow flex w-full items-center gap-3 rounded-control px-2 py-1.5 text-left text-sm transition-[opacity,background-color] hover:bg-hover hover:opacity-100', !presence[p.id] && 'opacity-55')}><Avatar profile={p} size={32} status={!!presence[p.id]} /><UserName profile={p} className="font-medium" /><RoleBadge roleId={p.role_id} compact /></button>)}
          </section>))}
      {card}
    </aside>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence } from 'motion/react'
import { useNavigate } from 'react-router'
import { Hash, MessagesSquare, X } from 'lucide-react'
import { read, rpc, supabase } from '@/lib/supabase'
import type { Channel, Profile, SendResult } from '@/lib/types'
import { refresh, useApp } from '@/store/app'
import { putProfiles, useProfiles } from '@/store/profiles'
import { toastOk, useUi, type Dialog } from '@/store/ui'
import { Button, Field, IconButton, Segments, Select, Switch, TextArea, TextInput } from './controls'
import { ModalFrame, ModalHeader } from './overlays'
import { Avatar } from './people'
import { HistoryDialog, ShortcutsDialog, StatusDialog } from './more-dialogs'

export function Dialogs() {
  const { dialog, close } = useUi()
  return createPortal(<AnimatePresence>{dialog && <DialogBody key={dialog.type} dialog={dialog} close={close} />}</AnimatePresence>, document.getElementById('layers')!)
}

function Form({ title, text, action, danger, run, close, children, valid = true }: { title: string; text?: ReactNode; action: string; danger?: boolean; run: () => Promise<unknown>; close: () => void; children?: ReactNode; valid?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  return (
    <ModalFrame title={title} onClose={close}>
      <ModalHeader title={title} text={text} onClose={close} />
      <form className="grid gap-5 p-6 pl-7" onSubmit={async (e) => {
        e.preventDefault(); if (busy || !valid) return
        setBusy(true); setError('')
        try { await run(); close() } catch (err) { setError((err as Error).message); setBusy(false) }
      }}>
        {children}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="mt-2 flex justify-end gap-2 border-t border-line pt-5"><Button look="quiet" onClick={close}>Cancel</Button><Button type="submit" look={danger ? 'danger' : 'primary'} busy={busy} disabled={!valid} data-autofocus={children ? undefined : true}>{action}</Button></div>
      </form>
    </ModalFrame>
  )
}

function DialogBody({ dialog: d, close }: { dialog: Dialog; close: () => void }) {
  switch (d.type) {
    case 'confirm': return <Form title={d.title} text={d.body} action={d.action} danger={d.danger} run={d.run} close={close} />
    case 'report': return <ReportDialog dialog={d} close={close} />
    case 'timeout': return <TimeoutDialog user={d.user} done={d.done} close={close} />
    case 'ban': return <BanDialog user={d.user} done={d.done} close={close} />
    case 'role': return <RoleDialog user={d.user} done={d.done} close={close} />
    case 'channel': return <ChannelDialog channel={d.channel} close={close} />
    case 'moderate-channel': return <ModerateChannelDialog channel={d.channel} close={close} />
    case 'thread': return <ThreadDialog channel={d.channel} close={close} />
    case 'status': return <StatusDialog close={close} />
    case 'shortcuts': return <ShortcutsDialog close={close} />
    case 'history': return <HistoryDialog message={d.message} close={close} />
  }
}

const reasons = [['spam', 'Spam or advertising'], ['harassment', 'Harassment or bullying'], ['hate', 'Hateful content'], ['nsfw', 'Sexual or violent content'], ['impersonation', 'Pretending to be someone else'], ['other', 'Something else']]
export const reasonLabel = (r: string) => reasons.find(([k]) => k === r)?.[1] ?? r
function ReportDialog({ dialog: d, close }: { dialog: Extract<Dialog, { type: 'report' }>; close: () => void }) {
  const [reason, setReason] = useState('spam'), [details, setDetails] = useState('')
  return (
    <Form title={d.message ? 'Report message' : `Report ${d.user?.display_name}`} text="Moderators will see this report. The person you report is not told who sent it." action="Send report" close={close}
      run={async () => { await rpc('create_report', { p_reason: reason, p_details: details, p_message: d.message?.id ?? null, p_user: d.message ? null : d.user?.id }); toastOk('Report sent') }}>
      {d.message && <blockquote className="line-clamp-3 border-l-[3px] border-line-strong py-0.5 pl-3 text-sm text-muted">{d.message.content}</blockquote>}
      <Field label="What is wrong?">{(p) => <Select {...p} value={reason} onChange={(e) => setReason(e.target.value)}>{reasons.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
      <Field label="Details (optional)">{(p) => <TextArea {...p} rows={3} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} />}</Field>
    </Form>
  )
}
type UserDialog = { user: Profile; done?: () => void; close: () => void }
function TimeoutDialog({ user, done, close }: UserDialog) {
  const [minutes, setMinutes] = useState('10'), [reason, setReason] = useState('')
  return (
    <Form title={`Time out ${user.display_name}`} text="They can still read, but cannot write or react until the time is up." action="Time out" danger close={close}
      run={async () => { await rpc('timeout_user', { p_user: user.id, p_minutes: Number(minutes), p_reason: reason }); toastOk(`${user.display_name} is timed out`); done?.() }}>
      <Segments label="Length" value={minutes} onChange={setMinutes} options={[['5', '5 min'], ['10', '10 min'], ['60', '1 hour'], ['1440', '1 day'], ['10080', '1 week']].map(([value, label]) => ({ value, label }))} />
      <Field label="Reason (they will see it)">{(p) => <TextInput {...p} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Form>
  )
}
function BanDialog({ user, done, close }: UserDialog) {
  const [days, setDays] = useState('forever'), [reason, setReason] = useState(''), [wipe, setWipe] = useState(false)
  return (
    <Form title={`Ban ${user.display_name}`} text="They lose access to everything right away." action="Ban member" danger close={close} valid={!!reason.trim()}
      run={async () => { await rpc('ban_user', { p_user: user.id, p_reason: reason, p_days: days === 'forever' ? null : Number(days), p_delete_messages: wipe }); toastOk(`${user.display_name} is banned`); done?.() }}>
      <Segments label="Length" value={days} onChange={setDays} options={[['1', '1 day'], ['7', '1 week'], ['30', '30 days'], ['forever', 'Forever']].map(([value, label]) => ({ value, label }))} />
      <Field label="Reason (they will see it)">{(p) => <TextInput {...p} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      <Switch label="Delete their messages from the last 7 days" hint="This cannot be undone." checked={wipe} onChange={setWipe} />
    </Form>
  )
}
function RoleDialog({ user, done, close }: UserDialog) {
  const { roles, me } = useApp.getState(), [role, setRole] = useState(user.role_id)
  const mine = roles.find((r) => r.id === me?.role_id)?.rank ?? 0
  return (
    <Form title={`Role of ${user.display_name}`} text="You can give roles below your own. The change applies at once." action="Save role" close={close} valid={role !== user.role_id}
      run={async () => { await rpc('assign_role', { p_user: user.id, p_role: role }); toastOk('Role saved'); done?.() }}>
      <div role="radiogroup" aria-label="Role" className="grid gap-1.5">
        {roles.filter((r) => r.rank < mine).map((r) => (
          <button key={r.id} type="button" role="radio" aria-checked={role === r.id} onClick={() => setRole(r.id)} style={{ '--c': r.color } as React.CSSProperties}
            className={`glow flex h-11 items-center gap-3 rounded-control px-3.5 text-left text-[15px] font-semibold transition-colors ${role === r.id ? 'tint-bg' : 'hover:bg-hover'}`}>
            <span className="h-5 w-1 rounded-full bg-[var(--c)]" /><span className={role === r.id ? 'tint' : ''}>{r.name}</span></button>
        ))}
      </div>
    </Form>
  )
}

export const slowModes: [number, string][] = [[0, 'Off'], [5, '5 seconds'], [15, '15 seconds'], [30, '30 seconds'], [60, '1 minute'], [300, '5 minutes'], [900, '15 minutes'], [3600, '1 hour']]
const SlowMode = ({ value, onChange }: { value: number; onChange: (n: number) => void }) => (
  <Field label="Slow mode" hint="How long each member waits between messages.">{(p) => <Select {...p} value={value} onChange={(e) => onChange(Number(e.target.value))}>{slowModes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
)
function ModerateChannelDialog({ channel: c, close }: { channel: Channel; close: () => void }) {
  const [locked, setLocked] = useState(c.is_locked), [slow, setSlow] = useState(c.slow_mode_seconds)
  return (
    <Form title={`Moderate ${c.name}`} action="Save changes" close={close} run={async () => { await rpc('moderate_channel', { p_id: c.id, p_locked: locked, p_slow_mode: slow }); await refresh(); toastOk('Channel updated') }}>
      <Switch label="Lock channel" hint="Only moderators can write." checked={locked} onChange={setLocked} /><SlowMode value={slow} onChange={setSlow} />
    </Form>
  )
}

export function MemberPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState(''), [found, setFound] = useState<Profile[]>([]), byId = useProfiles((s) => s.byId), me = useApp((s) => s.me)
  useEffect(() => {
    const term = q.toLowerCase().replace(/[^a-z0-9_]/g, '')
    if (!term) return setFound([])
    const t = setTimeout(async () => { const list = await read<Profile[]>(supabase.from('profiles').select('*').ilike('username', `*${term}*`).limit(6)).catch(() => []); putProfiles(list); setFound(list) }, 180)
    return () => clearTimeout(t)
  }, [q])
  const options = found.filter((p) => !value.includes(p.id) && p.id !== me?.id)
  return (
    <Field label="Who can see it" hint="You and everyone who manages channels always have access.">{(p) => (
      <div className="grid gap-2">
        <TextInput {...p} placeholder="Find by username" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        {options.length > 0 && <div className="grid rounded-[9px] border border-line p-1">{options.map((u) => <button key={u.id} type="button" onClick={() => { onChange([...value, u.id]); setQ('') }} className="flex items-center gap-2.5 rounded-[7px] p-1.5 text-left text-sm hover:bg-hover"><Avatar profile={u} size={26} />{u.display_name}<span className="text-faint">@{u.username}</span></button>)}</div>}
        {value.length > 0 && <div className="flex flex-wrap gap-1.5">{value.map((id) => <span key={id} className="flex items-center gap-1.5 rounded-[7px] bg-press py-1 pr-0.5 pl-1.5 text-[13px]"><Avatar profile={byId[id]} size={20} />{byId[id]?.display_name ?? 'Member'}<IconButton icon={X} label="Remove" tip={false} size={24} iconSize={13} onClick={() => onChange(value.filter((x) => x !== id))} /></span>)}</div>}
      </div>)}
    </Field>
  )
}
function ChannelDialog({ channel: c, close }: { channel?: Channel; close: () => void }) {
  const navigate = useNavigate(), me = useApp((s) => s.me), categories = [...new Set(useApp((s) => s.channels).map((x) => x.category))]
  const [f, setF] = useState({ name: c?.name ?? '', topic: c?.topic ?? '', kind: c?.kind ?? 'chat', category: c?.category ?? 'Community', private: c?.is_private ?? false, locked: c?.is_locked ?? false, slow: c?.slow_mode_seconds ?? 0 })
  const [members, setMembers] = useState<string[]>([]), [ready, setReady] = useState(!c?.is_private)
  const patch = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  useEffect(() => {
    if (!c?.is_private) return
    void read<{ user_id: string }[]>(supabase.from('channel_members').select('user_id').eq('channel_id', c.id)).then((list) => { setMembers(list.map((x) => x.user_id).filter((id) => id !== me?.id)); setReady(true) }).catch(() => {})
  }, [c, me])
  return (
    <Form title={c ? `Edit ${c.name}` : 'New channel'} action={c ? 'Save changes' : 'Create channel'} close={close} valid={!!f.name.trim() && ready}
      run={async () => {
        const saved = await rpc<Channel>('save_channel', { p_id: c?.id ?? null, p_name: f.name, p_topic: f.topic, p_kind: f.kind, p_category: f.category, p_private: f.private, p_locked: f.locked, p_slow_mode: f.slow, p_members: members })
        await refresh(); toastOk(c ? 'Channel updated' : 'Channel created')
        if (!c || location.pathname.startsWith(`/c/${c.slug}`)) navigate(`/c/${saved.slug}`)
      }}>
      {!c && <Segments label="Type" value={f.kind} onChange={(kind) => patch({ kind })} options={[{ value: 'chat', label: 'Chat', icon: Hash }, { value: 'forum', label: 'Forum with threads', icon: MessagesSquare }]} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">{(p) => <TextInput {...p} data-autofocus maxLength={40} value={f.name} onChange={(e) => patch({ name: e.target.value })} />}</Field>
        <Field label="Section">{(p) => <><TextInput {...p} list="categories" maxLength={32} value={f.category} onChange={(e) => patch({ category: e.target.value })} /><datalist id="categories">{categories.map((x) => <option key={x} value={x} />)}</datalist></>}</Field>
      </div>
      <Field label="Topic (optional)">{(p) => <TextInput {...p} maxLength={200} value={f.topic} onChange={(e) => patch({ topic: e.target.value })} />}</Field>
      <div className="grid"><Switch label="Private channel" hint="Only people you add can see it." checked={f.private} onChange={(v) => patch({ private: v })} /><Switch label="Lock channel" hint="Only moderators can write." checked={f.locked} onChange={(v) => patch({ locked: v })} /></div>
      {f.private && <MemberPicker value={members} onChange={setMembers} />}
      <SlowMode value={f.slow} onChange={(slow) => patch({ slow })} />
    </Form>
  )
}
function ThreadDialog({ channel, close }: { channel: Channel; close: () => void }) {
  const navigate = useNavigate(), [title, setTitle] = useState(''), [content, setContent] = useState(''), ids = useRef([crypto.randomUUID(), crypto.randomUUID()])
  return (
    <Form title="Start a thread" action="Post thread" close={close} valid={title.trim().length >= 3 && !!content.trim()}
      run={async () => {
        const r = await rpc<SendResult>('create_thread', { p_id: ids.current[0], p_message_id: ids.current[1], p_channel: channel.id, p_title: title, p_content: content })
        if (!r.ok) throw new Error(r.retry_after ? `${r.message} Try again in ${r.retry_after} s.` : r.message)
        navigate(`/c/${channel.slug}/t/${ids.current[0]}`)
      }}>
      <Field label="Title">{(p) => <TextInput {...p} data-autofocus maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
      <Field label="First message">{(p) => <TextArea {...p} rows={7} value={content} onChange={(e) => setContent(e.target.value)} />}</Field>
    </Form>
  )
}

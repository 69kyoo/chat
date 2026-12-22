import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { Ellipsis, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { duration, formatDate, formatNumber, plural, timeAgo } from '@/lib/format'
import { read, rpc, supabase } from '@/lib/supabase'
import type { AdminUser } from '@/lib/types'
import { outranks, useApp } from '@/store/app'
import { needProfiles, useProfiles } from '@/store/profiles'
import { attempt, useUi } from '@/store/ui'
import { Button, IconButton, Segments, Select, TextInput } from '@/ui/controls'
import { Empty } from '@/ui/effects'
import { Menu, useAnchor } from '@/ui/overlays'
import { Avatar, RoleBadge, UserName } from '@/ui/people'
import { userActions } from '@/layout/user'
import { Loaded, Panel, Person, useLoad } from './shared'

export function Members() {
  const [q, setQ] = useState(''), [term, setTerm] = useState(''), [role, setRole] = useState(''), [state, setState] = useState<'all' | 'timeout' | 'banned'>('all'), [page, setPage] = useState(0), roles = useApp((s) => s.roles)
  useEffect(() => { const t = setTimeout(() => { setTerm(q); setPage(0) }, 220); return () => clearTimeout(t) }, [q])
  const list = useLoad(() => rpc<{ total: number; users: AdminUser[] }>('admin_users', { p_search: term, p_role: role || null, p_state: state === 'all' ? null : state, p_offset: page * 25 }), [term, role, state, page])
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2.5"><div className="relative min-w-56 flex-1"><Search size={16} className="absolute top-3.5 left-3.5 text-faint" /><TextInput aria-label="Find members" placeholder="Find by name or username" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" /></div>
        <Select aria-label="Role" className="w-44!" value={role} onChange={(e) => { setRole(e.target.value); setPage(0) }}><option value="">All roles</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
        <Segments label="Status" value={state} onChange={(v) => { setState(v); setPage(0) }} options={[{ value: 'all', label: 'Everyone' }, { value: 'timeout', label: 'Timed out' }, { value: 'banned', label: 'Banned' }]} /></div>
      <Loaded from={list}>{({ total, users }) => !users.length ? <Empty title="No members match" text="Try another name or remove a filter." /> : <>
        <Panel className="divide-y divide-line">{users.map((u) => <MemberRow key={u.id} user={u} done={list.reload} />)}</Panel>
        <div className="mt-4 flex items-center justify-between text-sm text-muted"><span className="num">{page * 25 + 1} to {page * 25 + users.length} of {formatNumber(total)}</span><div className="flex gap-2"><Button size="sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" disabled={(page + 1) * 25 >= total} onClick={() => setPage(page + 1)}>Next</Button></div></div></>}</Loaded>
    </>
  )
}
function MemberRow({ user: u, done }: { user: AdminUser; done: () => void }) {
  const menu = useAnchor(), navigate = useNavigate(), owner = useApp((s) => s.me?.role_id === 'owner')
  return (
    <div className="flex items-center gap-3.5 px-4 py-3 transition-colors hover:bg-hover"><Avatar profile={u} size={40} status ring="var(--surface)" />
      <div className="min-w-0 flex-1"><Link to={`/u/${u.username}`} className="flex items-center gap-2"><UserName profile={u} /><RoleBadge roleId={u.role_id} /></Link>
        <p className="truncate text-[13px] text-faint">@{u.username}{u.ban ? <span className="text-danger">, banned: {u.ban.reason}</span> : u.timeout_until ? <span className="text-danger">, timed out for {duration((+new Date(u.timeout_until) - Date.now()) / 1000)}</span> : ''}</p></div>
      <div className="num hidden w-32 text-right text-[13px] text-muted sm:block">{plural(u.messages, 'message')}<br /><span className="text-faint">Joined {formatDate(u.created_at)}</span></div>
      <div className="hidden w-28 text-right text-[13px] text-faint lg:block">{u.last_seen_at ? `Seen ${timeAgo(u.last_seen_at)}` : ''}</div>
      <IconButton icon={Ellipsis} label={`Actions for ${u.display_name}`} aria-haspopup="menu" onClick={menu.toggle} />
      <AnimatePresence>{menu.open && <Menu anchor={menu.anchor} onClose={menu.close} align="end" label="Member actions" items={[
        ...userActions(u, navigate, { done }).filter((x) => !(u.ban && x && x !== 'line' && x.label === 'Ban')),
        u.ban && outranks(u) && { label: 'Lift ban', run: () => void attempt(() => rpc('unban_user', { p_user: u.id }), 'Ban lifted').then(done) },
        owner && outranks(u) && !u.ban && { label: 'Make owner', danger: true, run: () => useUi.getState().open({ type: 'confirm', title: `Make ${u.display_name} the owner?`, body: 'They get full control of the platform. You become an administrator, and only they can give ownership back.', action: 'Transfer ownership', danger: true, run: async () => { await rpc('transfer_ownership', { p_user: u.id }); done() } }) },
      ]} />}</AnimatePresence>
    </div>
  )
}

type BanRow = { id: string; user_id: string; reason: string; banned_by: string | null; expires_at: string | null; lifted_at: string | null; lifted_by: string | null; created_at: string }
export function Bans() {
  const [view, setView] = useState<'active' | 'past'>('active'); useProfiles((s) => s.byId)
  const list = useLoad(async () => { const l = await read<BanRow[]>(supabase.from('user_bans').select('*').order('created_at', { ascending: false }).limit(200)); needProfiles(l.flatMap((b) => [b.user_id, b.banned_by, b.lifted_by])); return l }, [])
  const active = (b: BanRow) => !b.lifted_at && (!b.expires_at || +new Date(b.expires_at) > Date.now())
  return <><Segments label="Show" className="mb-4" value={view} onChange={setView} options={[{ value: 'active', label: 'Active' }, { value: 'past', label: 'Past' }]} />
    <Loaded from={list}>{(all) => { const rows = all.filter((b) => active(b) === (view === 'active')); return !rows.length ? <Empty title={view === 'active' ? 'Nobody is banned' : 'No past bans'} text="Bans are created from a member’s menu." /> : <Panel className="divide-y divide-line">{rows.map((b) => (
      <div key={b.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3.5 text-sm"><span className="w-48 min-w-0"><Person id={b.user_id} size={30} /></span><div className="min-w-48 flex-1"><p className="break-words">{b.reason}</p><p className="text-[13px] text-faint">{formatDate(b.created_at)}, {b.lifted_at ? `lifted ${formatDate(b.lifted_at)}` : b.expires_at ? `until ${formatDate(b.expires_at)}` : 'no end date'}</p></div>
        <span className="flex items-center gap-2 text-[13px] text-muted">by <Person id={b.banned_by} size={20} /></span>{active(b) && outranks(useProfiles.getState().byId[b.user_id]) && <Button size="sm" onClick={() => void attempt(() => rpc('unban_user', { p_user: b.user_id }), 'Ban lifted').then(list.reload)}>Lift ban</Button>}</div>))}</Panel> }}</Loaded></>
}

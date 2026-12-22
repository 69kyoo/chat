import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Ban, Check, Clock, ExternalLink, Trash2, X } from 'lucide-react'
import { Link } from 'react-router'
import { formatFull, timeAgo } from '@/lib/format'
import { read, rpc, supabase } from '@/lib/supabase'
import type { LogEntry, Report } from '@/lib/types'
import { can, outranks, refresh, useApp } from '@/store/app'
import { needProfiles, useProfiles } from '@/store/profiles'
import { attempt, useUi } from '@/store/ui'
import { Button, Segments } from '@/ui/controls'
import { Empty } from '@/ui/effects'
import { reasonLabel } from '@/ui/dialogs'
import { Loaded, Panel, Person, useLoad } from './shared'

export function Reports() {
  const [status, setStatus] = useState<Report['status']>('open'), count = useApp((s) => s.openReports)
  const list = useLoad(async () => { const l = await read<Report[]>(supabase.from('reports').select('*').eq('status', status).order('created_at', { ascending: false }).limit(100)); needProfiles(l.flatMap((r) => [r.reporter_id, r.target_user_id, r.handled_by])); return l }, [status, count])
  const close = (r: Report, to: Report['status']) => void attempt(() => rpc('handle_report', { p_report: r.id, p_status: to }), to === 'resolved' ? 'Report resolved' : to === 'dismissed' ? 'Report dismissed' : 'Report reopened').then((ok) => { if (ok) { list.set((l) => l.filter((x) => x.id !== r.id)); void refresh() } })
  return <><Segments label="Status" className="mb-4" value={status} onChange={setStatus} options={[{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'dismissed', label: 'Dismissed' }]} />
    <Loaded from={list}>{(l) => !l.length ? <Empty title={status === 'open' ? 'All clear' : `No ${status} reports`} text={status === 'open' ? 'New reports appear here as soon as they are sent.' : undefined} /> : <div className="grid"><AnimatePresence initial={false}>{l.map((r) => <m.div key={r.id} layout exit={{ opacity: 0, x: 50 }}><ReportCard report={r} close={close} /></m.div>)}</AnimatePresence></div>}</Loaded></>
}
function ReportCard({ report: r, close }: { report: Report; close: (r: Report, to: Report['status']) => void }) {
  const target = useProfiles((s) => s.byId[r.target_user_id ?? '']), channel = useApp((s) => s.channels.find((c) => c.id === r.channel_id)), above = outranks(target), { open } = useUi.getState()
  return (
    <Panel className="py-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm"><span className="display text-[22px]">{reasonLabel(r.reason)}</span><span className="text-muted">about</span><Person id={r.target_user_id} /><span className="text-muted">from</span><Person id={r.reporter_id} /><time data-tip={formatFull(r.created_at)} className="ml-auto text-[13px] text-faint">{timeAgo(r.created_at)}</time></div>
      {r.message_snapshot && <blockquote className="mt-3.5 border-l-[3px] border-line-strong py-1 pl-4 text-[15px] break-words whitespace-pre-wrap">{r.message_snapshot}{channel && r.message_id && <Link to={`/c/${channel.slug}?m=${r.message_id}`} className="tint mt-2 flex items-center gap-1.5 text-[13px] font-medium hover:underline"><ExternalLink size={13} />Show in {channel.name}</Link>}</blockquote>}
      {r.details && <p className="mt-3 text-sm break-words text-muted">{r.details}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {r.status === 'open' ? <><Button size="sm" look="primary" icon={Check} onClick={() => close(r, 'resolved')}>Resolve</Button><Button size="sm" icon={X} onClick={() => close(r, 'dismissed')}>Dismiss</Button><span className="flex-1" />
          {r.message_id && above && can('messages.delete_any') && <Button size="sm" look="quiet" icon={Trash2} onClick={() => open({ type: 'confirm', title: 'Delete the reported message?', body: 'It disappears for everyone. This cannot be undone.', action: 'Delete message', danger: true, run: () => rpc('delete_message', { p_id: r.message_id }) })}>Delete message</Button>}
          {above && can('users.timeout') && <Button size="sm" look="quiet" icon={Clock} onClick={() => open({ type: 'timeout', user: target! })}>Time out</Button>}{above && can('users.ban') && <Button size="sm" look="quiet" icon={Ban} onClick={() => open({ type: 'ban', user: target! })}>Ban</Button>}</>
          : <><span className="flex items-center gap-2 text-[13px] text-muted">Handled by <Person id={r.handled_by} size={20} /></span><span className="flex-1" /><Button size="sm" look="quiet" onClick={() => close(r, 'open')}>Reopen</Button></>}
      </div>
    </Panel>
  )
}

const verbs: Record<string, string> = {
  'message.delete': 'deleted a message by', 'message.pin': 'pinned a message by', 'message.unpin': 'unpinned a message by', 'thread.lock': 'locked a thread by', 'thread.unlock': 'unlocked a thread by', 'thread.pin': 'pinned a thread by', 'thread.unpin': 'unpinned a thread by', 'thread.delete': 'deleted a thread by',
  'user.timeout': 'timed out', 'user.timeout_remove': 'ended the timeout of', 'user.auto_timeout': 'automatically timed out', 'user.ban': 'banned', 'user.unban': 'lifted the ban of', 'user.reset_profile': 'reset the profile of', 'role.assign': 'changed the role of', 'role.create': 'created a role', 'role.update': 'edited a role', 'role.delete': 'deleted a role', 'role.transfer_ownership': 'made owner:',
  'channel.create': 'created a channel', 'channel.update': 'edited a channel', 'channel.delete': 'deleted a channel', 'channel.moderate': 'changed the limits of a channel', 'report.resolved': 'resolved a report about', 'report.dismissed': 'dismissed a report about', 'report.open': 'reopened a report about', 'settings.update': 'changed the configuration',
}
function describe(e: LogEntry, roleName: (id: string) => string) {
  const d = e.details as Record<string, any>
  if (e.action === 'role.assign') return `${roleName(d.from)} to ${roleName(d.to)}`
  if (e.action === 'settings.update') return Object.entries(d).map(([k, v]) => `${k.replaceAll('_', ' ')}: ${Array.isArray(v) ? `${v.length} entries` : v}`).join(', ')
  return [d.content && `“${d.content}”`, d.title && `“${d.title}”`, d.name, d.minutes && `${d.minutes} min`, d.days && `${d.days} days`, d.reason].filter(Boolean).join(', ')
}
export function Log() {
  const [filter, setFilter] = useState('all'), [limit, setLimit] = useState(50), roles = useApp((s) => s.roles)
  useEffect(() => setLimit(50), [filter])
  const list = useLoad(async () => { let q = supabase.from('moderation_logs').select('*').order('created_at', { ascending: false }).limit(limit); if (filter !== 'all') q = q.ilike('action', `${filter}.*`); const l = await read<LogEntry[]>(q); needProfiles(l.flatMap((x) => [x.actor_id, x.target_user_id])); return l }, [filter, limit])
  return <><Segments label="Filter" className="mb-4" value={filter} onChange={setFilter} options={[['all', 'Everything'], ['user', 'Members'], ['message', 'Messages'], ['role', 'Roles'], ['channel', 'Channels'], ['report', 'Reports']].map(([value, label]) => ({ value, label }))} />
    <Loaded from={list}>{(l) => !l.length ? <Empty title="Nothing logged yet" /> : <><Panel className="divide-y divide-line">{l.map((e) => { const note = describe(e, (id) => roles.find((r) => r.id === id)?.name ?? 'a deleted role'); return (
      <div key={e.id} className="px-4 py-3 text-sm"><div className="flex flex-wrap items-center gap-x-2 gap-y-1">{e.actor_id || e.action !== 'user.auto_timeout' ? <Person id={e.actor_id} size={22} /> : <span className="font-medium">Spam protection</span>}<span className="text-muted">{verbs[e.action] ?? e.action}</span>{(e.target_user_id || / by$|about$| of$|^banned$|^timed out$/.test(verbs[e.action] ?? '') && !e.action.startsWith('channel')) && <Person id={e.target_user_id} size={22} />}<time data-tip={formatFull(e.created_at)} className="ml-auto text-[13px] text-faint">{timeAgo(e.created_at)}</time></div>{note && <p className="mt-1 line-clamp-2 pl-[30px] text-[13px] break-words text-faint">{note}</p>}</div>) })}</Panel>
      {l.length === limit && <div className="mt-4 text-center"><Button onClick={() => setLimit(limit + 50)}>Show older entries</Button></div>}</>}</Loaded></>
}

import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, Reorder } from 'motion/react'
import * as m from 'motion/react-m'
import { GripVertical, Pencil, Plus, Trash2 } from 'lucide-react'
import { cx, duration, plural } from '@/lib/format'
import { read, rpc, supabase } from '@/lib/supabase'
import type { Channel, Permission, PlatformSettings, Role } from '@/lib/types'
import { refresh, useApp } from '@/store/app'
import { attempt, useUi } from '@/store/ui'
import { Button, Field, IconButton, Switch, TextArea, TextInput } from '@/ui/controls'
import { channelIcon } from '@/layout/Sidebar'
import { accents, Section } from '../Settings'
import { Loaded, useLoad } from './shared'

// ───────── Channels ─────────
export function Channels() {
  const channels = useApp((s) => s.channels), [order, setOrder] = useState(channels), { open } = useUi.getState()
  useEffect(() => setOrder(channels), [channels])
  const save = () => { if (order.some((c, i) => c.id !== channels[i]?.id)) void attempt(async () => { await rpc('reorder_channels', { p_ids: order.map((c) => c.id) }); await refresh() }, 'Order saved') }
  const move = (i: number, by: number) => { const next = [...order], [x] = next.splice(i, 1); next.splice(Math.max(0, i + by), 0, x); setOrder(next); void attempt(async () => { await rpc('reorder_channels', { p_ids: next.map((c) => c.id) }); await refresh() }) }
  const remove = (c: Channel) => open({ type: 'confirm', title: `Delete ${c.name}?`, body: 'Every message in it is deleted for good. This cannot be undone.', action: 'Delete channel', danger: true, run: async () => { await rpc('delete_channel', { p_id: c.id }); await refresh() } })
  return <><div className="mb-4 flex items-center justify-between gap-4"><p className="text-sm text-muted">Drag to change the order in the sidebar.</p><Button look="primary" icon={Plus} onClick={() => open({ type: 'channel' })}>New channel</Button></div>
    <Reorder.Group as="div" axis="y" values={order} onReorder={setOrder} className="grid gap-2">{order.map((c, i) => { const Icon = channelIcon(c); return (
      <Reorder.Item as="div" key={c.id} value={c} onDragEnd={save} whileDrag={{ scale: 1.015, zIndex: 5, boxShadow: 'var(--shadow-float)' }} className="relative flex items-center gap-3 rounded-[9px] border border-line bg-surface py-2.5 pr-2.5 pl-2">
        <button type="button" aria-label={`Move ${c.name}. Use the arrow keys.`} onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, e.key === 'ArrowUp' ? -1 : 1) } }} className="cursor-grab touch-none p-1 text-faint active:cursor-grabbing"><GripVertical size={17} /></button><Icon size={17} className="tint shrink-0" />
        <div className="min-w-0 flex-1"><p className="truncate font-medium">{c.name}</p><p className="truncate text-[13px] text-faint">{[c.category, c.is_private && 'private', c.is_locked && 'locked', c.slow_mode_seconds > 0 && `slow mode ${duration(c.slow_mode_seconds)}`].filter(Boolean).join(', ')}</p></div>
        <IconButton icon={Pencil} label={`Edit ${c.name}`} onClick={() => open({ type: 'channel', channel: c })} /><IconButton icon={Trash2} label={`Delete ${c.name}`} disabled={channels.length < 2} onClick={() => remove(c)} />
      </Reorder.Item>) })}</Reorder.Group></>
}

// ───────── Roles ─────────
type Draft = { id: string | null; name: string; color: string; rank: number; keys: string[]; system: boolean }
export function Roles() {
  const { roles, me, permissions } = useApp(), mine = roles.find((r) => r.id === me?.role_id)?.rank ?? 0, [draft, setDraft] = useState<Draft | null>(null), [busy, setBusy] = useState(false)
  const data = useLoad(async () => { const [perms, links] = await Promise.all([read<Permission[]>(supabase.from('permissions').select('*').order('position')), read<{ role_id: string; permission_key: string }[]>(supabase.from('role_permissions').select('*'))]); return { perms, links } }, [roles])
  const pick = (r: Role, links: { role_id: string; permission_key: string }[]) => setDraft({ id: r.id, name: r.name, color: r.color, rank: r.rank, system: r.is_system, keys: links.filter((l) => l.role_id === r.id).map((l) => l.permission_key) })
  const freeRank = () => { for (let r = Math.min(mine - 1, 40); r > 10; r--) if (!roles.some((x) => x.rank === r)) return r; return 11 }
  return <Loaded from={data}>{({ perms, links }) => {
    const editable = draft && draft.id !== 'owner' && (draft.id === null || (roles.find((r) => r.id === draft.id)?.rank ?? 100) < mine), groups = [...new Set(perms.map((p) => p.category))]
    return (
      <div className="grid items-start gap-6 lg:grid-cols-[260px_1fr]">
        <div className="grid gap-1.5">{roles.map((r) => <button key={r.id} type="button" aria-pressed={draft?.id === r.id} onClick={() => pick(r, links)} style={{ '--c': r.color } as React.CSSProperties} className={cx('glow flex h-12 items-center gap-3 rounded-[9px] px-3.5 text-left transition-colors', draft?.id === r.id ? 'tint-bg' : 'hover:bg-hover')}><span className="h-6 w-1 rounded-full bg-[var(--c)]" /><span className={cx('flex-1 truncate text-[19px] [font-stretch:82%]', draft?.id === r.id ? 'tint font-bold' : 'font-semibold')}>{r.name}</span><span className="num text-[13px] text-faint">Level {r.rank}</span></button>)}
          <Button icon={Plus} className="mt-1.5" onClick={() => setDraft({ id: null, name: '', color: '#a99bff', rank: freeRank(), keys: links.filter((l) => l.role_id === 'user').map((l) => l.permission_key), system: false })}>New role</Button></div>
        <AnimatePresence mode="wait" initial={false}>{!draft ? <m.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="py-4 text-sm leading-relaxed text-muted">Choose a role to see what it can do.<br />Members can only act on people with a lower level than their own.</m.div> : (
          <m.form key={draft.id ?? 'new'} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} className="grid gap-6"
            onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await attempt(async () => { await rpc('save_role', { p_id: draft.id, p_name: draft.name, p_color: draft.color, p_rank: draft.rank, p_permissions: draft.keys }); await refresh() }, 'Role saved') && !draft.id) setDraft(null); setBusy(false) }}>
            {!editable && <p className="rounded-[9px] bg-hover px-4 py-3 text-sm text-muted">{draft.id === 'owner' ? 'The owner always has every permission.' : 'You can only edit roles below your own.'}</p>}
            <fieldset disabled={!editable} className="grid gap-6"><div className="grid gap-4 sm:grid-cols-[1fr_120px]"><Field label="Name">{(p) => <TextInput {...p} required minLength={2} maxLength={32} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}</Field><Field label="Level">{(p) => <TextInput {...p} type="number" min={11} max={mine - 1} disabled={draft.system} value={draft.rank} onChange={(e) => setDraft({ ...draft, rank: Number(e.target.value) })} />}</Field></div>
              <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2">{(accents.some(([hex]) => hex === draft.color) ? accents : [[draft.color, 'Current color'], ...accents]).map(([hex, name]) => <button key={hex} type="button" role="radio" aria-checked={draft.color === hex} aria-label={name} onClick={() => setDraft({ ...draft, color: hex })} className="h-9 w-7 rounded-[7px] transition-transform hover:-translate-y-0.5" style={{ background: hex, outline: draft.color === hex ? `2px solid ${hex}` : undefined, outlineOffset: 2 }} />)}</div>
              {groups.map((g) => <section key={g}><h3 className="display mb-1 text-[22px]">{g}</h3><div className="divide-y divide-line">{perms.filter((p) => p.category === g).map((p) => <Switch key={p.key} label={p.label} hint={p.description} disabled={!editable || !permissions.has(p.key)} checked={draft.id === 'owner' || draft.keys.includes(p.key)} onChange={(v) => setDraft({ ...draft, keys: v ? [...draft.keys, p.key] : draft.keys.filter((k) => k !== p.key) })} />)}</div></section>)}</fieldset>
            {editable && <div className="sticky bottom-0 -mx-1 flex gap-2 bg-surface px-1 py-3"><Button type="submit" look="primary" busy={busy}>{draft.id ? 'Save role' : 'Create role'}</Button><Button look="quiet" onClick={() => setDraft(null)}>Cancel</Button><span className="flex-1" />{draft.id && !draft.system && <Button look="danger" icon={Trash2} onClick={() => useUi.getState().open({ type: 'confirm', title: `Delete the role ${draft.name}?`, body: 'Everyone who has it becomes a User.', action: 'Delete role', danger: true, run: async () => { await rpc('delete_role', { p_id: draft.id }); setDraft(null); await refresh() } })}>Delete role</Button>}</div>}
          </m.form>)}</AnimatePresence>
      </div>)
  }}</Loaded>
}

// ───────── Configuration ─────────
const limits: { title: string; text: string; fields: [keyof PlatformSettings, string, string, number, number][] }[] = [
  { title: 'Sending speed', text: 'How fast one member can write.', fields: [['cooldown_ms', 'Pause between messages', 'milliseconds', 0, 60000], ['rate_limit_count', 'Messages allowed', 'per time window', 1, 100], ['rate_limit_seconds', 'Time window', 'seconds', 1, 600], ['duplicate_seconds', 'Block repeated messages for', 'seconds, 0 turns it off', 0, 3600]] },
  { title: 'Content', text: 'What one message may contain.', fields: [['max_message_length', 'Longest message', 'characters', 100, 8000], ['max_links', 'Links', 'per message', 0, 50], ['max_mentions', 'Mentions', 'per message', 0, 50], ['new_account_minutes', 'New accounts cannot post links for', 'minutes', 0, 10080]] },
  { title: 'Automatic timeout', text: 'For members whose messages keep being refused.', fields: [['auto_timeout_strikes', 'Refused messages in 2 minutes', '0 turns it off', 0, 50], ['auto_timeout_minutes', 'Length of the timeout', 'minutes', 1, 1440]] },
]
export function Configuration() {
  const data = useLoad(() => rpc<PlatformSettings>('get_platform_settings'), [])
  return <Loaded from={data}>{(s) => <ConfigForm saved={s} reload={data.reload} />}</Loaded>
}
function ConfigForm({ saved, reload }: { saved: PlatformSettings; reload: () => void }) {
  const { permissions } = useApp(), [f, setF] = useState(saved), [words, setWords] = useState(saved.blocked_words.join('\n')), [busy, setBusy] = useState(false), platform = permissions.has('settings.platform'), moderation = permissions.has('settings.moderation')
  useEffect(() => { setF(saved); setWords(saved.blocked_words.join('\n')) }, [saved])
  const changes = useMemo(() => { const c: Record<string, unknown> = {}; for (const k of Object.keys(saved) as (keyof PlatformSettings)[]) if (k !== 'blocked_words' && (k as string) !== 'id' && f[k] !== saved[k]) c[k] = f[k]; const list = words.split('\n').map((w) => w.trim()).filter(Boolean); if (list.join('\n') !== saved.blocked_words.join('\n')) c.blocked_words = list; return c }, [f, words, saved])
  const n = Object.keys(changes).length, patch = (p: Partial<PlatformSettings>) => setF((x) => ({ ...x, ...p }))
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await attempt(() => rpc('update_platform_settings', { p_changes: changes }), 'Configuration saved')) reload(); setBusy(false) }}>
      {platform && <Section title="Platform"><Field label="Name">{(p) => <TextInput {...p} required maxLength={32} value={f.name} onChange={(e) => patch({ name: e.target.value })} />}</Field><Field label="Announcement" hint="Shown at the top for everyone. Leave empty to hide it.">{(p) => <TextInput {...p} maxLength={200} value={f.announcement} onChange={(e) => patch({ announcement: e.target.value })} />}</Field><Switch label="Open registration" hint="Turn off to stop new accounts." checked={f.registration_open} onChange={(v) => patch({ registration_open: v })} /></Section>}
      {moderation && <>{limits.map((g) => <Section key={g.title} title={g.title} text={g.text}><div className="grid gap-4 sm:grid-cols-2">{g.fields.map(([k, label, unit, min, max]) => <Field key={k} label={label} hint={unit}>{(p) => <TextInput {...p} type="number" required min={min} max={max} value={f[k] as number} onChange={(e) => patch({ [k]: e.target.value === '' ? ('' as unknown as number) : Number(e.target.value) })} />}</Field>)}</div></Section>)}
        <Section title="Blocked words" text="One per line. Messages that contain any of them as a whole word are refused."><Field label={plural(words.split('\n').filter((w) => w.trim()).length, 'entry').replace('entrys', 'entries')}>{(p) => <TextArea {...p} rows={6} value={words} onChange={(e) => setWords(e.target.value)} />}</Field></Section></>}
      <AnimatePresence>{n > 0 && <m.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} className="float-panel sticky bottom-4 flex max-w-xl items-center gap-2 p-2.5 pl-4 text-sm"><span className="flex-1 font-medium">{plural(n, 'unsaved change')}</span><Button look="quiet" onClick={() => { setF(saved); setWords(saved.blocked_words.join('\n')) }}>Discard</Button><Button type="submit" look="primary" busy={busy}>Save changes</Button></m.div>}</AnimatePresence>
    </form>
  )
}

import { create } from 'zustand'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { ApiError, configured, read, rpc, supabase } from '@/lib/supabase'
import { applyAccent } from '@/lib/theme'
import type { Ban, Bootstrap, Channel, Message, Notification, Presence, Profile, Reaction, Role, Settings, Thread } from '@/lib/types'
import { loadRoom, receive, receiveReaction, resetMessages, useMessages } from './messages'
import { nameOf, needProfiles, putProfiles, useProfiles } from './profiles'
import { useUi } from './ui'

type App = {
  status: 'loading' | 'signed-out' | 'ready' | 'banned' | 'error' | 'unconfigured'
  recovering: boolean; live: boolean; ban: Ban | null
  me: Profile | null; settings: Settings | null; timeout: Bootstrap['timeout']; permissions: Set<string>; roles: Role[]; platform: Bootstrap['platform']
  channels: Channel[]; unreadNotifications: number; openReports: number; notifications: Notification[] | null
  presence: Record<string, Presence>; typing: Record<string, { user: string; thread: string | null; until: number }[]>
  threads: Record<string, Thread[]>
  /** The conversation on screen, so it counts as read. */ viewing: { channel: string; thread: string | null } | null
}
export const useApp = create<App>(() => ({
  status: configured ? 'loading' : 'unconfigured', recovering: false, live: true, ban: null, me: null, settings: null, timeout: null, permissions: new Set(), roles: [],
  platform: { name: 'CHAT', announcement: '', max_message_length: 2000 }, channels: [], unreadNotifications: 0, openReports: 0, notifications: null, presence: {}, typing: {}, threads: {}, viewing: null,
}))
const { getState: get, setState: set } = useApp

export const useCan = (key: string) => useApp((s) => s.permissions.has(key))
export const can = (key: string) => get().permissions.has(key)
export const useRole = (id: string | undefined) => useApp((s) => s.roles.find((r) => r.id === id))
const rank = (p: Profile | null | undefined) => get().roles.find((r) => r.id === p?.role_id)?.rank ?? 0
/** Only hides buttons that would be refused; the database makes the real decision. */
export const outranks = (target: Profile | null | undefined) => !!target && target.id !== get().me?.id && rank(get().me) > rank(target)

// ───────── Starting and refreshing ─────────
let refreshing: Promise<void> | null = null
export function refresh() {
  return (refreshing ??= (async () => {
    try {
      const b = await rpc<Bootstrap>('bootstrap')
      if (b.ban) { stopLive(); set({ status: 'banned', ban: b.ban }); return }
      putProfiles([b.me]); applyAccent(b.me.accent)
      const { viewing } = get()
      set({
        status: 'ready', ban: null, me: b.me, settings: b.settings, timeout: b.timeout, permissions: new Set(b.permissions), roles: b.roles, platform: b.platform,
        channels: b.channels.map((c) => (viewing?.channel === c.id && document.hasFocus() ? { ...c, unread: 0, mentions: 0 } : c)), unreadNotifications: b.unread_notifications, openReports: b.open_reports,
      })
      startLive(b.me.id)
    } catch (e) {
      if ((e as ApiError).code === '28000') { await supabase.auth.signOut({ scope: 'local' }); return }
      if (get().status !== 'ready') set({ status: 'error' })
    } finally { refreshing = null }
  })())
}
let refreshTimer = 0
/** Several changes often arrive together; one refresh covers them. The jitter spreads members out. */
const refreshSoon = () => { clearTimeout(refreshTimer); refreshTimer = window.setTimeout(refresh, 80 + Math.random() * 400) }

let user: string | null = null
export function init() {
  if (!configured) return
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') set({ recovering: true })
    const next = session?.user.id ?? null
    if (next === user && get().status !== 'loading') return
    user = next
    // Supabase asks not to call it from inside this callback, so continue afterwards.
    setTimeout(() => { if (user) void refresh(); else reset() })
  })
}
function reset() {
  stopLive(); resetMessages(); useProfiles.setState({ byId: {} })
  set({ status: 'signed-out', me: null, settings: null, permissions: new Set(), channels: [], notifications: null, unreadNotifications: 0, presence: {}, typing: {}, threads: {}, viewing: null, ban: null })
}
export async function signOut() {
  stopLive() // First, or a late heartbeat would mark this person as online again.
  if (get().status === 'ready') await rpc('go_offline').catch(() => {})
  await supabase.auth.signOut({ scope: 'local' })
}

// ───────── Live updates ─────────
let db: RealtimeChannel | null = null, lobby: RealtimeChannel | null = null, personal: RealtimeChannel | null = null, typingChannel: RealtimeChannel | null = null
let heart = 0, dropped = false

function startLive(me: string) {
  if (db) return
  db = supabase.channel('db')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: m }) => onMessage(m as Message))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, ({ new: m }) => receive(m as Message))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions' }, ({ new: r }) => receiveReaction(r as Reaction, true))
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, ({ old: r }) => receiveReaction(r as Reaction, false))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'threads' }, (p) => { if (p.eventType !== 'DELETE') onThread(p.new as Thread) })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${me}` }, ({ new: n }) => onNotification(n as Notification))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') { if (dropped) { dropped = false; void catchUp() } set({ live: true }) }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { dropped = true; set({ live: false }) }
    })
  lobby = supabase.channel('lobby', { config: { private: true } })
    .on('broadcast', { event: 'refresh' }, refreshSoon)
    .on('broadcast', { event: 'profile' }, ({ payload }) => needProfiles([payload.id], true))
    .on('broadcast', { event: 'presence' }, beatSoon)
    .subscribe()
  personal = supabase.channel(`user:${me}`, { config: { private: true } }).on('broadcast', { event: 'refresh' }, refreshSoon).subscribe()
  void beat(); heart = window.setInterval(() => { if (!document.hidden || Math.random() < 0.7) void beat() }, 40_000)
}
function stopLive() {
  clearInterval(heart); clearTimeout(beatTimer); clearTimeout(readTimer); beatTimer = 0
  for (const c of [db, lobby, personal, typingChannel]) if (c) void supabase.removeChannel(c)
  db = lobby = personal = typingChannel = null
}
/** After a dropped connection: fetch whatever was missed. */
async function catchUp() {
  await refresh()
  const { viewing } = get()
  const rooms = useMessages.getState().rooms
  useMessages.setState({ rooms: viewing ? Object.fromEntries(Object.entries(rooms).filter(([k]) => k === (viewing.thread ?? viewing.channel))) : {} })
  if (viewing) await loadRoom(viewing.channel, viewing.thread, true)
}
async function beat() { if (get().status !== 'ready') return; try { set({ presence: await rpc<Record<string, Presence>>('heartbeat') }) } catch { /* the next beat tries again */ } }
let beatTimer = 0
function beatSoon() { beatTimer ||= window.setTimeout(() => { beatTimer = 0; void beat() }, 300 + Math.random() * 900) }

const isViewing = (channel: string, thread: string | null) => { const v = get().viewing; return !!v && v.channel === channel && v.thread === thread && document.hasFocus() }
const patchChannel = (id: string, fn: (c: Channel) => Partial<Channel>) => set((s) => ({ channels: s.channels.map((c) => (c.id === id ? { ...c, ...fn(c) } : c)) }))

function onMessage(m: Message) {
  receive(m)
  if (m.author_id) set((s) => ({ typing: { ...s.typing, [m.channel_id]: (s.typing[m.channel_id] ?? []).filter((t) => t.user !== m.author_id) } }))
  if (m.author_id === get().me?.id) return
  if (isViewing(m.channel_id, m.thread_id)) markReadSoon(m.channel_id)
  else patchChannel(m.channel_id, (c) => ({ unread: Math.min(100, c.unread + 1) }))
}
function onNotification(n: Notification) {
  const here = !!n.channel_id && isViewing(n.channel_id, n.thread_id)
  set((s) => ({ notifications: s.notifications ? [n, ...s.notifications] : null, unreadNotifications: s.unreadNotifications + (here ? 0 : 1), openReports: s.openReports + (n.kind === 'report' ? 1 : 0) }))
  if (here) return markReadSoon(n.channel_id!)
  if (n.channel_id && (n.kind === 'mention' || n.kind === 'reply')) patchChannel(n.channel_id, (c) => ({ mentions: c.mentions + 1 }))
  if (get().settings?.presence === 'dnd') return
  needProfiles([n.actor_id])
  setTimeout(() => useUi.getState().toast({ tone: 'info', title: notificationTitle(n), body: n.actor_id && n.kind !== 'role' ? n.body : undefined, userId: n.actor_id ?? undefined, to: notificationLink(n) }), 120)
}
export function notificationTitle(n: Notification) {
  if (n.kind === 'mention') return `${nameOf(n.actor_id)} mentioned you`
  if (n.kind === 'reply') return `${nameOf(n.actor_id)} replied to you`
  return n.body
}
export function notificationLink(n: Notification) {
  if (n.kind === 'report') return '/admin/reports'
  const slug = get().channels.find((c) => c.id === n.channel_id)?.slug
  return slug ? `/c/${slug}${n.thread_id ? `/t/${n.thread_id}` : ''}${n.message_id ? `?m=${n.message_id}` : ''}` : undefined
}

// ───────── Reading ─────────
let readTimer = 0
function markReadSoon(channel: string) { clearTimeout(readTimer); readTimer = window.setTimeout(() => { if (get().status === 'ready') void rpc('mark_read', { p_channel: channel }).catch(() => {}) }, 900) }
export function markRead(channel: string) {
  const c = get().channels.find((x) => x.id === channel)
  if (!c) return
  if (c.unread || c.mentions) {
    set((s) => ({ unreadNotifications: Math.max(0, s.unreadNotifications - c.mentions), notifications: s.notifications?.map((n) => (n.channel_id === channel ? { ...n, read_at: n.read_at ?? new Date().toISOString() } : n)) ?? null }))
    patchChannel(channel, () => ({ unread: 0, mentions: 0 }))
  }
  markReadSoon(channel)
}
/** Marks every room as read, each on the server, then clears the counts here. */
export async function markAllRead() {
  const list = get().channels.filter((c) => c.unread || c.mentions)
  if (!list.length) return
  set((s) => ({ channels: s.channels.map((c) => ({ ...c, unread: 0, mentions: 0 })), unreadNotifications: Math.max(0, s.unreadNotifications - list.reduce((n, c) => n + c.mentions, 0)) }))
  await Promise.all(list.map((c) => rpc('mark_read', { p_channel: c.id })))
}
export async function loadNotifications() {
  const list = await read<Notification[]>(supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(40))
  needProfiles(list.map((n) => n.actor_id)); set({ notifications: list })
}
export async function readNotifications(id?: string) {
  const now = new Date().toISOString()
  set((s) => ({ unreadNotifications: id ? Math.max(0, s.unreadNotifications - (s.notifications?.some((n) => n.id === id && !n.read_at) ? 1 : 0)) : 0, notifications: s.notifications?.map((n) => (!id || n.id === id ? { ...n, read_at: n.read_at ?? now } : n)) ?? null }))
  if (!id) set((s) => ({ channels: s.channels.map((c) => ({ ...c, mentions: 0 })) }))
  await rpc('mark_notifications_read', { p_id: id ?? null }).catch(() => {})
}

// ───────── Typing ─────────
export function watchTyping(channel: string) {
  const c = supabase.channel(`typing:${channel}`, { config: { private: true } }).on('broadcast', { event: 'typing' }, ({ payload }) => {
    if (payload.user_id === get().me?.id) return
    needProfiles([payload.user_id])
    set((s) => ({ typing: { ...s.typing, [channel]: [...(s.typing[channel] ?? []).filter((t) => t.user !== payload.user_id && t.until > Date.now()), { user: payload.user_id, thread: payload.thread_id, until: Date.now() + 5000 }] } }))
    setTimeout(() => set((s) => ({ typing: { ...s.typing, [channel]: (s.typing[channel] ?? []).filter((t) => t.until > Date.now()) } })), 5100)
  }).subscribe()
  typingChannel = c
  return () => { void supabase.removeChannel(c); if (typingChannel === c) typingChannel = null }
}
let lastTyping = 0
export function sendTyping(channel: string, thread: string | null) {
  if (Date.now() - lastTyping < 3000) return
  lastTyping = Date.now(); void rpc('set_typing', { p_channel: channel, p_thread: thread }).catch(() => {})
}
export const stopTyping = () => { lastTyping = 0 }

// ───────── Threads ─────────
const byActivity = (a: Thread, b: Thread) => Number(b.is_pinned) - Number(a.is_pinned) || b.last_activity_at.localeCompare(a.last_activity_at)
export async function loadThreads(channel: string, offset = 0) {
  const list = await read<Thread[]>(supabase.from('threads').select('*').eq('channel_id', channel).is('deleted_at', null).order('is_pinned', { ascending: false }).order('last_activity_at', { ascending: false }).range(offset, offset + 29))
  needProfiles(list.map((t) => t.author_id))
  set((s) => ({ threads: { ...s.threads, [channel]: offset ? [...(s.threads[channel] ?? []), ...list.filter((t) => !s.threads[channel]?.some((x) => x.id === t.id))] : list } }))
  return list.length === 30
}
export async function loadThread(id: string) {
  const [t] = await read<Thread[]>(supabase.from('threads').select('*').eq('id', id).is('deleted_at', null))
  if (t) onThread(t)
  return t ?? null
}
function onThread(t: Thread) {
  needProfiles([t.author_id])
  set((s) => {
    const rest = (s.threads[t.channel_id] ?? []).filter((x) => x.id !== t.id)
    return { threads: { ...s.threads, [t.channel_id]: t.deleted_at ? rest : [...rest, t].sort(byActivity) } }
  })
}

// ───────── Own account ─────────
export async function saveSettings(p: Partial<Settings>) {
  const before = get().settings!
  set({ settings: { ...before, ...p } })
  try { await rpc('update_my_settings', { p_settings: p }); if (p.presence) void beat() } catch (e) { set({ settings: before }); throw e }
}
export async function saveProfile(p: Partial<Profile>) {
  const me = { ...get().me!, ...p }
  const saved = await rpc<Profile>('update_profile', { p_username: me.username, p_display_name: me.display_name, p_bio: me.bio, p_accent: me.accent, p_avatar_path: me.avatar_path, p_banner_path: me.banner_path })
  putProfiles([saved]); applyAccent(saved.accent); set({ me: saved })
}

addEventListener('focus', () => { const v = get().viewing; if (v) markRead(v.channel) })
addEventListener('pagehide', () => { if (get().status === 'ready') void rpc('go_offline').catch(() => {}) })
document.addEventListener('visibilitychange', () => { if (!document.hidden && get().status === 'ready') void beat() })

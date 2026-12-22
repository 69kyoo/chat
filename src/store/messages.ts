import { create } from 'zustand'
import { ApiError, read, rpc, supabase } from '@/lib/supabase'
import type { Message, Reaction, SendResult } from '@/lib/types'
import { needProfiles } from './profiles'

const PAGE = 40, KEEP = 400
export type Room = { items: Message[]; status: 'loading' | 'ready' | 'error'; hasOlder: boolean; hasNewer: boolean; busy: boolean }
type State = { rooms: Record<string, Room>; reactions: Record<string, Reaction[]>; quoted: Record<string, Message | null>; drafts: Record<string, string> }
export const useMessages = create<State>(() => ({ rooms: {}, reactions: {}, quoted: {}, drafts: {} }))
const { getState: get, setState: set } = useMessages

export const roomKey = (channel: string, thread: string | null) => thread ?? channel
const empty: Room = { items: [], status: 'loading', hasOlder: false, hasNewer: false, busy: false }
const patch = (key: string, p: Partial<Room>) => set((s) => ({ rooms: { ...s.rooms, [key]: { ...(s.rooms[key] ?? empty), ...p } } }))
const sort = (list: Message[]) => list.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
function merge(old: Message[], add: Message[]) {
  const map = new Map(old.map((m) => [m.id, m]))
  for (const m of add) map.set(m.id, { ...m, created_at: new Date(m.created_at).toISOString(), fresh: map.get(m.id)?.fresh ?? m.fresh })
  return sort([...map.values()])
}
const base = (channel: string, thread: string | null) => {
  const q = supabase.from('messages').select('*').is('deleted_at', null)
  return thread ? q.eq('thread_id', thread) : q.eq('channel_id', channel).is('thread_id', null)
}

async function enrich(list: Message[]) {
  needProfiles(list.map((m) => m.author_id))
  if (!list.length) return
  const ids = list.map((m) => m.id), replies = [...new Set(list.map((m) => m.reply_to).filter((x): x is string => !!x && !(x in get().quoted)))]
  const [reactions, quoted] = await Promise.all([
    read<Reaction[]>(supabase.from('message_reactions').select('*').in('message_id', ids).order('created_at')),
    replies.length ? read<Message[]>(supabase.from('messages').select('*').in('id', replies)) : [],
  ])
  needProfiles(quoted.map((m) => m.author_id))
  set((s) => {
    const next = { ...s.reactions }
    for (const id of ids) delete next[id]
    for (const r of reactions) (next[r.message_id] = next[r.message_id] ? [...next[r.message_id]] : []).push(r)
    return { reactions: next, quoted: { ...s.quoted, ...Object.fromEntries(replies.map((id) => [id, null])), ...Object.fromEntries(quoted.map((m) => [m.id, m.deleted_at ? null : m])) } }
  })
}

export async function loadRoom(channel: string, thread: string | null, force = false) {
  const key = roomKey(channel, thread), room = get().rooms[key]
  if (room?.busy || (room?.status === 'ready' && !force)) return
  patch(key, { busy: true, status: room?.status === 'ready' ? 'ready' : 'loading' })
  try {
    const page = await read<Message[]>(base(channel, thread).order('created_at', { ascending: false }).limit(PAGE))
    const waiting = (get().rooms[key]?.items ?? []).filter((m) => m.state || m.fresh)
    patch(key, { items: merge(page, waiting.filter((m) => !page.some((p) => p.id === m.id) && (m.state || m.created_at > (page[0]?.created_at ?? '')))), status: 'ready', hasOlder: page.length === PAGE, hasNewer: false, busy: false })
    await enrich(page)
  } catch { patch(key, { busy: false, status: get().rooms[key]?.items.length ? 'ready' : 'error' }) }
}
export async function loadOlder(channel: string, thread: string | null) {
  const key = roomKey(channel, thread), room = get().rooms[key]
  if (!room || room.busy || !room.hasOlder) return
  patch(key, { busy: true })
  try {
    const page = await read<Message[]>(base(channel, thread).lt('created_at', room.items[0].created_at).order('created_at', { ascending: false }).limit(PAGE))
    await enrich(page)
    patch(key, { items: merge(get().rooms[key].items, page), hasOlder: page.length === PAGE, busy: false })
  } catch { patch(key, { busy: false }) }
}
export async function loadNewer(channel: string, thread: string | null) {
  const key = roomKey(channel, thread), room = get().rooms[key]
  if (!room || room.busy || !room.hasNewer) return
  patch(key, { busy: true })
  try {
    const page = await read<Message[]>(base(channel, thread).gt('created_at', room.items.at(-1)!.created_at).order('created_at').limit(PAGE))
    await enrich(page)
    patch(key, { items: merge(get().rooms[key].items, page), hasNewer: page.length === PAGE, busy: false })
  } catch { patch(key, { busy: false }) }
}
/** Opens the part of the conversation around one message. Returns false when it no longer exists. */
export async function loadAround(channel: string, thread: string | null, id: string) {
  const key = roomKey(channel, thread)
  if (get().rooms[key]?.items.some((m) => m.id === id)) return true
  const [target] = await read<Message[]>(supabase.from('messages').select('*').eq('id', id).is('deleted_at', null))
  if (!target) { await loadRoom(channel, thread); return false }
  const [older, newer] = await Promise.all([
    read<Message[]>(base(channel, thread).lt('created_at', target.created_at).order('created_at', { ascending: false }).limit(25)),
    read<Message[]>(base(channel, thread).gt('created_at', target.created_at).order('created_at').limit(25)),
  ])
  const items = merge([], [...older, target, ...newer])
  patch(key, { items, status: 'ready', hasOlder: older.length === 25, hasNewer: newer.length === 25, busy: false })
  await enrich(items)
  return true
}

/** Applies a new or changed message coming from the server. */
export function receive(m: Message) {
  const key = roomKey(m.channel_id, m.thread_id), room = get().rooms[key]
  if (m.id in get().quoted) set((s) => ({ quoted: { ...s.quoted, [m.id]: m.deleted_at ? null : m } }))
  if (m.deleted_at) return removeLocal(key, m.id)
  if (!room) return
  const known = room.items.find((x) => x.id === m.id)
  if (!known && (room.hasNewer || room.status !== 'ready')) return
  if (!known && room.items[0] && new Date(m.created_at).toISOString() < room.items[0].created_at) return
  needProfiles([m.author_id])
  if (m.reply_to && !(m.reply_to in get().quoted)) {
    const local = room.items.find((x) => x.id === m.reply_to)
    if (local) set((s) => ({ quoted: { ...s.quoted, [local.id]: local } })); else void enrichQuote(m.reply_to)
  }
  const { state: _s, error: _e, ...clean } = m
  const items = merge(room.items, [{ ...clean, fresh: true }]).map((x) => (x.id === m.id ? { ...x, state: undefined, error: undefined } : x))
  patch(key, items.length > KEEP ? { items: items.slice(-KEEP), hasOlder: true } : { items })
}
async function enrichQuote(id: string) {
  const [m] = await read<Message[]>(supabase.from('messages').select('*').eq('id', id)).catch(() => [])
  needProfiles([m?.author_id]); set((s) => ({ quoted: { ...s.quoted, [id]: m && !m.deleted_at ? m : null } }))
}
export function removeLocal(key: string, id: string) {
  const room = get().rooms[key]
  if (room) patch(key, { items: room.items.filter((m) => m.id !== id) })
}
export function receiveReaction(r: Reaction, added: boolean) {
  set((s) => {
    const rest = (s.reactions[r.message_id] ?? []).filter((x) => x.user_id !== r.user_id || x.emoji !== r.emoji)
    return { reactions: { ...s.reactions, [r.message_id]: added ? [...rest, r] : rest } }
  })
}

/** Shows the message at once, then confirms. A refusal by the spam rules takes it back and is returned to the composer. */
export async function sendMessage(me: string, channel: string, thread: string | null, content: string, replyTo: Message | null, retry?: Message): Promise<SendResult> {
  const key = roomKey(channel, thread)
  if (get().rooms[key]?.hasNewer) await loadRoom(channel, thread, true)
  const last = get().rooms[key]?.items.at(-1)?.created_at ?? ''
  const now = new Date().toISOString()
  const draft: Message = { id: retry?.id ?? crypto.randomUUID(), channel_id: channel, thread_id: thread, author_id: me, content, reply_to: replyTo?.id ?? retry?.reply_to ?? null, mentions: [], mentions_everyone: false,
    pinned_at: null, pinned_by: null, edited_at: null, deleted_at: null, created_at: now > last ? now : new Date(new Date(last).getTime() + 1).toISOString(), state: 'sending', fresh: true }
  if (replyTo) set((s) => ({ quoted: { ...s.quoted, [replyTo.id]: replyTo } }))
  patch(key, { items: merge(get().rooms[key]?.items ?? [], [draft]) })
  try {
    const result = await rpc<SendResult>('send_message', { p_id: draft.id, p_channel: channel, p_content: content, p_reply_to: draft.reply_to, p_thread: thread })
    if (result.ok) receive(result.message); else removeLocal(key, draft.id)
    return result
  } catch (e) {
    const error = e as ApiError
    if (error.offline) {
      patch(key, { items: get().rooms[key].items.map((m) => (m.id === draft.id ? { ...m, state: 'failed', error: error.message } : m)) })
      return { ok: true, message: draft }
    }
    removeLocal(key, draft.id)
    return { ok: false, code: 'refused', message: error.message }
  }
}

export async function toggleReaction(me: string, m: Message, emoji: string) {
  const had = (get().reactions[m.id] ?? []).some((r) => r.user_id === me && r.emoji === emoji)
  const row = { message_id: m.id, user_id: me, emoji, created_at: new Date().toISOString() }
  receiveReaction(row, !had)
  try { await rpc('toggle_reaction', { p_message: m.id, p_emoji: emoji }) } catch (e) { receiveReaction(row, had); throw e }
}
let draftOwner = '', draftTimer = 0
const draftKey = () => `chat:${draftOwner}:drafts`
/** Drafts survive reloads on this device, kept apart for each account. */
export function loadDrafts(owner: string) {
  draftOwner = owner
  try { set({ drafts: JSON.parse(localStorage.getItem(draftKey()) ?? '{}') }) } catch { set({ drafts: {} }) }
}
export function setDraft(key: string, text: string) {
  set((s) => { const drafts = { ...s.drafts }; if (text) drafts[key] = text; else delete drafts[key]; return { drafts } })
  if (!draftOwner) return
  clearTimeout(draftTimer)
  draftTimer = window.setTimeout(saveDrafts, 300)
}
function saveDrafts() {
  if (!draftTimer || !draftOwner) return
  clearTimeout(draftTimer); draftTimer = 0
  try { localStorage.setItem(draftKey(), JSON.stringify(Object.fromEntries(Object.entries(get().drafts).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.slice(0, 8000)])))) } catch { /* private mode or full */ }
}
// Closing or hiding the tab writes at once, so the last keystrokes are kept.
addEventListener('pagehide', saveDrafts)
document.addEventListener('visibilitychange', () => { if (document.hidden) saveDrafts() })
export const resetMessages = () => { draftOwner = ''; set({ rooms: {}, reactions: {}, quoted: {}, drafts: {} }) }

import { create } from 'zustand'
import { read, rpc, supabase } from '@/lib/supabase'
import type { Message, Profile } from '@/lib/types'
import { useApp } from './app'
import { loadDrafts } from './messages'
import { needProfiles, putProfiles } from './profiles'

/** Things that belong to one person: saved messages from the server, and recent rooms and spacing kept on this device. */
export type Saved = Message & { saved_at: string }
type Personal = {
  savedIds: Set<string>; saved: Saved[] | null; recent: string[]; density: 'comfortable' | 'compact'
}

const store = (key: string) => `chat:${useApp.getState().me?.id ?? 'anon'}:${key}`
function load<T>(key: string, fallback: T): T { try { const v = localStorage.getItem(store(key)); return v ? JSON.parse(v) as T : fallback } catch { return fallback } }
function keep(key: string, value: unknown) { try { localStorage.setItem(store(key), JSON.stringify(value)) } catch { /* private mode or full */ } }

export const usePersonal = create<Personal>(() => ({ savedIds: new Set(), saved: null, recent: [], density: 'comfortable' }))
const { getState: get, setState: set } = usePersonal

/** Called once the account is known, so each person on a shared device keeps their own. */
export async function startPersonal() {
  const density = load<Personal['density']>('density', 'comfortable')
  loadDrafts(useApp.getState().me?.id ?? '')
  set({ recent: load('recent', []), density, saved: null, savedIds: new Set() })
  document.documentElement.dataset.density = density
  try { const rows = await read<{ message_id: string }[]>(supabase.from('saved_messages').select('message_id').limit(500)); set({ savedIds: new Set(rows.map((r) => r.message_id)) }) } catch { /* the list still loads on its page */ }
}

// ───────── Saved messages ─────────
export async function loadSaved() {
  const list = await rpc<Saved[]>('list_saved')
  needProfiles(list.map((m) => m.author_id)); set({ saved: list, savedIds: new Set([...get().savedIds, ...list.map((m) => m.id)]) })
}
export async function toggleSaved(message: Message) {
  const was = get().savedIds.has(message.id), flip = (on: boolean) => set((s) => {
    const ids = new Set(s.savedIds); if (on) ids.add(message.id); else ids.delete(message.id)
    return { savedIds: ids, saved: s.saved && (on ? (s.saved.some((m) => m.id === message.id) ? s.saved : [{ ...message, saved_at: new Date().toISOString() }, ...s.saved]) : s.saved.filter((m) => m.id !== message.id)) }
  })
  flip(!was)
  try { const now = await rpc<boolean>('toggle_saved', { p_message: message.id }); if (now === was) flip(now); return now } catch (e) { flip(was); throw e }
}

// ───────── Recent rooms ─────────
export function visited(slug: string) {
  const recent = [slug, ...get().recent.filter((s) => s !== slug)].slice(0, 8)
  if (recent.join() !== get().recent.join()) { set({ recent }); keep('recent', recent) }
}

// ───────── Spacing ─────────
export function setDensity(density: Personal['density']) {
  set({ density }); keep('density', density); document.documentElement.dataset.density = density
}

// ───────── Status line ─────────
export async function saveStatus(status: string) {
  const saved = await rpc<Profile>('set_status', { p_status: status })
  putProfiles([saved]); useApp.setState({ me: saved })
}

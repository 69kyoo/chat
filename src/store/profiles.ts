import { create } from 'zustand'
import { useEffect } from 'react'
import { read, supabase } from '@/lib/supabase'
import type { Profile } from '@/lib/types'

export const useProfiles = create<{ byId: Record<string, Profile> }>(() => ({ byId: {} }))
const wanted = new Set<string>(), inflight = new Set<string>()
let timer = 0

export function putProfiles(list: Profile[]) {
  if (list.length) useProfiles.setState((s) => ({ byId: { ...s.byId, ...Object.fromEntries(list.map((p) => [p.id, p])) } }))
}
async function flush() {
  timer = 0
  const ids = [...wanted]; wanted.clear()
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100)
    part.forEach((id) => inflight.add(id))
    try { putProfiles(await read<Profile[]>(supabase.from('profiles').select('*').in('id', part))) } catch { /* names stay as placeholders and are asked for again */ }
    part.forEach((id) => inflight.delete(id))
  }
}
/** Collects ids for a moment, then fetches the missing ones with a single request. */
export function needProfiles(ids: (string | null | undefined)[], force = false) {
  const { byId } = useProfiles.getState()
  for (const id of ids) if (id && (force || (!byId[id] && !inflight.has(id)))) wanted.add(id)
  if (wanted.size && !timer) timer = window.setTimeout(flush, 15)
}
export function useProfile(id: string | null | undefined): Profile | undefined {
  const profile = useProfiles((s) => (id ? s.byId[id] : undefined))
  useEffect(() => { if (id && !profile) needProfiles([id]) }, [id, profile])
  return profile
}
export const nameOf = (id: string | null | undefined) => (id && useProfiles.getState().byId[id]?.display_name) || 'Someone'

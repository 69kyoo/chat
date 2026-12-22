import { create } from 'zustand'
import type { Channel, Message, Profile, Thread } from '@/lib/types'

export type Toast = { id: number; tone: 'info' | 'ok' | 'error'; title: string; body?: string; userId?: string; to?: string }
export type Dialog =
  | { type: 'confirm'; title: string; body: string; action: string; danger?: boolean; run: () => Promise<unknown> }
  | { type: 'report'; user?: Profile; message?: Message }
  | { type: 'timeout' | 'ban' | 'role'; user: Profile; done?: () => void }
  | { type: 'channel'; channel?: Channel }
  | { type: 'thread'; channel: Channel }
  | { type: 'moderate-channel'; channel: Channel }
  | { type: 'status' }
  | { type: 'shortcuts' }
  | { type: 'history'; message: Message }

type Ui = {
  toasts: Toast[]; dialog: Dialog | null; search: boolean; drawer: 'nav' | 'members' | null; membersOpen: boolean
  toast: (t: Omit<Toast, 'id'>) => void; dismiss: (id: number) => void; open: (d: Dialog) => void; close: () => void
}
let next = 1
export const useUi = create<Ui>((set, get) => ({
  toasts: [], dialog: null, search: false, drawer: null, membersOpen: false,
  toast(t) {
    const id = next++
    set((s) => ({ toasts: [...s.toasts.filter((x) => x.title !== t.title || x.body !== t.body), { ...t, id }].slice(-3) }))
    setTimeout(() => get().dismiss(id), t.tone === 'error' ? 6500 : 4500)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}))

export const toastError = (e: unknown) => useUi.getState().toast({ tone: 'error', title: e instanceof Error ? e.message : 'Something went wrong. Try again.' })
export const toastOk = (title: string) => useUi.getState().toast({ tone: 'ok', title })
/** Runs an action and reports the result; resolves to true when it worked. */
export async function attempt(run: () => Promise<unknown>, ok?: string) {
  try { await run(); if (ok) toastOk(ok); return true } catch (e) { toastError(e); return false }
}
export type { Thread }

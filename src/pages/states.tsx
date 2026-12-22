import type { ReactNode } from 'react'
import * as m from 'motion/react-m'
import { formatFull } from '@/lib/format'
import { signOut, useApp } from '@/store/app'
import { Button } from '@/ui/controls'
import { Windows } from '@/ui/effects'

const Stage = ({ children }: { children: ReactNode }) => (
  <div className="relative grid h-dvh place-items-center overflow-y-auto p-5"><Windows className="absolute inset-0 size-full opacity-60" />
    <m.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="float-panel relative w-full max-w-lg rounded-modal! p-8">{children}</m.div></div>
)
export function Loading() {
  return <div role="status" aria-label="Loading" className="grid h-dvh place-items-center"><div className="grid grid-cols-3 gap-2">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="h-8 w-[22px] rounded-md bg-accent" style={{ animation: `breathe .8s ${[0, 0.5, 0.2, 0.7, 0.35, 0.1][i]}s ease-in-out infinite alternate`, opacity: 0.45 }} />)}</div></div>
}
export const ChatError = ({ title, text, action, run }: { title: string; text: string; action: string; run: () => void }) => (
  <Stage><h1 className="display text-2xl">{title}</h1><p className="mt-2 mb-6 text-muted">{text}</p><Button look="primary" onClick={run}>{action}</Button></Stage>
)
export function Banned() {
  const ban = useApp((s) => s.ban)!
  return <Stage><h1 className="display text-2xl">You are banned</h1><p className="mt-2 text-muted">{ban.expires_at ? `You can come back on ${formatFull(ban.expires_at)}.` : 'This ban has no end date.'}</p><p className="my-6 rounded-xl bg-hover p-4 text-sm"><span className="block text-[13px] text-faint">Reason</span>{ban.reason}</p><Button onClick={() => void signOut()}>Log out</Button></Stage>
}
export const Unconfigured = () => (
  <Stage><h1 className="display text-2xl">Connect your database</h1><p className="mt-2 text-muted">The site is running, but it does not know which Supabase project to use yet.</p>
    <ol className="mt-5 grid list-decimal gap-2.5 pl-5 text-sm leading-relaxed marker:text-faint"><li>Create a free project on supabase.com.</li><li>Run the SQL files from <code className="rounded bg-press px-1">supabase/migrations</code> in order.</li><li>Set <code className="rounded bg-press px-1">VITE_SUPABASE_URL</code> and <code className="rounded bg-press px-1">VITE_SUPABASE_PUBLISHABLE_KEY</code>, then build again.</li></ol>
    <p className="mt-5 text-sm text-faint">The readme in the repository has every step.</p></Stage>
)

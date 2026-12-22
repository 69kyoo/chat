import type { ReactNode } from 'react'
import * as m from 'motion/react-m'
import { formatFull } from '@/lib/format'
import { signOut, useApp } from '@/store/app'
import { Button } from '@/ui/controls'
import { MarginMark, Scribe } from '@/ui/effects'
import { Reveal, Writing } from '@/ui/text'

const Stage = ({ children }: { children: ReactNode }) => (
  <div className="relative grid h-dvh place-items-center overflow-y-auto p-6">
    <m.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="relative w-full max-w-xl"><div className="mb-8"><MarginMark /></div>{children}</m.div></div>
)
export function Loading() {
  return <div role="status" aria-label="Loading" className="relative grid h-dvh place-items-center"><div className="grid w-36 gap-2"><Writing /><Scribe /></div></div>
}
export const ChatError = ({ title, text, action, run }: { title: string; text: string; action: string; run: () => void }) => (
  <Stage><Reveal as="h1" className="display text-[52px]" text={title} /><p className="mt-3 mb-8 max-w-[48ch] text-lg text-muted">{text}</p><Button look="primary" onClick={run}>{action}</Button></Stage>
)
export function Banned() {
  const ban = useApp((s) => s.ban)!
  return <Stage><Reveal as="h1" className="display text-[52px]" text="You are banned" /><p className="mt-3 text-lg text-muted">{ban.expires_at ? `You can come back on ${formatFull(ban.expires_at)}.` : 'This ban has no end date.'}</p><blockquote className="my-8 border-l-4 border-danger pl-5 text-lg"><span className="block quiet-label">Reason</span>{ban.reason}</blockquote><Button onClick={() => void signOut()}>Log out</Button></Stage>
}
export const Unconfigured = () => (
  <Stage><h1 className="display text-[52px]">Connect your database</h1><p className="mt-2 text-muted">The site is running, but it does not know which Supabase project to use yet.</p>
    <ol className="mt-5 grid list-decimal gap-2.5 pl-5 text-sm leading-relaxed marker:text-faint"><li>Create a free project on supabase.com.</li><li>Run the SQL files from <code className="rounded bg-press px-1">supabase/migrations</code> in order.</li><li>Set <code className="rounded bg-press px-1">VITE_SUPABASE_URL</code> and <code className="rounded bg-press px-1">VITE_SUPABASE_PUBLISHABLE_KEY</code>, then build again.</li></ol>
    <p className="mt-5 text-sm text-faint">The readme in the repository has every step.</p></Stage>
)

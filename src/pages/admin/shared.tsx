import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useProfile } from '@/store/profiles'
import { Button } from '@/ui/controls'
import { Empty } from '@/ui/effects'
import { Avatar } from '@/ui/people'
import { Link } from 'react-router'

/** Loads data for a page and keeps showing the old data while it reloads. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string }>({})
  const run = useCallback(() => { let on = true; load().then((data) => on && setState({ data })).catch((e: Error) => on && setState((s) => ({ ...s, error: e.message }))); return () => { on = false } }, deps) // eslint-disable-line
  useEffect(run, [run])
  return { ...state, reload: () => void run(), set: (fn: (d: T) => T) => setState((s) => (s.data === undefined ? s : { data: fn(s.data) })) }
}
export function Loaded<T>({ from, children }: { from: { data?: T; error?: string; reload: () => void }; children: (d: T) => ReactNode }) {
  if (from.data !== undefined) return <>{children(from.data)}</>
  if (from.error) return <Empty title="This did not load" text={from.error}><Button onClick={from.reload}>Try again</Button></Empty>
  return <div aria-busy="true" aria-label="Loading" className="grid gap-2.5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-16 rounded-xl!" style={{ opacity: 1 - i * 0.17 }} />)}</div>
}
export function Person({ id, size = 24 }: { id: string | null; size?: number }) {
  const p = useProfile(id)
  if (!id) return <span className="text-muted">Deleted member</span>
  return <Link to={p ? `/u/${p.username}` : '#'} className="inline-flex max-w-full items-center gap-2 align-middle font-medium hover:underline"><Avatar profile={p} size={size} /><span className="truncate">{p?.display_name ?? '…'}</span></Link>
}
export const Panel = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`rounded-2xl border border-line ${className}`}>{children}</div>

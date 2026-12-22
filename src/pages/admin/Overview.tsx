import { useEffect, useState } from 'react'
import { animate } from 'motion/react'
import * as m from 'motion/react-m'
import { Table2 } from 'lucide-react'
import { formatDate, formatNumber, plural } from '@/lib/format'
import { rpc } from '@/lib/supabase'
import { reducedMotion } from '@/lib/theme'
import { IconButton, Segments } from '@/ui/controls'
import { Loaded, Panel, useLoad } from './shared'

type Day = { day: string; messages: number; signups: number }
type Stats = { users: number; users_week: number; messages: number; messages_day: number; active_day: number; online: number; open_reports: number; active_bans: number; daily: Day[]; top_channels: { name: string; messages: number }[] }

function Count({ to }: { to: number }) {
  const [n, setN] = useState(reducedMotion() ? to : 0)
  useEffect(() => { if (reducedMotion()) return setN(to); const c = animate(0, to, { duration: 0.9, ease: [0.2, 0.8, 0.2, 1], onUpdate: (v) => setN(Math.round(v)) }); return () => c.stop() }, [to])
  return <>{formatNumber(n)}</>
}
export function Overview() {
  const stats = useLoad(() => rpc<Stats>('admin_stats'), [])
  return <Loaded from={stats}>{(s) => (
    <div className="grid gap-8">
      <dl className="grid grid-cols-2 gap-y-6 border-t border-line pt-6 lg:grid-cols-4">
        {[['Members', s.users, `${formatNumber(s.users_week)} joined this week`], ['Active today', s.active_day, `${formatNumber(s.online)} online now`], ['Messages', s.messages, `${formatNumber(s.messages_day)} in the last 24 hours`], ['Open reports', s.open_reports, plural(s.active_bans, 'active ban')]].map(([label, n, note], i) => (
          <div key={label} className={`grid content-start px-5 first:pl-0 ${i % 2 ? 'border-l border-line' : ''} lg:border-l lg:first:border-l-0`}><dt className="order-2 text-[15px] font-semibold">{label}</dt><dd className="num order-1 text-[clamp(48px,5vw,72px)] leading-none font-[760] tracking-[-.03em] [font-stretch:80%]"><Count to={n as number} /></dd><dd className="order-3 text-[13px] text-faint">{note}</dd></div>))}
      </dl>
      <Daily days={s.daily} />
      <Panel className="py-6"><h2 className="display text-[28px]">Busiest channels</h2><p className="mb-4 text-[13px] text-faint">Messages in the last 30 days</p>
        {s.top_channels.length ? <ul className="grid gap-3">{s.top_channels.map((c) => <li key={c.name} className="grid grid-cols-[minmax(90px,160px)_1fr_auto] items-center gap-4 text-sm"><span className="truncate font-medium">{c.name}</span><span className="h-3"><m.span initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }} className="block h-full origin-left rounded-r-[4px] bg-[var(--c-bar)]" style={{ width: `${(c.messages / s.top_channels[0].messages) * 100}%` }} /></span><span className="num text-muted">{formatNumber(c.messages)}</span></li>)}</ul> : <p className="text-sm text-muted">No messages yet.</p>}</Panel>
    </div>)}</Loaded>
}
function Daily({ days }: { days: Day[] }) {
  const [metric, setMetric] = useState<'messages' | 'signups'>('messages'), [table, setTable] = useState(false), word = metric === 'messages' ? 'message' : 'sign-up'
  const peak = Math.max(1, ...days.map((d) => d[metric])), step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 1e4, 1e5, 1e6].find((x) => peak / x <= 4) ?? 1e7, top = Math.ceil(peak / step) * step, ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step)
  return (
    <Panel className="py-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h2 className="display text-[28px]">{metric === 'messages' ? 'Messages per day' : 'New members per day'}</h2><p className="text-[13px] text-faint">Last 30 days</p></div>
        <div className="flex items-center gap-2"><Segments label="Show" value={metric} onChange={setMetric} options={[{ value: 'messages', label: 'Messages' }, { value: 'signups', label: 'New members' }]} /><IconButton icon={Table2} label={table ? 'Show as chart' : 'Show as table'} active={table} onClick={() => setTable(!table)} /></div></div>
      {table ? <div className="scroll-area max-h-60"><table className="num w-full text-sm"><thead><tr className="text-left text-faint"><th className="py-1.5 font-medium">Day</th><th className="py-1.5 text-right font-medium">{metric === 'messages' ? 'Messages' : 'New members'}</th></tr></thead><tbody>{[...days].reverse().map((d) => <tr key={d.day} className="border-t border-line"><td className="py-1.5">{formatDate(d.day)}</td><td className="text-right">{formatNumber(d[metric])}</td></tr>)}</tbody></table></div>
        : <div role="img" aria-label={`${plural(days.reduce((n, d) => n + d[metric], 0), word)} in the last 30 days. Use the table button for exact numbers.`} className="relative h-56 pb-6 pl-9">
          {ticks.map((t) => <div key={t} className="absolute right-0 left-9 h-px bg-line" style={{ bottom: `calc(24px + (100% - 24px) * ${t / top})` }}><span className="num absolute right-full -translate-y-1/2 pr-2.5 text-xs text-faint">{formatNumber(t)}</span></div>)}
          <div className="relative flex h-full items-stretch gap-[2px]">{days.map((d, i) => (
            <div key={d.day} data-tip={`${plural(d[metric], word)}, ${formatDate(d.day)}`} className="group relative flex flex-1 items-end justify-center">
              <m.div key={metric} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.5, delay: i * 0.012, ease: [0.2, 0.8, 0.2, 1] }} className="w-full max-w-6 origin-bottom rounded-t-[4px] bg-[var(--c-bar)] transition-opacity group-hover:opacity-75" style={{ height: `${(d[metric] / top) * 100}%`, minHeight: d[metric] ? 2 : 0 }} />
              {(days.length - 1 - i) % 7 === 0 && <span className="absolute top-full pt-1.5 text-xs whitespace-nowrap text-faint">{new Date(d.day).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>}
            </div>))}</div>
        </div>}
    </Panel>
  )
}

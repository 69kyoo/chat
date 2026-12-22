import { useEffect, useState } from 'react'
import * as m from 'motion/react-m'
import { formatDate, formatFull, formatTime } from '@/lib/format'

const when = (at: string) => new Date(at).toDateString() === new Date().toDateString() ? `Today, ${formatTime(at)}` : `${formatDate(at)}, ${formatTime(at)}`
import { rpc } from '@/lib/supabase'
import type { Message, Presence } from '@/lib/types'
import { saveSettings, useApp } from '@/store/app'
import { saveStatus } from '@/store/personal'
import { toastOk } from '@/store/ui'
import { Button, Field, Segments, TextInput } from './controls'
import { Scribe } from './effects'
import { ModalFrame, ModalHeader } from './overlays'

export const presenceOptions: { value: Presence; label: string; hint: string }[] = [
  { value: 'online', label: 'Online', hint: 'Shown as here' },
  { value: 'away', label: 'Away', hint: 'Shown as away' },
  { value: 'dnd', label: 'Do not disturb', hint: 'No pop-up notices' },
  { value: 'invisible', label: 'Invisible', hint: 'Shown as offline' },
]
const ideas = ['In a meeting', 'Focusing, back soon', 'Commuting', 'Out sick', 'On holiday', 'Working from home']

export function StatusDialog({ close }: { close: () => void }) {
  const me = useApp((s) => s.me)!, settings = useApp((s) => s.settings)!
  const [text, setText] = useState(me.status), [presence, setPresence] = useState(settings.presence), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try {
      if (text.trim() !== me.status) await saveStatus(text)
      if (presence !== settings.presence) await saveSettings({ presence })
      toastOk('Status saved'); close()
    } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <ModalFrame title="Your status" onClose={close} width={500}>
      <ModalHeader title="Your status" text="A line under your name that everyone can see, and how you show up." onClose={close} />
      <form className="grid gap-5 p-6 pl-7" onSubmit={save}>
        <Field label="Status line" hint={`${80 - text.length} characters left`}>{(p) => <TextInput {...p} data-autofocus maxLength={80} placeholder="What are you up to?" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <div className="-mt-2 flex flex-wrap gap-1.5">
          {ideas.map((i) => <m.button key={i} type="button" whileTap={{ scale: 0.95 }} onClick={() => setText(i)} className="h-8 rounded-[7px] border border-line px-2.5 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-text">{i}</m.button>)}
          {text && <button type="button" onClick={() => setText('')} className="h-8 px-2.5 text-[13px] font-semibold text-muted underline-offset-4 hover:text-text hover:underline">Clear</button>}
        </div>
        <Segments label="Show me as" value={presence} onChange={(v) => setPresence(v as Presence)} options={presenceOptions.map(({ value, label }) => ({ value, label }))} />
        <p className="-mt-3 text-[13px] text-muted">{presenceOptions.find((o) => o.value === presence)?.hint}.</p>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="mt-1 flex justify-end gap-2 border-t border-line pt-5"><Button look="quiet" onClick={close}>Cancel</Button><Button type="submit" look="primary" busy={busy}>Save status</Button></div>
      </form>
    </ModalFrame>
  )
}

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const mod = mac ? '⌘' : 'Ctrl'
export const shortcuts: [string[], string][] = [
  [[mod, 'K'], 'Find anything or run a command'],
  [['Alt', '↑'], 'Previous room'], [['Alt', '↓'], 'Next room'],
  [['Alt', 'Shift', '↓'], 'Next room with something new'],
  [['↑'], 'Edit your last message, from an empty box'],
  [['Shift', 'Enter'], 'New line while writing'],
  [['Esc'], 'Close, cancel a reply or stop editing'],
  [['?'], 'Show these shortcuts'],
]
export const Keys = ({ keys }: { keys: string[] }) => <span className="flex gap-1">{keys.map((k) => <kbd key={k} className="grid h-6 min-w-6 place-items-center rounded-[5px] border border-b-2 border-line-strong bg-hover px-1.5 font-sans text-[12px] font-semibold">{k}</kbd>)}</span>

export function ShortcutsDialog({ close }: { close: () => void }) {
  return (
    <ModalFrame title="Keyboard shortcuts" onClose={close} width={520}>
      <ModalHeader title="Keyboard shortcuts" onClose={close} />
      <dl className="grid px-7 pb-7">
        {shortcuts.map(([keys, text]) => <div key={text} className="flex items-center justify-between gap-6 border-t border-line py-3 first:border-t-0"><dt className="text-[15px]">{text}</dt><dd><Keys keys={keys} /></dd></div>)}
      </dl>
    </ModalFrame>
  )
}

type Version = { content: string; at: string; current?: boolean }
export function HistoryDialog({ message, close }: { message: Message; close: () => void }) {
  const [list, setList] = useState<Version[] | null>(null), [error, setError] = useState('')
  useEffect(() => { void rpc<Version[]>('message_history', { p_id: message.id }).then(setList, (e) => setError((e as Error).message)) }, [message.id])
  return (
    <ModalFrame title="Edit history" onClose={close} width={560}>
      <ModalHeader title="Edit history" text="Every version of this message, oldest first." onClose={close} />
      <ol className="scroll-area grid max-h-[60vh] px-7 pb-7">
        {error ? <p role="alert" className="py-6 text-sm text-danger">{error}</p> : !list ? <Scribe className="my-6 w-40" /> : list.map((v, i) => (
          <m.li key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="grid grid-cols-[104px_minmax(0,1fr)] gap-4 border-t border-line py-3.5 first:border-t-0">
            <span className="grid content-start text-right text-[12px] leading-tight text-faint"><b className={v.current ? 'tint font-bold' : 'font-semibold text-muted'}>{v.current ? 'Now' : `Version ${i + 1}`}</b><time dateTime={v.at} title={formatFull(v.at)} className="num">{when(v.at)}</time></span>
            <p className={`text-[15px] leading-relaxed break-words whitespace-pre-wrap ${v.current ? '' : 'text-muted'}`}>{v.content}</p>
          </m.li>
        ))}
      </ol>
    </ModalFrame>
  )
}

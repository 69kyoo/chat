import { useMemo, useState } from 'react'
import * as m from 'motion/react-m'
import { Search } from 'lucide-react'
import { Popover } from '@/ui/overlays'
import { emojiGroups } from './emoji'

const groups = emojiGroups.map(([name, list]) => ({ name, items: list.split('|').map((x) => { const i = x.indexOf(' '); return { e: x.slice(0, i), words: x.slice(i + 1) } }) }))
const recentKey = 'chat-emoji'
const recent = (): string[] => { try { return JSON.parse(localStorage.getItem(recentKey) ?? '[]') } catch { return [] } }

export default function EmojiPicker({ anchor, onClose, onPick }: { anchor: HTMLElement | null; onClose: () => void; onPick: (emoji: string) => void }) {
  const [q, setQ] = useState(''), [hover, setHover] = useState(''), used = useMemo(recent, [])
  const pick = (e: string) => { try { localStorage.setItem(recentKey, JSON.stringify([e, ...used.filter((x) => x !== e)].slice(0, 16))) } catch { /* private mode */ } onPick(e) }
  const found = q ? [{ name: 'Results', items: groups.flatMap((g) => g.items).filter((x) => x.words.includes(q.toLowerCase())) }] : [...(used.length ? [{ name: 'Recent', items: used.map((e) => ({ e, words: '' })) }] : []), ...groups]
  return (
    <Popover anchor={anchor} onClose={onClose} side="top" align="end" label="Emoji" className="w-[328px] max-w-[calc(100vw-20px)]">
      <label className="flex items-center gap-2.5 border-b border-line px-3.5"><Search size={16} className="text-faint" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an emoji" aria-label="Find an emoji" className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" /></label>
      <div className="scroll-area h-64 px-2 pb-2">
        {found.map((g) => (
          <section key={g.name}><h3 className="sticky top-0 z-10 bg-overlay px-1.5 py-1.5 text-[13px] font-medium text-faint">{g.name}</h3>
            <div className="grid grid-cols-8">{g.items.map(({ e, words }) => <m.button key={e} type="button" aria-label={words || e} onClick={() => pick(e)} onPointerEnter={() => setHover(words)} whileHover={{ scale: 1.22 }} whileTap={{ scale: 0.9 }} className="grid aspect-square place-items-center rounded-lg text-[21px] hover:bg-hover">{e}</m.button>)}</div>
            {!g.items.length && <p className="py-8 text-center text-sm text-muted">No emoji for that word.</p>}</section>
        ))}
      </div>
      <p className="h-8 truncate border-t border-line px-3.5 text-[13px] leading-8 text-faint">{hover || 'Pick one'}</p>
    </Popover>
  )
}

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Check, CircleAlert, Info, X, type LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router'
import { cx } from '@/lib/format'
import { quick, soft, spring } from '@/lib/motion'
import { useUi } from '@/store/ui'
import { useProfile } from '@/store/profiles'
import { Avatar } from './people'
import { IconButton } from './controls'

const layers = () => document.getElementById('layers')!
const focusable = 'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'
let openModals = 0

/** Moves focus in, keeps the page behind inert, and gives focus back on close. */
function useModalFocus(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, root = document.getElementById('root')!
    openModals++; root.inert = true
    if (!ref.current?.contains(document.activeElement)) (ref.current?.querySelector<HTMLElement>('[autofocus],[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>(focusable))?.focus()
    return () => { if (!--openModals) root.inert = false; before?.focus?.({ preventScroll: true }) }
  }, [ref])
}
function trapTab(e: KeyboardEvent, el: HTMLElement | null) {
  if (e.key !== 'Tab' || !el) return
  const items = [...el.querySelectorAll<HTMLElement>(focusable)].filter((x) => x.offsetParent)
  const first = items[0], last = items.at(-1)
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
}

export function ModalFrame({ title, onClose, children, width = 460, top }: { title: string; onClose: () => void; children: ReactNode; width?: number; top?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useModalFocus(ref)
  return (
    <m.div className={cx('fixed inset-0 z-40 grid justify-items-center overflow-y-auto p-4', top ? 'items-start pt-[12vh]' : 'items-end sm:items-center')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }} style={{ background: 'color-mix(in oklab, var(--bg) 78%, transparent)' }}>
      <m.div ref={ref} role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } trapTab(e, ref.current) }}
        initial={{ opacity: 0, y: 28, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 14, scale: 0.98, transition: quick }} transition={soft}
        className="relative w-full overflow-hidden rounded-modal border border-line bg-overlay shadow-float" style={{ maxWidth: width }}>
        <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-accent" />{children}</m.div>
    </m.div>
  )
}
export function Modal({ open, ...p }: Parameters<typeof ModalFrame>[0] & { open: boolean }) {
  return createPortal(<AnimatePresence>{open && <ModalFrame {...p} />}</AnimatePresence>, layers())
}
export const ModalHeader = ({ title, text, onClose }: { title: string; text?: ReactNode; onClose: () => void }) => (
  <div className="flex items-start gap-4 p-6 pb-0 pl-7"><div className="grid flex-1 gap-1.5"><h2 className="display text-[26px]">{title}</h2>{text && <p className="text-sm leading-relaxed text-muted">{text}</p>}</div><IconButton icon={X} label="Close" tip={false} onClick={onClose} className="-mt-1.5 -mr-2" /></div>
)

/** Floating panel attached to an element. Flips when there is no room, closes on Escape or outside press. */
export function Popover({ anchor, onClose, children, side = 'bottom', align = 'start', className, label, role = 'dialog', gap = 8 }: {
  anchor: HTMLElement | null; onClose: () => void; children: ReactNode; side?: 'top' | 'bottom' | 'right' | 'left'; align?: 'start' | 'end'; className?: string; label: string; role?: string; gap?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null)
  useLayoutEffect(() => {
    if (!anchor) return
    const place = () => {
      const a = anchor.getBoundingClientRect(), el = ref.current
      if (!el) return
      const w = el.offsetWidth, h = el.offsetHeight, pad = 10
      let left = 0, top = 0, origin = ''
      if (side === 'top' || side === 'bottom') {
        const below = side === 'bottom' ? a.bottom + gap + h < innerHeight - pad || a.top - gap - h < pad : a.top - gap - h < pad
        top = below ? a.bottom + gap : a.top - gap - h
        left = align === 'start' ? a.left : a.right - w
        origin = `${align === 'start' ? 'left' : 'right'} ${below ? 'top' : 'bottom'}`
      } else {
        const right = side === 'right' ? a.right + gap + w < innerWidth - pad : a.left - gap - w < pad
        left = right ? a.right + gap : a.left - gap - w; top = a.top
        origin = `${right ? 'left' : 'right'} top`
      }
      setPos({ left: Math.max(pad, Math.min(left, innerWidth - w - pad)), top: Math.max(pad, Math.min(top, innerHeight - h - pad)), origin })
    }
    place()
    const ro = new ResizeObserver(place); if (ref.current) ro.observe(ref.current)
    addEventListener('resize', place)
    return () => { ro.disconnect(); removeEventListener('resize', place) }
  }, [anchor, side, align, gap])
  useEffect(() => {
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !anchor?.contains(t)) onClose() }
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); anchor?.focus() } }
    addEventListener('pointerdown', down, true); addEventListener('keydown', key, true)
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', key, true) }
  }, [anchor, onClose])
  return createPortal(
    <m.div ref={ref} role={role} aria-label={label} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: pos ? 1 : 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }} transition={spring}
      style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, transformOrigin: pos?.origin }} className={cx('float-panel z-50', className)}>{children}</m.div>, layers())
}

export type MenuItem = { label: string; icon?: LucideIcon; run: () => void; danger?: boolean; checked?: boolean; hint?: string } | 'line' | false | null | undefined
export function Menu({ items, onClose, ...p }: { items: MenuItem[]; onClose: () => void; anchor: HTMLElement | null; label: string; side?: 'top' | 'bottom' | 'right' | 'left'; align?: 'start' | 'end' }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }) }, [])
  const list = items.filter((x): x is Exclude<MenuItem, false | null | undefined> => !!x)
  const move = (e: KeyboardEvent) => {
    const els = [...ref.current!.querySelectorAll<HTMLElement>('[role=menuitem]')], i = els.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? -1 : null
    if (e.key === 'Tab') onClose()
    if (next !== null) { e.preventDefault(); els.at(next % els.length)?.focus() }
  }
  return (
    <Popover role="menu" onClose={onClose} {...p}>
      <div ref={ref} onKeyDown={move} className="grid min-w-56 gap-px p-1.5">
        {list.map((it, i) => it === 'line' ? (i > 0 && i < list.length - 1 && <div key={i} role="separator" className="mx-2 my-1 h-px bg-line" />) : (
          <button key={i} type="button" role="menuitem" onClick={() => { onClose(); it.run() }}
            className={cx('group/item relative flex min-h-9 items-center gap-3 rounded-[7px] px-2.5 py-1.5 text-left text-sm outline-none transition-[background-color,padding] duration-150 hover:bg-hover hover:pl-3.5 focus-visible:bg-hover focus-visible:pl-3.5', it.danger ? 'text-danger' : 'text-text')}>
            <span aria-hidden className={cx('absolute inset-y-2 left-1 w-[3px] scale-y-0 rounded-full transition-transform duration-150 group-hover/item:scale-y-100 group-focus-visible/item:scale-y-100', it.danger ? 'bg-danger' : 'bg-accent')} />
            {it.icon && <it.icon size={16} strokeWidth={1.9} className={it.danger ? '' : 'text-muted'} />}
            <span className="grid flex-1"><span>{it.label}</span>{it.hint && <span className="text-xs text-faint">{it.hint}</span>}</span>
            {it.checked && <Check size={15} className="tint" />}
          </button>
        ))}
      </div>
    </Popover>
  )
}
/** Keeps the open state and the anchor element together. */
export function useAnchor() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return { anchor, open: !!anchor, toggle: (e: { currentTarget: HTMLElement }) => { const el = e.currentTarget; setAnchor((a) => (a ? null : el)) }, close: () => setAnchor(null) }
}

/** One tooltip for the whole app. Any element with data-tip uses it. */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null)
  useEffect(() => {
    let timer = 0, current: Element | null = null, warm = 0
    const hide = () => { clearTimeout(timer); if (current) warm = Date.now(); current = null; setTip(null) }
    const show = (e: Event) => {
      const el = (e.target as Element).closest?.('[data-tip]') ?? null
      if (el === current) return
      hide()
      if (!el || (e.type === 'focusin' && !el.matches(':focus-visible')) || (e as PointerEvent).pointerType === 'touch') return
      current = el
      timer = window.setTimeout(() => {
        if (!el.isConnected) return
        const r = el.getBoundingClientRect(), below = r.top < 56
        setTip({ text: el.getAttribute('data-tip')!, x: Math.max(60, Math.min(innerWidth - 60, r.left + r.width / 2)), y: below ? r.bottom + 8 : r.top - 8, below })
      }, Date.now() - warm < 250 ? 0 : 420)
    }
    addEventListener('pointerover', show); addEventListener('focusin', show); addEventListener('pointerdown', hide); addEventListener('scroll', hide, true); addEventListener('focusout', hide)
    return () => { removeEventListener('pointerover', show); removeEventListener('focusin', show); removeEventListener('pointerdown', hide); removeEventListener('scroll', hide, true); removeEventListener('focusout', hide) }
  }, [])
  return createPortal(
    <AnimatePresence>
      {tip && <m.div key="tip" aria-hidden className="pointer-events-none fixed z-[70]" style={{ left: tip.x, top: tip.y }} initial={{ opacity: 0, y: tip.below ? -4 : 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.13 }}>
        <div className={cx('-translate-x-1/2 rounded-[6px] bg-text px-2 py-1 text-xs font-semibold whitespace-nowrap text-bg shadow-float', !tip.below && '-translate-y-full')}>{tip.text}</div></m.div>}
    </AnimatePresence>, layers())
}

export function Toasts() {
  const { toasts, dismiss } = useUi()
  return createPortal(
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-3 top-3 z-[60] grid justify-items-center gap-2 sm:inset-x-auto sm:right-4 sm:justify-items-end">
      <AnimatePresence mode="popLayout">{toasts.map((t) => <ToastCard key={t.id} toast={t} onClose={() => dismiss(t.id)} />)}</AnimatePresence>
    </div>, layers())
}
function ToastCard({ toast: t, onClose }: { toast: ReturnType<typeof useUi.getState>['toasts'][number]; onClose: () => void }) {
  const profile = useProfile(t.userId), navigate = useNavigate()
  const Icon = t.tone === 'ok' ? Check : t.tone === 'error' ? CircleAlert : Info
  return (
    <m.div layout initial={{ opacity: 0, y: -18, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 40, transition: quick }} transition={spring}
      drag="x" dragSnapToOrigin dragElastic={0.5} dragConstraints={{ left: 0, right: 0 }} onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 90) onClose() }}
      className="float-panel pointer-events-auto relative flex w-full max-w-[360px] items-center gap-3 overflow-hidden p-3 pr-2 pl-4">
      <span aria-hidden className={cx('absolute inset-y-0 left-0 w-1', t.tone === 'error' ? 'bg-danger' : 'bg-accent')} />
      {profile ? <Avatar profile={profile} size={34} /> : <span className={cx('grid size-8 shrink-0 place-items-center rounded-[7px]', t.tone === 'error' ? 'bg-[color-mix(in_oklab,var(--danger)_16%,transparent)] text-danger' : 'tint-bg tint')}><Icon size={17} /></span>}
      <button type="button" disabled={!t.to} onClick={() => { onClose(); if (t.to) navigate(t.to) }} className="grid min-w-0 flex-1 cursor-default text-left enabled:cursor-pointer">
        <span className="text-sm leading-snug font-medium">{t.title}</span>{t.body && <span className="truncate text-[13px] text-muted">{t.body}</span>}
      </button>
      <IconButton icon={X} label="Dismiss" tip={false} size={30} iconSize={15} onClick={onClose} />
    </m.div>
  )
}

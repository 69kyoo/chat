import { useEffect, useRef, type ReactNode } from 'react'
import { useMotionValue, useSpring, useTransform, type MotionValue } from 'motion/react'
import * as m from 'motion/react-m'
import { finePointer } from '@/lib/pointer'
import { reducedMotion } from '@/lib/theme'

/** Leans a few pixels toward the cursor. */
export function Magnetic({ children, strength = 0.22, className }: { children: ReactNode; strength?: number; className?: string }) {
  const x = useSpring(0, { stiffness: 300, damping: 20 }), y = useSpring(0, { stiffness: 300, damping: 20 })
  return (
    <m.div className={className} style={{ x, y }} onPointerLeave={() => { x.set(0); y.set(0) }}
      onPointerMove={(e) => { if (e.pointerType !== 'mouse' || reducedMotion()) return; const r = e.currentTarget.getBoundingClientRect(); x.set((e.clientX - r.left - r.width / 2) * strength); y.set((e.clientY - r.top - r.height / 2) * strength) }}>{children}</m.div>
  )
}

export function Tilt({ children, max = 5, className }: { children: ReactNode; max?: number; className?: string }) {
  const px = useMotionValue(0), py = useMotionValue(0)
  const rotateY = useSpring(useTransform(px, [-0.5, 0.5], [-max, max]), { stiffness: 220, damping: 24 }), rotateX = useSpring(useTransform(py, [-0.5, 0.5], [max, -max]), { stiffness: 220, damping: 24 })
  return (
    <m.div className={className} style={{ rotateX, rotateY, transformPerspective: 900 }} onPointerLeave={() => { px.set(0); py.set(0) }}
      onPointerMove={(e) => { if (e.pointerType !== 'mouse' || reducedMotion()) return; const r = e.currentTarget.getBoundingClientRect(); px.set((e.clientX - r.left) / r.width - 0.5); py.set((e.clientY - r.top) / r.height - 0.5) }}>{children}</m.div>
  )
}

/** One soft light that follows the cursor. It only shows at night (--lamp is 0 by day). Only transforms are animated. */
export function Lamp() {
  const x = useSpring(typeof innerWidth === 'number' ? innerWidth * 0.55 : 0, { stiffness: 40, damping: 18 }), y = useSpring(160, { stiffness: 40, damping: 18 })
  useEffect(() => {
    if (!finePointer() || reducedMotion()) return
    const move = (e: PointerEvent) => { x.set(e.clientX); y.set(e.clientY) }
    addEventListener('pointermove', move, { passive: true })
    return () => removeEventListener('pointermove', move)
  }, [x, y])
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden" style={{ opacity: 'var(--lamp)', transition: 'opacity .6s' }}>
      <m.div className="absolute -top-[300px] -left-[300px] size-[600px] rounded-full" style={{ x, y, opacity: 0.07, background: 'radial-gradient(closest-side, var(--accent), transparent)' }} />
    </div>
  )
}

/** Tracks the cursor's x position on the page, for type that widens as it passes. */
export function usePointerX() {
  const x = useMotionValue(-9999)
  useEffect(() => {
    if (!finePointer() || reducedMotion()) return
    const move = (e: PointerEvent) => x.set(e.clientX)
    addEventListener('pointermove', move, { passive: true }); return () => removeEventListener('pointermove', move)
  }, [x])
  return x
}
/** A letter that grows wider as the cursor comes near. */
export function Letter({ children, x, from = 88, to = 125, reach = 260 }: { children: string; x: MotionValue<number>; from?: number; to?: number; reach?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const near = useTransform(x, (v) => { const r = ref.current?.getBoundingClientRect(); return r ? Math.max(0, 1 - Math.abs(v - r.left - r.width / 2) / reach) : 0 })
  const width = useSpring(near, { stiffness: 160, damping: 22 }), stretch = useTransform(width, (v) => `${from + v * (to - from)}%`)
  return <m.span ref={ref} style={{ fontStretch: stretch }}>{children}</m.span>
}
export function Wordmark({ text, className }: { text: string; className?: string }) {
  const x = usePointerX()
  return <span aria-hidden className={className}>{[...text].map((c, i) => <Letter key={i} x={x}>{c}</Letter>)}</span>
}

/** The mark of an empty page: a margin with nothing written beside it yet. */
export function MarginMark({ size = 1 }: { size?: number }) {
  return (
    <span aria-hidden className="flex gap-2" style={{ zoom: size }}>
      <span className="w-[5px] rounded-full bg-accent" style={{ height: 52 }} />
      <span className="grid content-start gap-2 pt-0.5">{[44, 30, 18].map((w, i) => <m.span key={i} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.15 + i * 0.08, type: 'spring', stiffness: 200, damping: 24 }} className="h-[9px] origin-left rounded-full bg-press" style={{ width: w }} />)}</span>
    </span>
  )
}

export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto grid max-w-sm justify-items-center gap-3 px-6 py-14 text-center">
      <div className="mb-3"><MarginMark /></div>
      <h2 className="display text-[26px]">{title}</h2>{text && <p className="text-sm leading-relaxed text-muted">{text}</p>}{children && <div className="mt-2">{children}</div>}
    </m.div>
  )
}

/** A line being written, used while something loads. */
export const Scribe = ({ className }: { className?: string }) => <span aria-hidden className={`block h-[3px] overflow-hidden rounded-full bg-press ${className ?? ''}`}><span className="block h-full w-full bg-accent" style={{ animation: 'scribe 1.3s cubic-bezier(.6,0,.3,1) infinite' }} /></span>

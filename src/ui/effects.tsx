import { useEffect, useRef, type ReactNode } from 'react'
import { useMotionValue, useSpring, useTransform } from 'motion/react'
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

/** Two slow lights behind the app, and a third that follows the cursor. Only transforms are animated. */
export function Ambient() {
  const x = useSpring(typeof innerWidth === 'number' ? innerWidth * 0.6 : 0, { stiffness: 38, damping: 18 }), y = useSpring(120, { stiffness: 38, damping: 18 })
  useEffect(() => {
    if (!finePointer() || reducedMotion()) return
    const move = (e: PointerEvent) => { x.set(e.clientX); y.set(e.clientY) }
    addEventListener('pointermove', move, { passive: true })
    return () => removeEventListener('pointermove', move)
  }, [x, y])
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="ambient -top-[18vh] -left-[8vw] h-[52vh] w-[44vw]" style={{ background: 'var(--accent)', animation: 'drift-a 26s ease-in-out infinite alternate' }} />
      <div className="ambient -right-[10vw] -bottom-[22vh] h-[56vh] w-[46vw]" style={{ background: '#3f93a8', animation: 'drift-b 32s ease-in-out infinite alternate' }} />
      <m.div className="absolute -top-[190px] -left-[190px] size-[380px] rounded-full" style={{ x, y, opacity: 'var(--glow)', background: 'radial-gradient(closest-side, var(--accent), transparent)' }} />
    </div>
  )
}

/**
 * The signature of the sign-in page: a wall of windows at dusk. A few are lit, some flicker on and off as people
 * come and go, and the ones near the cursor light up. Drawn on one canvas and paused when off screen.
 */
export function Windows({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')!, still = reducedMotion()
    const colors = ['#ffc061', '#ffc061', '#ffd796', '#ff8a7a', '#6db9ff', '#4cd3c2', '#f58bb8', '#a99bff']
    let cells: { x: number; y: number; lit: number; goal: number; color: string; next: number }[] = []
    let w = 0, h = 0, frame = 0, mouse = { x: -999, y: -999 }, unlit = '', visible = true, last = 0
    const cw = 26, chh = 38, gx = 22, gy = 26
    const measure = () => {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio, 2)
      w = r.width; h = r.height; canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const cols = Math.ceil(w / (cw + gx)), rows = Math.ceil(h / (chh + gy)), ox = (w - cols * (cw + gx) + gx) / 2, oy = (h - rows * (chh + gy) + gy) / 2
      cells = Array.from({ length: cols * rows }, (_, i) => { const on = Math.random() < 0.13 ? 0.35 + Math.random() * 0.65 : 0; return { x: ox + (i % cols) * (cw + gx), y: oy + Math.floor(i / cols) * (chh + gy), lit: on, goal: on, color: colors[Math.floor(Math.random() * colors.length)], next: Math.random() * 14000 } })
      paint()
    }
    const theme = () => { unlit = getComputedStyle(document.documentElement).getPropertyValue('--unlit'); paint() }
    const paint = () => {
      ctx.clearRect(0, 0, w, h)
      for (const c of cells) {
        ctx.globalAlpha = 1; ctx.fillStyle = unlit; ctx.beginPath(); ctx.roundRect(c.x, c.y, cw, chh, 7); ctx.fill()
        if (c.lit > 0.02) {
          ctx.fillStyle = c.color
          ctx.globalAlpha = c.lit * 0.13; ctx.beginPath(); ctx.roundRect(c.x - 7, c.y - 7, cw + 14, chh + 14, 13); ctx.fill()
          ctx.globalAlpha = c.lit * 0.92; ctx.beginPath(); ctx.roundRect(c.x, c.y, cw, chh, 7); ctx.fill()
        }
      }
      ctx.globalAlpha = 1
    }
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick)
      if (!visible || document.hidden || t - last < 24) return
      const dt = Math.min(60, t - last); last = t
      let changed = false
      for (const c of cells) {
        if ((c.next -= dt) < 0) { c.goal = Math.random() < 0.13 ? 0.35 + Math.random() * 0.65 : 0; c.next = 5000 + Math.random() * 16000 }
        const near = Math.max(0, 1 - Math.hypot(c.x + cw / 2 - mouse.x, c.y + chh / 2 - mouse.y) / 150)
        const goal = Math.max(c.goal, near), step = (goal - c.lit) * (goal > c.lit ? 0.16 : 0.035)
        if (Math.abs(step) > 0.0015) { c.lit += step; changed = true }
      }
      if (changed) paint()
    }
    const move = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); mouse = { x: e.clientX - r.left, y: e.clientY - r.top } }
    const ro = new ResizeObserver(measure), mo = new MutationObserver(theme), io = new IntersectionObserver(([e]) => { visible = e.isIntersecting })
    ro.observe(canvas); mo.observe(document.documentElement, { attributeFilter: ['data-theme'] }); io.observe(canvas)
    theme(); measure()
    if (!still) { addEventListener('pointermove', move, { passive: true }); frame = requestAnimationFrame(tick) }
    return () => { cancelAnimationFrame(frame); ro.disconnect(); mo.disconnect(); io.disconnect(); removeEventListener('pointermove', move) }
  }, [])
  return <canvas ref={ref} aria-hidden className={className} />
}

export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  const lit = [0, 1, 0, 1, 0, 0]
  return (
    <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto grid max-w-sm justify-items-center gap-3 px-6 py-14 text-center">
      <div aria-hidden className="mb-2 grid grid-cols-3 gap-2">{lit.map((on, i) => <span key={i} className="h-7 w-5 rounded-[5px]" style={{ background: on ? 'var(--accent)' : 'var(--press)', boxShadow: on ? '0 0 18px -2px var(--accent)' : undefined }} />)}</div>
      <h2 className="display text-lg">{title}</h2>{text && <p className="text-sm leading-relaxed text-muted">{text}</p>}{children && <div className="mt-2">{children}</div>}
    </m.div>
  )
}

import { useEffect, useMemo } from 'react'
import { useMotionValue, useSpring, useTransform } from 'motion/react'
import * as m from 'motion/react-m'
import { depth, place } from '@/lib/motion'
import { finePointer } from '@/lib/pointer'
import { reducedMotion } from '@/lib/theme'

/*
 * The room behind every page.
 *
 * Three soft lights drift through a field much larger than the screen. Each part of the app looks at a
 * different spot in that field, so moving between pages pans the view, as if you walked to another corner
 * of the same room. Near the cursor the lamp shows the ruling of the paper underneath, and a little dust
 * floats in its light.
 *
 * Everything moves by transform or opacity only. The slow drift is CSS, so it costs no JavaScript per frame;
 * the cursor work runs only on pointer move. Reduced motion and the "Background motion" setting hold it still.
 */

/** Where the view rests in each part of the app, as a share of the screen. */
const views: Record<string, [number, number]> = { '': [0, 0], c: [-0.07, -0.05], saved: [0.06, -0.07], u: [-0.04, 0.07], settings: [0.07, 0.05], admin: [0.09, -0.02], auth: [-0.02, 0.04] }

/** Dust: fixed positions so it does not jump between visits. */
const motes = Array.from({ length: 18 }, (_, i) => {
  const r = (n: number) => { const x = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x) }
  return { left: r(1) * 100, top: r(2) * 100, size: 1.5 + r(3) * 2.5, time: 26 + r(4) * 34, delay: -r(5) * 60, drift: (r(6) - 0.5) * 80, far: r(7) > 0.5 }
})

export function Atmosphere({ section }: { section: string }) {
  const [vx, vy] = views[section] ?? views['']
  const scale = 1 + (place[section] ?? 0) * 0.025
  // The view pans slowly between places: a long, heavy spring, like turning your head.
  const camX = useSpring(0, { stiffness: 26, damping: 16 }), camY = useSpring(0, { stiffness: 26, damping: 16 }), camS = useSpring(1, { stiffness: 26, damping: 16 })
  const still = useMemo(() => typeof window !== 'undefined' && reducedMotion(), [])
  useEffect(() => {
    const set = still ? 'jump' : 'set'
    camX[set](vx * innerWidth); camY[set](vy * innerHeight); camS[set](scale)
  }, [vx, vy, scale, camX, camY, camS, still])

  // The cursor: lights lean away from it a little (far), the ruling follows it exactly (near).
  const px = useMotionValue(typeof innerWidth === 'number' ? innerWidth * 0.6 : 0), py = useMotionValue(220)
  const lean = { stiffness: 50, damping: 20 }
  const farX = useSpring(useTransform(px, (v) => (v / innerWidth - 0.5) * -28), lean), farY = useSpring(useTransform(py, (v) => (v / innerHeight - 0.5) * -20), lean)
  const lampX = useSpring(px, { stiffness: 90, damping: 22 }), lampY = useSpring(py, { stiffness: 90, damping: 22 })
  const backX = useTransform(lampX, (v) => 280 - v), backY = useTransform(lampY, (v) => 280 - v)
  useEffect(() => {
    if (!finePointer() || still) return
    const move = (e: PointerEvent) => { px.set(e.clientX); py.set(e.clientY) }
    addEventListener('pointermove', move, { passive: true })
    return () => removeEventListener('pointermove', move)
  }, [px, py, still])

  useEffect(() => (still ? undefined : govern()), [still])

  return (
    <div aria-hidden className="atmosphere pointer-events-none fixed inset-0 overflow-hidden">
      <m.div className="absolute -inset-[30%]" style={{ x: camX, y: camY, scale: camS }}>
        <m.div className="absolute inset-0" style={{ x: farX, y: farY }}>
          <span className="light light-a" />
          <span className="light light-b" />
          <span className="light light-c" />
        </m.div>
      </m.div>
      {/* The lamp: a circle of light that shows the ruled paper beneath. The circle moves, the ruling stays put. */}
      <m.div className="lamp absolute top-0 left-0 size-[560px] -translate-1/2 overflow-hidden rounded-full" style={{ x: lampX, y: lampY }}>
        <m.div className="ruling absolute top-0 left-0 h-dvh w-dvw" style={{ x: backX, y: backY }} />
      </m.div>
      <m.div className="absolute inset-0" style={{ x: farX, y: farY }}>
        {motes.map((d, i) => (
          <span key={i} className={`mote ${d.far ? 'mote-far' : ''}`}
            style={{ left: `${d.left}%`, top: `${d.top}%`, width: d.size, height: d.size, animationDuration: `${d.time}s`, animationDelay: `${d.delay}s`, '--drift': `${d.drift}px` } as React.CSSProperties} />
        ))}
      </m.div>
      <div className="grain absolute inset-0" />
    </div>
  )
}

/** Perspective shared by everything that moves in depth. */
export const room = { perspective: depth.perspective }

/**
 * Watches the frame rate for a few seconds after the page settles. If this device cannot keep up,
 * the light holds still and the dust and lamp go, so reading and typing stay smooth. Nothing is stored:
 * the next visit measures again.
 */
function govern() {
  let frame = 0, stop = false
  const start = setTimeout(() => {
    const gaps: number[] = []
    let last = performance.now()
    const tick = (now: number) => {
      if (stop) return
      if (!document.hidden) gaps.push(now - last)
      last = now
      if (gaps.length < 90) { frame = requestAnimationFrame(tick); return }
      gaps.sort((a, b) => a - b)
      if (gaps[45] > 30) document.documentElement.dataset.ambientLow = ''
    }
    frame = requestAnimationFrame(tick)
  }, 4000)
  return () => { stop = true; clearTimeout(start); cancelAnimationFrame(frame) }
}

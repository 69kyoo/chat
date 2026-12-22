import { useEffect, useRef, type CSSProperties, type ElementType, type ReactNode } from 'react'
import { animate, AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { duration, ease, stagger } from '@/lib/motion'
import { reducedMotion } from '@/lib/theme'

/*
 * Type that is written in. Words rise out of the line they sit on, characters follow a pen stroke,
 * numbers count up to what they say and text that changes rolls over to the new words.
 * Assistive technology always gets the plain text, never the pieces.
 */

const still = () => typeof window !== 'undefined' && reducedMotion()

/** A word sits in a mask a little taller than the line, so descenders are not cut off. */
const mask = 'inline-block overflow-hidden pb-[.14em] -mb-[.14em] pt-[.04em] -mt-[.04em] align-bottom'

type RevealProps = { text: string; by?: 'word' | 'char'; delay?: number; className?: string; as?: ElementType; style?: CSSProperties }

/**
 * Text that writes itself in. `word` for sentences and titles, `char` for names and short display type.
 * It runs again when the text changes, so new content arrives the same way.
 */
export function Reveal({ text, by = 'word', delay = 0, className, as: Tag = 'span', style }: RevealProps) {
  if (still()) return <Tag className={className} style={style}>{text}</Tag>
  const words = text.split(/(\s+)/)
  let index = 0
  return (
    <Tag className={className} style={style}>
      {by === 'char' && <span className="sr-only">{text}</span>}
      <span key={text} aria-hidden={by === 'char' || undefined}>
        {words.map((w, i) => {
          if (/^\s+$/.test(w)) return w
          if (by === 'word') {
            const at = index++
            return (
              <span key={i} className={mask}>
                <m.span className="inline-block will-change-transform" initial={{ y: '108%', rotate: 3 }} animate={{ y: 0, rotate: 0 }}
                  transition={{ duration: duration.slow, ease: ease.write, delay: delay + at * stagger.word }}>{w}</m.span>
              </span>
            )
          }
          return (
            <span key={i} className="inline-block whitespace-nowrap">
              {[...w].map((c, j) => {
                const at = index++
                return (
                  <span key={j} className={mask}>
                    <m.span className="inline-block will-change-transform" initial={{ y: '110%', opacity: 0 }} animate={{ y: 0, opacity: 1 }}
                      transition={{ duration: duration.slow, ease: ease.write, delay: delay + at * stagger.char }}>{c}</m.span>
                  </span>
                )
              })}
            </span>
          )
        })}
      </span>
    </Tag>
  )
}

/** A number that counts from where it was to where it is. Digits keep their width so nothing shifts. */
export function Count({ value, className, format = (n: number) => String(n) }: { value: number; className?: string; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null), from = useRef(0), fmt = useRef(format)
  fmt.current = format
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (still() || from.current === value) { el.textContent = fmt.current(value); from.current = value; return }
    const start = from.current
    from.current = value
    const run = animate(start, value, { duration: Math.min(1.1, 0.45 + Math.abs(value - start) * 0.04), ease: ease.write, onUpdate: (v) => { el.textContent = fmt.current(Math.round(v)) } })
    return () => { run.stop(); el.textContent = fmt.current(value) }
  }, [value])
  return <span ref={ref} className={`tabular-nums ${className ?? ''}`}>{format(still() ? value : 0)}</span>
}

/** Text that rolls over to its new words when it changes: status lines, labels, room names. */
export function Swap({ children, className }: { children: string; className?: string }) {
  return (
    <span className={`relative inline-grid overflow-hidden align-bottom ${className ?? ''}`}>
      <AnimatePresence initial={false}>
        <Line key={children}>{children}</Line>
      </AnimatePresence>
    </span>
  )
}
function Line({ children }: { children: ReactNode }) {
  const present = useIsPresent()
  return (
    <m.span aria-hidden={!present || undefined} className="col-start-1 row-start-1 truncate"
      initial={{ y: '70%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '-70%', opacity: 0 }}
      transition={{ duration: duration.base, ease: ease.write }}>{children}</m.span>
  )
}

/** A label whose text rolls up to a fresh copy of itself when its link is hovered. Needs a `group` parent. */
export const Roll = ({ children, className }: { children: string; className?: string }) => <span className={`roll ${className ?? ''}`}><span>{children}</span></span>

/** Words for a wait, each letter lifting in turn like a pen moving along the line. */
export function Writing({ text = 'Loading', className }: { text?: string; className?: string }) {
  return (
    <span className={`inline-flex text-[13px] font-semibold text-faint ${className ?? ''}`} aria-hidden>
      {[...text].map((c, i) => <span key={i} className="writing" style={{ animationDelay: `${i * 70}ms` }}>{c}</span>)}
      <span className="writing" style={{ animationDelay: `${text.length * 70}ms` }}>…</span>
    </span>
  )
}

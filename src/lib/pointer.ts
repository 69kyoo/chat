/** One listener for every cursor-reactive surface, at most once per frame. */
export function trackPointer() {
  let frame = 0, last: PointerEvent
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    last = e
    frame ||= requestAnimationFrame(() => {
      frame = 0
      const el = (last.target as Element | null)?.closest?.<HTMLElement>('.glow')
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${last.clientX - r.left}px`)
      el.style.setProperty('--my', `${last.clientY - r.top}px`)
    })
  }, { passive: true })
}
export const finePointer = () => matchMedia('(hover: hover) and (pointer: fine)').matches

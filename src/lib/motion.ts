import type { Transition } from 'motion/react'
export const spring: Transition = { type: 'spring', stiffness: 460, damping: 36, mass: 0.8 }
export const soft: Transition = { type: 'spring', stiffness: 260, damping: 30 }
export const quick: Transition = { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }
export const features = () => import('./motion-features').then((r) => r.default)

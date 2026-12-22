import type { Transition } from 'motion/react'

/*
 * The motion language of CHAT.
 *
 * The idea: one continuous room you move through, lit by a lamp. Pages are sheets at different depths,
 * type is written in rather than switched on, and the light in the background drifts like weather.
 *
 * Durations are short so nothing waits on motion. Anything that answers a person is under 320 ms;
 * only ambient light is slow, and it never blocks anything.
 */

/** Seconds. */
export const duration = { instant: 0.12, quick: 0.2, base: 0.32, slow: 0.6, ambient: 48 } as const

/** Curves. `out` settles, `inOut` travels, `write` is quick to start and long to finish, like a pen stroke. */
export const ease = {
  out: [0.2, 0.8, 0.2, 1],
  inOut: [0.65, 0, 0.35, 1],
  write: [0.16, 1, 0.3, 1],
  exit: [0.4, 0, 1, 1],
} as const satisfies Record<string, [number, number, number, number]>

/** Springs. `snap` for controls, `soft` for panels and layout, `float` for things that follow the cursor. */
export const spring: Transition = { type: 'spring', stiffness: 460, damping: 36, mass: 0.8 }
export const soft: Transition = { type: 'spring', stiffness: 260, damping: 30 }
export const float: Transition = { type: 'spring', stiffness: 120, damping: 18, mass: 0.6 }
export const quick: Transition = { duration: duration.quick, ease: ease.out }

/** Seconds between siblings. Characters are fastest, then words, then items in a list, then sections. */
export const stagger = { char: 0.022, word: 0.045, item: 0.05, section: 0.08 } as const

/** The room. Every 3D move uses this perspective and stays inside these limits. */
export const depth = { perspective: 1600, near: 60, far: -140, tilt: 2.5 } as const

/**
 * Where each part of the app sits. Moving to a higher number goes deeper into the room,
 * moving to a lower one comes back out, so back and forward always feel like opposite moves.
 */
export const place: Record<string, number> = { '': 0, saved: 1, c: 1, u: 2, settings: 3, admin: 3 }

export const features = () => import('./motion-features').then((r) => r.default)

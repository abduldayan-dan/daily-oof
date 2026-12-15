'use client'

import { useEffect } from 'react'

const KONAMI = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
]

/**
 * Listens on the window so it works regardless of focus — which matters,
 * because the capture field is autofocused and would otherwise swallow it.
 */
export function useKonami(onUnlock: () => void) {
  useEffect(() => {
    let index = 0

    const onKey = (event: KeyboardEvent) => {
      // Holding a key sends a stream of keydowns, and every one of them past
      // the first advanced the sequence and then broke it: hold the opening
      // arrow a fraction too long and the next real press no longer matches.
      // Nobody enters a cheat code by holding keys down, so they are not a
      // step — they are the thing that stops it being entered.
      if (event.repeat) return

      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key

      if (key === KONAMI[index]) {
        // Swallow the literal characters in the sequence — the trailing "b a"
        // — because the capture field is autofocused and they land in it
        // otherwise. The keydown arrives before the character is inserted, so
        // this is the only point where it can be stopped; clearing the field
        // afterwards loses the race against the input event.
        //
        // Named keys are left alone: the arrows only move a caret, and
        // swallowing those would break arrow-key navigation inside the notes
        // box for anyone who happened to press four of them in order.
        if (key.length === 1) event.preventDefault()

        index += 1
        if (index === KONAMI.length) {
          index = 0
          onUnlock()
        }
        return
      }

      // A wrong key restarts, but the key itself may be a valid first step.
      index = key === KONAMI[0] ? 1 : 0
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onUnlock])
}

/**
 * Fires once after `ms` of no interaction. Any input resets the clock, and
 * `active` lets the caller stop re-arming while the idle state is showing.
 */
export function useIdle(ms: number, active: boolean, onIdle: () => void) {
  useEffect(() => {
    if (!active) return

    let timer: ReturnType<typeof setTimeout>
    const events = [
      'keydown',
      'mousemove',
      'mousedown',
      'wheel',
      'touchstart',
    ] as const

    const reset = () => {
      clearTimeout(timer)
      timer = setTimeout(onIdle, ms)
    }

    events.forEach((e) => window.addEventListener(e, reset, { passive: true }))
    reset()

    return () => {
      clearTimeout(timer)
      events.forEach((e) => window.removeEventListener(e, reset))
    }
  }, [ms, active, onIdle])
}

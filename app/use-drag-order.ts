'use client'

import { useCallback, useRef, useState } from 'react'

/** Below this the pointer is treated as a click, not a drag. */
const THRESHOLD_PX = 4

export type DragState = {
  draggingId: string | null
  /** Where the row would land, as a gap index in 0..ids.length. */
  targetIndex: number | null
  /** How far the row has been lifted, for the follow-the-pointer transform. */
  offsetY: number
}

const IDLE: DragState = { draggingId: null, targetIndex: null, offsetY: 0 }

/**
 * Pointer-events dragging for a vertical list.
 *
 * Deliberately not the HTML5 drag-and-drop API: that fires no events on touch,
 * so the feature would simply not exist on a phone. Pointer events cover mouse,
 * trackpad, touch and pen with one code path.
 *
 * `onReorder` receives an index into the list *with the dragged row removed*,
 * which is the only indexing that stays correct whether a row moves up or down.
 */
export function useDragOrder(
  ids: string[],
  onReorder: (id: string, toIndex: number) => void,
) {
  const [state, setState] = useState<DragState>(IDLE)

  const rows = useRef(new Map<string, HTMLElement>())
  const origin = useRef({ y: 0, fromIndex: 0, moved: false })

  const register = useCallback((id: string, el: HTMLElement | null) => {
    if (el) rows.current.set(id, el)
    else rows.current.delete(id)
  }, [])

  /** Count the rows whose midpoint sits above the pointer. */
  const gapIndexFor = useCallback(
    (y: number) => {
      let index = 0
      for (const id of ids) {
        const el = rows.current.get(id)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (y > rect.top + rect.height / 2) index += 1
      }
      return index
    },
    [ids],
  )

  const onHandleDown = useCallback(
    (id: string, event: React.PointerEvent) => {
      // Left button or touch only, and never let the row's own click-to-expand
      // fire from the same gesture.
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()

      const fromIndex = ids.indexOf(id)
      origin.current = { y: event.clientY, fromIndex, moved: false }
      event.currentTarget.setPointerCapture(event.pointerId)
      setState({ draggingId: id, targetIndex: fromIndex, offsetY: 0 })
    },
    [ids],
  )

  const onHandleMove = useCallback(
    (event: React.PointerEvent) => {
      setState((current) => {
        if (!current.draggingId) return current
        const offsetY = event.clientY - origin.current.y
        if (!origin.current.moved && Math.abs(offsetY) < THRESHOLD_PX) {
          return current
        }
        origin.current.moved = true
        return {
          ...current,
          offsetY,
          targetIndex: gapIndexFor(event.clientY),
        }
      })
    },
    [gapIndexFor],
  )

  const finish = useCallback(
    (event: React.PointerEvent) => {
      event.currentTarget.releasePointerCapture?.(event.pointerId)

      const { draggingId, targetIndex } = state
      setState(IDLE)
      if (!draggingId || targetIndex == null || !origin.current.moved) return

      // A gap index counts the dragged row itself while it is still in place,
      // so anything dropped below its origin is one slot too far.
      const from = origin.current.fromIndex
      const to = targetIndex > from ? targetIndex - 1 : targetIndex
      if (to === from) return

      onReorder(draggingId, to)
    },
    [state, onReorder],
  )

  return { state, register, onHandleDown, onHandleMove, finish }
}

'use client'

import { useEffect, useState } from 'react'

import { todayISO } from '@/lib/dates'

/**
 * Today, as the viewer's own calendar sees it.
 *
 * Seeded from the server so the first client render produces exactly the markup
 * the server sent — rot is rendered into the list, and computing the date
 * during the first render would mismatch for anyone whose timezone disagrees
 * with the server's about what day it is. The real local date lands one effect
 * later, which is a no-op for most of the day and a single re-render otherwise.
 *
 * The interval exists for the tab left open overnight. A minute's granularity
 * means rot can be up to a minute stale at midnight, which nobody will ever
 * notice, and it costs one string comparison a minute.
 */
export function useToday(initial: string): string {
  const [today, setToday] = useState(initial)

  useEffect(() => {
    const sync = () => setToday((current) => {
      const now = todayISO()
      return now === current ? current : now
    })

    sync()
    const id = setInterval(sync, 60_000)
    return () => clearInterval(id)
  }, [])

  return today
}

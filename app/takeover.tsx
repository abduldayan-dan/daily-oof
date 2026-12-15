'use client'

import { useEffect, useMemo } from 'react'

import { PROJECT_COLORS } from '@/lib/colors'
import { reactions } from '@/lib/copy'

export type TakeoverContent = {
  /** Small tracked line above the title — "easter egg", "milestone". */
  kicker?: string
  title: string
  subtitle?: string
  ms?: number
  /** `burst` throws confetti out from the centre. */
  tone?: 'sweep' | 'burst'
}

const BURST_PIECES = 18
const DEFAULT_MS = 2600

/**
 * Full-page moment, for anything rare or earned: finding an egg, hitting a
 * milestone, clearing the list, the first open of a day. A one-line nudge was
 * never going to carry "you found a secret" — interrupting is the point.
 *
 * Rebuilt for this brand. The previous version swept twelve pastel bars across
 * the screen, which belonged to the old look entirely. This one brings the
 * page's own background forward under glass, with the mark, the display face
 * and green as the only accent.
 *
 * Never used for functional feedback — a duplicate warning or an undo
 * confirmation must not take the screen away mid-capture.
 */
export function Takeover({
  content,
  onDone,
}: {
  content: TakeoverContent
  onDone: () => void
}) {
  const ms = content.ms ?? DEFAULT_MS

  useEffect(() => {
    const id = setTimeout(onDone, ms)
    return () => clearTimeout(id)
  }, [content, ms, onDone])

  // Split on spaces so each word arrives on its own beat.
  const words = useMemo(() => content.title.split(' '), [content.title])

  const burst = useMemo(() => {
    if (content.tone !== 'burst') return []
    return Array.from({ length: BURST_PIECES }, (_, i) => {
      const angle = (i / BURST_PIECES) * Math.PI * 2
      const distance = 160 + Math.random() * 220
      return {
        x: Math.round(Math.cos(angle) * distance),
        y: Math.round(Math.sin(angle) * distance),
        rotate: Math.round(Math.random() * 300 - 150),
        delay: Math.round(260 + Math.random() * 240),
        colour: PROJECT_COLORS[i % PROJECT_COLORS.length].key,
      }
    })
  }, [content.tone])

  return (
    <div
      className="takeover"
      role="status"
      aria-live="polite"
      onClick={onDone}
      style={{ '--dur': `${ms}ms` } as React.CSSProperties}
    >
      {burst.length > 0 ? (
        <div className="takeover-burst" aria-hidden="true">
          {burst.map((p, i) => (
            <span
              key={i}
              style={
                {
                  background: `var(--project-${p.colour})`,
                  '--bx': `${p.x}px`,
                  '--by': `${p.y}px`,
                  '--br': `${p.rotate}deg`,
                  '--bd': `${p.delay}ms`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      ) : null}

      <div className="takeover-copy">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="takeover-mark"
          src="/brand/mark-on-light.svg"
          alt=""
          width={44}
          height={29}
          data-variant="light"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="takeover-mark"
          src="/brand/mark-on-dark.svg"
          alt=""
          width={44}
          height={29}
          data-variant="dark"
        />

        {content.kicker ? <p className="takeover-kicker">{content.kicker}</p> : null}

        <p className="takeover-title">
          {words.map((word, i) => (
            <span key={i} style={{ '--w': i } as React.CSSProperties}>
              {word}
              {i < words.length - 1 ? ' ' : ''}
            </span>
          ))}
        </p>

        {content.subtitle ? (
          <p className="takeover-subtitle">{content.subtitle}</p>
        ) : null}

        <p className="takeover-dismiss" aria-hidden="true">
          {reactions.takeoverDismiss}
        </p>
      </div>
    </div>
  )
}

'use client'

import { useCallback, useEffect, useRef } from 'react'

import { shared as copy } from '@/lib/copy'

/**
 * The formal invitation, shown once per shared list per member.
 *
 * This is the only modal in Daily Oof. Everything else in the app is inline on
 * purpose — the capture bar is never in a dialog, a nudge never blocks typing —
 * so putting one here is a deliberate exception, and the brief asks for it: the
 * point is that being added to somebody's list should feel like being handed a
 * printed card rather than seeing a toast go by.
 *
 * Both buttons do the same thing to the data. Accepting opens the list,
 * declining does not, but either way the invitation is marked seen and never
 * returns. It controls nothing: the membership is already active, the list is
 * already in the sidebar. Declining is declining the ceremony, not the work.
 */
export function Invitation({
  listName,
  ownerName,
  onAccept,
  onDismiss,
}: {
  listName: string
  ownerName: string
  onAccept: () => void
  onDismiss: () => void
}) {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const acceptRef = useRef<HTMLButtonElement | null>(null)
  /** Whatever had focus before this opened, so it can be given back. */
  const returnTo = useRef<HTMLElement | null>(null)

  const dismiss = useCallback(() => onDismiss(), [onDismiss])

  useEffect(() => {
    returnTo.current = document.activeElement as HTMLElement | null
    acceptRef.current?.focus()

    const node = cardRef.current

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        dismiss()
        return
      }
      if (event.key !== 'Tab' || !node) return

      // Keep Tab inside the card. Without this the invitation is a picture of
      // a modal: focus walks straight out into an app the reader cannot see.
      const focusable = node.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      // Only take focus back if it is still somewhere in here; accepting moves
      // it into the list on purpose, and dragging it back would undo that.
      if (node?.contains(document.activeElement)) returnTo.current?.focus()
    }
  }, [dismiss])

  return (
    <div
      className="invite-scrim"
      // Clicking the app behind the card counts as declining, which is the
      // same as the text button. The check keeps a drag that started inside
      // the card and ended outside it from dismissing.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <div
        ref={cardRef}
        className="invite-card"
        role="dialog"
        aria-modal="true"
        aria-label={copy.inviteDialogLabel(listName)}
      >
        {/* The thin inner rule is what makes it read as printed rather than as
            a dialog box. It is a second element, not a second border on the
            same one, because the two have different radii. */}
        <div className="invite-plate">
          <span className="invite-kicker">{copy.inviteKicker}</span>
          <h2 className="invite-title">{listName}</h2>

          {/* Both variants ship and CSS picks one, so the right artwork is
              there on first paint. Same reasoning as app/brand.tsx. */}
          <span className="invite-mark" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mark-on-light.svg" alt="" data-variant="light" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mark-on-dark.svg" alt="" data-variant="dark" />
          </span>

          <p className="invite-body">
            {copy.inviteBody(ownerName)}
            <br />
            <span className="invite-muted">{copy.inviteMuted}</span>
          </p>

          <div className="invite-actions">
            <button ref={acceptRef} className="invite-accept" onClick={onAccept}>
              {copy.inviteAccept}
            </button>
            <button className="invite-decline" onClick={dismiss}>
              {copy.inviteDismiss}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

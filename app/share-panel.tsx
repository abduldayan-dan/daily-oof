'use client'

import { useEffect, useRef, useState } from 'react'

import { shared as copy } from '@/lib/copy'
import type { ProjectMember } from '@/lib/types'

export type Person = { handle: string; label: string; initials: string }

/** Two figures, one behind the other. The mark for a shared oof throughout. */
export function PeopleIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="5" cy="4.6" r="2.1" />
      <path d="M1.4 12c0-2.1 1.6-3.6 3.6-3.6s3.6 1.5 3.6 3.6" />
      <circle cx="10" cy="5.2" r="1.7" />
      <path d="M9.4 8.5c1.9 0 3.2 1.3 3.2 3.2" />
    </svg>
  )
}

/** The same figure with a plus: one more person, not one more list. */
export function InviteIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="5.5" cy="4.6" r="2.3" />
      <path d="M1.4 12.4c0-2.3 1.8-4 4.1-4 1.3 0 2.4.5 3.1 1.4" />
      <path d="M11 7.5v4M9 9.5h4" />
    </svg>
  )
}

/**
 * Who is on a list, and the one control that changes it.
 *
 * Owner only, now that it opens from an owner-only button: a member who wants
 * to know who else is here reads the faces in the header, which is the part
 * that was never a privilege.
 */
export function SharePanel({
  projectName,
  members,
  people,
  isOwner,
  onInvite,
  onRemove,
  onClose,
}: {
  projectName: string
  /** Every membership on this list, pending ones included. */
  members: ProjectMember[]
  people: Map<string, Person>
  isOwner: boolean
  onInvite: (email: string) => Promise<boolean>
  onRemove: (memberId: string) => void
  onClose: () => void
}) {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const panel = useRef<HTMLDivElement>(null)

  // Escape closes, and a click anywhere outside closes. A popover that can
  // only be dismissed by finding its own button again is a trap.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onDown = (e: MouseEvent) => {
      const node = panel.current
      if (!node || node.contains(e.target as Node)) return
      // The button that opened it toggles on its own click; closing here too
      // would reopen it on the same press.
      if ((e.target as HTMLElement).closest('.cockpit-share')) return
      onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [onClose])

  async function submit() {
    if (sending) return
    const value = email.trim()
    if (!value) return
    setSending(true)
    const ok = await onInvite(value)
    setSending(false)
    if (ok) setEmail('')
  }

  const nameOf = (member: ProjectMember) =>
    (member.user_id ? people.get(member.user_id)?.label : null) ??
    member.invited_email

  return (
    <div
      className="share-panel"
      ref={panel}
      role="dialog"
      aria-label={copy.shareLabel(projectName)}
    >
      <div className="share-head">
        <h2 className="share-heading">{copy.shareHeading}</h2>
        <p className="share-sub">{copy.shareSub}</p>
      </div>

      {isOwner ? (
        <div className="share-invite">
          <input
            className="share-email"
            type="email"
            maxLength={320}
            placeholder={copy.invitePlaceholder}
            aria-label="Email address to invite"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
            }}
          />
          <button className="share-send" disabled={sending} onClick={() => void submit()}>
            {sending ? copy.inviteSending : copy.inviteSend}
          </button>
        </div>
      ) : null}

      <ul className="share-list">
        {members.map((member) => {
          const pending = member.status === 'pending'
          const isYou = member.role === 'owner'
          return (
            <li className="share-row" key={member.id}>
              <span
                className="share-avatar"
                data-pending={pending ? 'true' : undefined}
                aria-hidden="true"
              >
                {member.user_id
                  ? (people.get(member.user_id)?.initials ?? '?')
                  : member.invited_email.slice(0, 2).toUpperCase()}
              </span>

              <span className="share-who">
                <span className="share-name">
                  {isYou ? copy.notesYou : nameOf(member)}
                </span>
                {pending ? (
                  <span className="share-state">{copy.invitePending}</span>
                ) : null}
              </span>

              {isYou ? <span className="share-tag">{copy.inviteOwner}</span> : null}

              {/* Nobody removes an owner, including the owner: a list with no
                  owner could never be administered again.

                  The artboard draws one × here. It still is one — the confirm
                  only appears once it has been pressed, because removing
                  somebody takes their access away immediately and a single
                  stray click on a 44px target is too cheap a way to do that. */}
              {isOwner && !isYou ? (
                confirming === member.id ? (
                  <span className="share-confirm">
                    <button
                      className="share-remove"
                      data-confirm="true"
                      onClick={() => {
                        onRemove(member.id)
                        setConfirming(null)
                      }}
                    >
                      {copy.inviteRemoveConfirm}
                    </button>
                    <button className="share-keep" onClick={() => setConfirming(null)}>
                      {copy.inviteRemoveCancel}
                    </button>
                  </span>
                ) : (
                  <button
                    className="share-remove"
                    aria-label={copy.inviteRemoveLabel(nameOf(member))}
                    onClick={() => setConfirming(member.id)}
                  >
                    <svg
                      aria-hidden="true"
                      width="12"
                      height="12"
                      viewBox="0 0 14 14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    >
                      <path d="M3 3l8 8M11 3l-8 8" />
                    </svg>
                  </button>
                )
              ) : null}
            </li>
          )
        })}
      </ul>

      {confirming ? (
        <p className="share-warning">
          {copy.inviteRemoveWarning(
            nameOf(members.find((m) => m.id === confirming) as ProjectMember),
          )}
        </p>
      ) : null}

      {/* Said plainly, because it is the part people get wrong: nothing is
          sent. The invite sits here until they next open Oof. */}
      <p className="share-hint">{copy.shareHint}</p>
    </div>
  )
}

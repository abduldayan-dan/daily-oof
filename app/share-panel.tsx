'use client'

import { useState } from 'react'

import { shared as copy } from '@/lib/copy'
import type { ProjectMember } from '@/lib/types'

export type Person = { handle: string; label: string; initials: string }

/**
 * Who is on a list, and the one control that changes it.
 *
 * Only the owner sees the form. A member sees the same faces and nothing to
 * press, which is deliberate: knowing who else can read your list is not an
 * administrative privilege, but changing it is.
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
    <div className="share-panel" role="group" aria-label={copy.shareLabel(projectName)}>
      <div className="share-head">
        <p className="share-heading">{copy.shareHeading}</p>
        <button className="nav-edit" aria-label="Close" onClick={onClose}>
          <svg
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
      </div>

      <ul className="share-list">
        {members.map((member) => (
          <li className="share-row" key={member.id}>
            <span className="share-avatar" aria-hidden="true">
              {member.user_id
                ? (people.get(member.user_id)?.initials ?? '?')
                : member.invited_email.slice(0, 2).toUpperCase()}
            </span>
            <span className="share-name">{nameOf(member)}</span>

            {member.role === 'owner' ? (
              <span className="share-tag">{copy.inviteOwner}</span>
            ) : member.status === 'pending' ? (
              <span className="share-tag" data-pending="true">
                {copy.invitePending}
              </span>
            ) : null}

            {/* Nobody removes an owner, including the owner: a list with no
                owner could never be administered again. */}
            {isOwner && member.role !== 'owner' ? (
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
                  {copy.inviteRemove}
                </button>
              )
            ) : null}
          </li>
        ))}
      </ul>

      {confirming ? (
        <p className="share-warning">
          {copy.inviteRemoveWarning(
            nameOf(members.find((m) => m.id === confirming) as ProjectMember),
          )}
        </p>
      ) : null}

      {isOwner ? (
        <div className="share-invite">
          <input
            className="attr-control"
            type="email"
            maxLength={320}
            placeholder={copy.invitePlaceholder}
            aria-label="Email address to invite"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
              if (e.key === 'Escape') onClose()
            }}
          />
          <button className="share-send" disabled={sending} onClick={() => void submit()}>
            {sending ? copy.inviteSending : copy.inviteSend}
          </button>
        </div>
      ) : null}

      {/* Said plainly, because it is the part people get wrong: nothing is
          sent. The invite sits here until they next open Oof. */}
      {isOwner ? <p className="share-hint">{copy.shareHint}</p> : null}
    </div>
  )
}

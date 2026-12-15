import Link from 'next/link'

import { allowedDomains } from '@/lib/auth/allowed-domains'
import { auth } from '@/lib/copy'

import { Brand } from '../../brand'

export default function NotAllowedPage() {
  const domains = allowedDomains()

  const requirement =
    domains.length > 0
      ? auth.notAllowedDomains(domains)
      : auth.notAllowedNoDomains

  return (
    <main className="centred">
      <div className="card">
        <Brand width={140} />

        <div>
          <h1 className="card-title">{auth.notAllowedTitle}</h1>
          <p className="card-text">
            {requirement} {auth.notAllowedTail}
          </p>
        </div>

        <Link className="button" href="/login">
          {auth.notAllowedAction}
        </Link>
      </div>
    </main>
  )
}

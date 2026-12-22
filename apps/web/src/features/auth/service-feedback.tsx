import { useContext, useState, useEffect } from 'react'
import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { PublicServiceNotice } from '@/components/workspace/public-service-notice'
import { AuthContext } from './auth-context'
import { registrationOpen } from './api'

export function ServiceFeedback({
  issue,
  onReturn,
  onRetryOffline,
}: {
  issue: PublicServiceIssue
  onReturn?: () => void
  onRetryOffline?: () => void
}) {
  const auth = useContext(AuthContext)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void registrationOpen(controller.signal)
      .then(setOpen)
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return (
    <PublicServiceNotice
      issue={issue}
      registrationOpen={open}
      onLogin={() => {
        onReturn?.()
        auth?.openAuth('login')
      }}
      onReturn={onReturn}
      onRetryOffline={onRetryOffline}
    />
  )
}

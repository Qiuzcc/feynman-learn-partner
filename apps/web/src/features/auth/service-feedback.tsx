import { useContext, useState, useEffect } from 'react'
import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { PublicServiceNotice } from '@/components/workspace/public-service-notice'
import { AuthContext } from './auth-context'
import { registrationOpen } from './api'

function useRegistrationOpen(enabled = true) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void registrationOpen(controller.signal)
      .then(setOpen)
      .catch(() => {})
    return () => controller.abort()
  }, [enabled])
  return open
}

export function ServiceFeedback({
  issue,
  onRetryOffline,
}: {
  issue: PublicServiceIssue
  onRetryOffline?: () => void
}) {
  const auth = useContext(AuthContext)
  const open = useRegistrationOpen()
  return (
    <PublicServiceNotice
      issue={issue}
      registrationOpen={open}
      onLogin={() => auth?.openAuth()}
      onRetryOffline={onRetryOffline}
    />
  )
}

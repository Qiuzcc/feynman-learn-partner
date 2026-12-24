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
  onBeforeLogin,
  onRetryOffline,
}: {
  issue: PublicServiceIssue
  onBeforeLogin?: () => void
  onRetryOffline?: () => void
}) {
  const auth = useContext(AuthContext)
  const open = useRegistrationOpen()
  return (
    <PublicServiceNotice
      issue={issue}
      registrationOpen={open}
      onLogin={() => {
        // 登录弹窗记录当前焦点，取消后继续编辑原草稿。
        onBeforeLogin?.()
        auth?.openAuth()
      }}
      onRetryOffline={onRetryOffline}
    />
  )
}

import { useLayoutEffect } from 'react'
import { useAuth } from '@/features/auth/auth-context'
import {
  DRAFT_THREAD_ID,
  useConversations,
} from '@/features/chat/conversations/conversations-context'

export function DraftTransfer() {
  const { takeGuestDraft, autoSend } = useAuth()
  const { records, activeRuntimeKey } = useConversations()
  const runtime = records.find(
    r => r.runtimeKey === activeRuntimeKey && r.threadId === DRAFT_THREAD_ID,
  )?.runtime
  useLayoutEffect(() => {
    if (!runtime) return
    const text = takeGuestDraft()
    if (text) {
      runtime.thread.composer.setText(text)
      if (autoSend) runtime.thread.composer.send()
    }
  }, [runtime, takeGuestDraft, autoSend])
  return null
}

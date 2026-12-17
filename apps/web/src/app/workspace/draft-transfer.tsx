import { useLayoutEffect } from 'react'
import { useAuth } from '@/features/auth/auth-context'
import {
  DRAFT_THREAD_ID,
  useConversations,
} from '@/features/chat/conversations/conversations-provider'

export function DraftTransfer() {
  const { takeGuestDraft } = useAuth()
  const { records, activeRuntimeKey } = useConversations()
  const runtime = records.find(
    r => r.runtimeKey === activeRuntimeKey && r.threadId === DRAFT_THREAD_ID,
  )?.runtime
  useLayoutEffect(() => {
    if (!runtime) return
    const text = takeGuestDraft()
    if (text) runtime.thread.composer.setText(text)
  }, [runtime, takeGuestDraft])
  return null
}

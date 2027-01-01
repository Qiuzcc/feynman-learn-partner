import { memo } from 'react'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { useConversations } from '../conversations/conversations-context'
import { ConversationRuntimeSlot } from './conversation-runtime-slot'

const Slot = memo(ConversationRuntimeSlot)
export type ChatRuntimeHostProps = Record<string, never>

export function ChatRuntimeHost(_props: ChatRuntimeHostProps) {
  const scope = useWorkspaceScope()
  const records = useConversations(state =>
    state.records.filter(
      record =>
        record.runtimeKey === state.activeRuntimeKey ||
        state.runningRuntimeKeys.includes(record.runtimeKey),
    ),
  )
  if (scope.signal.aborted) return null

  return records.map(record => (
    <Slot
      key={record.runtimeKey}
      runtimeKey={record.runtimeKey}
      threadId={record.threadId}
      initialMessages={record.initialMessages}
      initialPage={record.initialPage}
    />
  ))
}

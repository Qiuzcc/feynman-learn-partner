import { useConversations } from './conversations-provider'
import { ConversationRuntimeSlot } from './conversation-runtime-slot'

export type ChatRuntimeHostProps = Record<string, never>

export function ChatRuntimeHost(_props: ChatRuntimeHostProps) {
  const { records, activeRuntimeKey, runningRuntimeKeys } = useConversations()

  return records
    .filter(
      record =>
        record.runtimeKey === activeRuntimeKey ||
        runningRuntimeKeys.includes(record.runtimeKey),
    )
    .map(record => (
      <ConversationRuntimeSlot
        key={record.runtimeKey}
        runtimeKey={record.runtimeKey}
        threadId={record.threadId}
        initialMessages={record.initialMessages}
        initialPage={record.initialPage}
      />
    ))
}

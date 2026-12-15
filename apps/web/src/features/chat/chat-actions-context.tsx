import { createContext, useContext, type ReactNode } from 'react'

export type ChatActionsContextValue = {
  setReplaceFromMessageId: (messageId: string) => void
  clearReplaceFromMessageId: () => void
  fork: (messageId: string) => Promise<boolean>
}

const ChatActionsContext = createContext<ChatActionsContextValue | null>(null)

export function ChatActionsProvider({
  value,
  children,
}: {
  value: ChatActionsContextValue
  children: ReactNode
}) {
  return (
    <ChatActionsContext.Provider value={value}>
      {children}
    </ChatActionsContext.Provider>
  )
}

export function useChatActions(): ChatActionsContextValue {
  const value = useContext(ChatActionsContext)
  if (!value) throw new Error('ChatActionsProvider is missing')
  return value
}

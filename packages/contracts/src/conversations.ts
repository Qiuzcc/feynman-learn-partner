import type { UIMessage } from 'ai'

export type ConversationDTO = {
  id: string
  resourceId: string
  title: string
  contextUsageLimit: number
  createdAt: string
  updatedAt: string
}

export type ConversationMessagesPage = {
  messages: UIMessage[]
  hasMore: boolean
  nextCursor: string | null
}

export type ConversationMessagesOptions = {
  limit?: number
  before?: string
}

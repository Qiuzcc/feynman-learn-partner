import type { UIMessage } from 'ai'

export const CONVERSATION_TITLE_PREVIEW_LENGTH = 30

export type ConversationTitleKind = 'manual' | 'generated' | 'preview' | 'none'

export function getConversationTitlePreview(text: string): string {
  const normalized = text.trim().replace(/\s+/g, ' ')
  return Array.from(normalized)
    .slice(0, CONVERSATION_TITLE_PREVIEW_LENGTH)
    .join('')
}

export type ConversationDTO = {
  id: string
  resourceId: string
  title: string
  titleKind: ConversationTitleKind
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

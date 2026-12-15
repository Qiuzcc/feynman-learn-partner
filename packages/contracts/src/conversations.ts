import type { UIMessage } from 'ai'
import type { ReasoningLevel } from './settings'

export const CONVERSATION_TITLE_PREVIEW_LENGTH = 30

export type ConversationTitleKind = 'manual' | 'generated' | 'preview' | 'none'

export function getConversationTitlePreview(text: string): string {
  const normalized = text.trim().replace(/\s+/g, ' ')
  return Array.from(normalized)
    .slice(0, CONVERSATION_TITLE_PREVIEW_LENGTH)
    .join('')
}

export type ConversationModelConfig = {
  modelEntryId: string
  reasoningLevel: ReasoningLevel | null
  contextUsageLimit: number | null
}

export type ConversationModelConfigInput = {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
  contextUsageLimit: number | null
}

export type ConversationDTO = {
  id: string
  resourceId: string
  title: string
  titleKind: ConversationTitleKind
  contextUsageLimit: number
  modelConfig: ConversationModelConfig | null
  createdAt: string
  updatedAt: string
}

export type ConversationMessagesPage = {
  messages: UIMessage[]
  hasMore: boolean
  nextCursor: string | null
}

export type ForkConversationRequest = {
  resourceId: string
  messageId: string
}

export type ForkConversationResponse = {
  conversation: ConversationDTO
  messages: UIMessage[]
}

export type ConversationMessagesOptions = {
  limit?: number
  before?: string
}

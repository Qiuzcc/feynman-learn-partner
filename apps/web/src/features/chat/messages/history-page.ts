import type { ConversationMessagesPage } from '@feynman-learn-partner/contracts'

export type HistoryPage = Pick<
  ConversationMessagesPage,
  'hasMore' | 'nextCursor'
>

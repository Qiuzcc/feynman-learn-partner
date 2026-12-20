import type { ConversationMessagesPage } from '@/lib/http/rpc-types'

export type HistoryPage = Pick<
  ConversationMessagesPage,
  'hasMore' | 'nextCursor'
>

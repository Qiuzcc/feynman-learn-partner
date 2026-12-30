import type { Scope } from '@/lib/workspace'
import { listConversations } from '@/features/chat/conversations/api'
export async function loadSidebar(scope: Scope) {
  const items = (await listConversations(scope)).map(conversation => ({
    conversation,
    folderId: null,
    pinnedAt: null,
  }))
  return {
    mode: 'paged',
    snapshot: {
      ungrouped: { items, nextCursor: null },
      latestThreadId: items[0]?.conversation.id ?? null,
      pinned: [],
      folders: [],
    },
  }
}
import { ConversationApiError } from '@/lib/http/request'
export async function getSidebarRow() {
  throw new ConversationApiError('Not found', 404)
}

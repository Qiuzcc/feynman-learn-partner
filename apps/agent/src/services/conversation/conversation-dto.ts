import type { StorageThreadType } from '@mastra/core/memory'
import type { ConversationDTO } from '../../schemas/conversations'
import type { Binding } from '../../runtime/runtime'
const DEFAULT_CONTEXT_USAGE_LIMIT = 200000
const NEW_CONVERSATION_TITLE = '新会话'
export function toDTO(thread: StorageThreadType): ConversationDTO {
  const fallbackTitle =
    typeof thread.metadata?.fallbackTitle === 'string'
      ? thread.metadata.fallbackTitle
      : ''
  const titleKind =
    thread.metadata?.titleSource === 'manual'
      ? 'manual'
      : thread.title
        ? 'generated'
        : fallbackTitle
          ? 'preview'
          : 'none'
  const title =
    titleKind === 'manual' || titleKind === 'generated'
      ? (thread.title ?? NEW_CONVERSATION_TITLE)
      : titleKind === 'preview'
        ? fallbackTitle
        : NEW_CONVERSATION_TITLE
  const runtimeConfig = thread.metadata?.runtimeConfig as Binding | undefined
  return {
    id: thread.id,
    resourceId: thread.resourceId,
    title,
    titleKind,
    contextUsageLimit:
      runtimeConfig?.contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT,
    modelConfig: runtimeConfig
      ? {
          modelEntryId: runtimeConfig.modelEntryId,
          reasoningLevel: runtimeConfig.reasoningLevel ?? null,
          contextUsageLimit: runtimeConfig.contextUsageLimit,
        }
      : null,
    createdAt: new Date(thread.createdAt).toISOString(),
    updatedAt: new Date(thread.updatedAt).toISOString(),
  }
}

import type { Memory } from '@mastra/memory'

const NEW_CONVERSATION_TITLE = '新会话'

export type ConversationTitleMigrationMemory = Pick<
  Memory,
  'listThreads' | 'saveThread'
>

export async function runConversationTitleMigration(
  memory: ConversationTitleMigrationMemory,
): Promise<void> {
  const { threads } = await memory.listThreads({ perPage: false })

  for (const thread of threads) {
    const titleSource = thread.metadata?.titleSource
    const isLegacyAuto = titleSource === 'auto'
    const isUnmarkedPlaceholder =
      titleSource === undefined && thread.title === NEW_CONVERSATION_TITLE

    if ((!isLegacyAuto && !isUnmarkedPlaceholder) || !thread.title) continue

    await memory.saveThread({
      thread: {
        ...thread,
        title: '',
        metadata: {
          ...thread.metadata,
          titleSource: 'auto',
          fallbackTitle:
            thread.title === NEW_CONVERSATION_TITLE ? undefined : thread.title,
        },
      },
    })
  }
}

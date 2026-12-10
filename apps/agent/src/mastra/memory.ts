import type { MastraModelConfig } from '@mastra/core/llm'
import type { LibSQLStore } from '@mastra/libsql'
import { Memory } from '@mastra/memory'

export const OBSERVATION_MESSAGE_TOKENS = 6000

export const USER_PROFILE_TEMPLATE = `# User Profile

- Name:
- Preferences:
- Goals:
`

export function createAgentMemory(
  storage: LibSQLStore,
  model: MastraModelConfig,
): Memory {
  return new Memory({
    storage,
    vector: false,
    options: {
      lastMessages: 20,
      semanticRecall: false,
      observationalMemory: {
        model,
        observation: {
          messageTokens: OBSERVATION_MESSAGE_TOKENS,
          bufferTokens: false,
          maxRetries: 2,
        },
      },
      workingMemory: {
        enabled: true,
        scope: 'resource',
        template: USER_PROFILE_TEMPLATE,
      },
    },
  })
}

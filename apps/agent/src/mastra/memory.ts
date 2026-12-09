import type { LibSQLStore } from '@mastra/libsql'
import { Memory } from '@mastra/memory'

export const USER_PROFILE_TEMPLATE = `# User Profile

- Name:
- Preferences:
- Goals:
`

export function createAgentMemory(storage: LibSQLStore): Memory {
  return new Memory({
    storage,
    vector: false,
    options: {
      lastMessages: 20,
      semanticRecall: false,
      observationalMemory: false,
      workingMemory: {
        enabled: true,
        scope: 'resource',
        template: USER_PROFILE_TEMPLATE,
      },
    },
  })
}

import type { MastraModelConfig } from '@mastra/core/llm'
import type { MemoryConfigInternal } from '@mastra/core/memory'
import type { MastraCompositeStore } from '@mastra/core/storage'
import type { DynamicArgument } from '@mastra/core/types'
import { Memory } from '@mastra/memory'

import { OBSERVATION_MESSAGE_TOKENS } from '../models/model-registry'

export { OBSERVATION_MESSAGE_TOKENS } from '../models/model-registry'

export const USER_PROFILE_TEMPLATE = `# User Profile

- Name:
- Preferences:
- Goals:
`

type ObservationalMemoryObject = Exclude<
  MemoryConfigInternal['observationalMemory'],
  boolean | undefined
>

type RuntimeMemoryConfig = Omit<MemoryConfigInternal, 'observationalMemory'> & {
  observationalMemory?:
    | boolean
    | (ObservationalMemoryObject & {
        messageTokens?: number
      })
}

class AgentMemory extends Memory {
  override async updateThread(
    args: Parameters<Memory['updateThread']>[0],
  ): ReturnType<Memory['updateThread']> {
    if (args.title === undefined || args.metadata !== undefined) {
      return super.updateThread(args)
    }

    const thread = await this.getThreadById({ threadId: args.id })
    const metadata = {
      ...thread?.metadata,
      titleSource: 'generated',
      titlePinned: false,
      fallbackTitle: undefined,
    }

    return super.updateThread({ ...args, metadata })
  }

  override getMergedThreadConfig(
    config?: RuntimeMemoryConfig,
  ): MemoryConfigInternal {
    const observationalMemory = config?.observationalMemory
    if (
      !observationalMemory ||
      typeof observationalMemory === 'boolean' ||
      observationalMemory.messageTokens === undefined
    ) {
      return super.getMergedThreadConfig(config)
    }

    const { messageTokens, ...rest } = observationalMemory
    return super.getMergedThreadConfig({
      ...config,
      observationalMemory: {
        ...rest,
        observation: {
          ...observationalMemory.observation,
          messageTokens,
        },
      },
    })
  }
}

export function createAgentMemory(
  storage: MastraCompositeStore,
  model: DynamicArgument<MastraModelConfig>,
  workingMemory?: MemoryConfigInternal['workingMemory'],
): Memory {
  return new AgentMemory({
    storage,
    vector: false,
    options: {
      lastMessages: 20,
      semanticRecall: false,
      generateTitle: {
        model,
        instructions:
          '根据首轮用户诉求生成一个简短、准确的中文标题，不加引号和句号。',
        minMessages: 2,
        emitEvent: true,
      },
      observationalMemory: {
        model,
        scope: 'thread',
        observation: {
          messageTokens: OBSERVATION_MESSAGE_TOKENS,
          bufferTokens: false,
          maxRetries: 2,
        },
      },
      workingMemory: workingMemory ?? {
        enabled: true,
        scope: 'resource',
        template: USER_PROFILE_TEMPLATE,
      },
    },
  })
}

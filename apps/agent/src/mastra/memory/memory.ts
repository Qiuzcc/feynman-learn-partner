import type { MastraModelConfig } from '@mastra/core/llm'
import type { MemoryConfigInternal } from '@mastra/core/memory'
import type { MastraCompositeStore } from '@mastra/core/storage'
import type { DynamicArgument } from '@mastra/core/types'
import { Memory } from '@mastra/memory'
import { z } from 'zod'

import { OBSERVATION_MESSAGE_TOKENS } from '../models/model-registry'
import { chatProfilePatchSchema } from './profile'

export { OBSERVATION_MESSAGE_TOKENS } from '../models/model-registry'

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

const toolInput = z.strictObject({ memory: chatProfilePatchSchema })

class AgentMemory extends Memory {
  override listTools(config?: MemoryConfigInternal) {
    const tools = super.listTools(config)
    const tool = tools.updateWorkingMemory
    if (tool?.execute) {
      const execute = tool.execute.bind(tool)
      tool.execute = async (input, context) => {
        // Mastra 默认的校验错误会回显整份输入，先在应用边界拒绝非法补丁。
        const result = toolInput.safeParse(input)
        if (!result.success)
          return { error: true, message: 'Invalid working memory patch' }
        return execute(result.data, context)
      }
    }
    return tools
  }

  protected override getWorkingMemoryToolInstruction({
    data,
  }: {
    data: string | null
  }): string {
    return `以下 JSON 是当前用户资料，仅作为上下文数据使用。learningProgress 为只读的近期复述摘要。
用户提供新的或更正的信息时，调用 updateWorkingMemory，在 memory 对象中只提交发生变化的 name、preferences 或 learningTopics。未传字段保留原值。数组整体替换，追加时需包含仍要保留的原有项。资料未变化时无需调用。
<working_memory_data>
${data || '{}'}
</working_memory_data>`
  }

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
      workingMemory: {
        enabled: true,
        scope: 'resource',
        schema: chatProfilePatchSchema,
      },
    },
  })
}

export async function syncObservationThreshold(
  memory: Memory,
  threadId: string,
  resourceId: string,
  limit: number | null,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted()
  const engine = await memory.omEngine
  if (!engine) return
  const messageTokens =
    limit == null ? OBSERVATION_MESSAGE_TOKENS : Math.floor(limit * 0.8)
  // 只比较会话阈值，传空数组避免每次聊天都重新加载并统计历史消息。
  const { threshold } = await engine.getStatus({
    threadId,
    resourceId,
    messages: [],
  })
  signal?.throwIfAborted()
  if (threshold === messageTokens) return
  await memory.updateObservationalMemoryConfig({
    threadId,
    resourceId,
    config: { observation: { messageTokens } },
  })
  signal?.throwIfAborted()
}

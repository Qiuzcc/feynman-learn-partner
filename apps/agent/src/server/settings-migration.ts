import type { Memory } from '@mastra/memory'

import type { SettingsRepository } from './settings-repository'

export type ConversationMemory = Pick<Memory, 'listThreads' | 'updateThread'>

type SettingsMigrationInput = {
  repository: SettingsRepository
  memory: ConversationMemory
  env: NodeJS.ProcessEnv
}

export async function runSettingsMigration({
  repository,
  memory,
  env,
}: SettingsMigrationInput): Promise<{
  imported: boolean
  backfilledThreads: number
}> {
  let imported = false

  if (await repository.isEmpty()) {
    const baseUrl = env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1'
    const apiKey = env.OPENAI_API_KEY?.trim()
    const modelId = env.MODEL_ID?.trim()
    if (!apiKey) throw new Error('OPENAI_API_KEY is required for migration')
    if (!modelId) throw new Error('MODEL_ID is required for migration')

    const snapshot = await repository.createModels({
      providerId: 'openai-compatible',
      providerName: env.OPENAI_PROVIDER_NAME?.trim() || 'OpenAI Compatible',
      baseUrl,
      apiKey,
      models: [{ modelId }],
    })
    const model = snapshot.models[0]!
    await repository.saveConversationDefaults({
      modelEntryId: model.id,
      reasoningLevel: 'standard',
      contextUsageLimit: 200_000,
    })
    const webSearchApiKey = env.DEEPSEEK_API_KEY?.trim()
    if (webSearchApiKey) {
      await repository.saveWebSearchKey(webSearchApiKey)
    }
    imported = true
  }

  const runtimeConfig = await repository.getConversationRuntimeConfig()
  const { threads } = await memory.listThreads({ perPage: false })
  let backfilledThreads = 0
  for (const thread of threads) {
    if (thread.metadata?.runtimeConfig != null) continue
    await memory.updateThread({
      id: thread.id,
      metadata: {
        ...thread.metadata,
        runtimeConfig,
      },
    })
    backfilledThreads += 1
  }

  return { imported, backfilledThreads }
}

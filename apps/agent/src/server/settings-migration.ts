import { randomUUID } from 'node:crypto'

import type { Memory } from '@mastra/memory'

import type { SettingsRepository } from './settings-repository'
import type { ConversationRuntimeConfig } from './settings-types'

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
  if (!(await repository.isEmpty())) {
    throw new Error('Settings are already configured')
  }

  const baseUrl = env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1'
  const apiKey = env.OPENAI_API_KEY?.trim()
  const modelId = env.MODEL_ID?.trim()
  if (!apiKey) throw new Error('OPENAI_API_KEY is required for migration')
  if (!modelId) throw new Error('MODEL_ID is required for migration')

  const connectionId = randomUUID()
  const modelEntryId = randomUUID()
  const providerId = 'openai-compatible'
  const providerName = env.OPENAI_PROVIDER_NAME?.trim() || 'OpenAI Compatible'
  const webSearchApiKey = env.DEEPSEEK_API_KEY?.trim()
  const runtimeConfig: ConversationRuntimeConfig = {
    modelEntryId,
    connectionId,
    providerId,
    providerName,
    baseUrl,
    modelId,
    contextUsageLimit: 200_000,
  }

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

  await repository.importInitialSettings({
    connectionId,
    modelEntryId,
    providerId,
    providerName,
    baseUrl,
    apiKey,
    modelId,
    conversationDefaults: {
      reasoningLevel: 'standard',
      contextUsageLimit: 200_000,
    },
    ...(webSearchApiKey ? { webSearchApiKey } : {}),
  })

  return { imported: true, backfilledThreads }
}

import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_MODEL_ID = 'gpt-4o-mini'
const DEFAULT_PROVIDER_NAME = 'openai-compatible'

type OpenAICompatibleModelOptions = {
  baseURL: string
  modelId: string
  providerName?: string
  apiKey?: string
  fetchImpl?: typeof fetch
}

export function createOpenAICompatibleModel({
  baseURL,
  modelId,
  providerName = DEFAULT_PROVIDER_NAME,
  apiKey,
  fetchImpl,
}: OpenAICompatibleModelOptions) {
  const provider = createOpenAICompatible({
    name: providerName,
    baseURL,
    ...(apiKey ? { apiKey } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  })

  return provider.chatModel(modelId)
}

export function createModelFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof fetch,
) {
  return createOpenAICompatibleModel({
    baseURL: env.OPENAI_BASE_URL ?? DEFAULT_BASE_URL,
    modelId: env.MODEL_ID ?? DEFAULT_MODEL_ID,
    providerName: env.OPENAI_PROVIDER_NAME ?? DEFAULT_PROVIDER_NAME,
    ...(env.OPENAI_API_KEY ? { apiKey: env.OPENAI_API_KEY } : {}),
    ...(fetchImpl ? { fetchImpl } : {}),
  })
}

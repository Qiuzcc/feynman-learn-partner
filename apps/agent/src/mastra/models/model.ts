import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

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
}: OpenAICompatibleModelOptions): ReturnType<
  ReturnType<typeof createOpenAICompatible>['chatModel']
> {
  const provider = createOpenAICompatible({
    name: providerName,
    baseURL,
    ...(apiKey ? { apiKey } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  })

  return provider.chatModel(modelId)
}

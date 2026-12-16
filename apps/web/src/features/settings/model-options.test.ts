import { describe, expect, it } from 'vitest'

import type { ModelEntry } from '@feynman-learn-partner/contracts'
import {
  defaultContextLimit,
  defaultReasoningLevel,
  normalizeModelConfig,
  supportsReasoning,
} from './model-options'

const model: ModelEntry = {
  id: 'a', connectionId: 'c', providerId: 'openai', providerName: 'OpenAI',
  baseUrl: 'https://example.com', modelId: 'a', contextWindow: 400_000,
  reasoningLevels: ['off', 'standard'], status: 'connected',
}

describe('model options', () => {
  it('derives supported defaults', () => {
    expect(supportsReasoning(model)).toBe(true)
    expect(defaultReasoningLevel(model)).toBe('standard')
    expect(defaultContextLimit(model)).toBe(200_000)
    expect(defaultContextLimit({ ...model, contextWindow: 128_000 })).toBeNull()
    expect(defaultReasoningLevel({ ...model, providerId: 'custom' })).toBeUndefined()
  })

  it('normalizes values that no longer belong to the model', () => {
    expect(normalizeModelConfig(model, { reasoningLevel: 'deep', contextUsageLimit: 1_024_000 }))
      .toEqual({ reasoningLevel: 'standard', contextUsageLimit: 200_000 })
    expect(normalizeModelConfig({ ...model, reasoningLevels: [] }, { reasoningLevel: 'deep', contextUsageLimit: 200_000 }))
      .toEqual({ reasoningLevel: null, contextUsageLimit: 200_000 })
  })
})

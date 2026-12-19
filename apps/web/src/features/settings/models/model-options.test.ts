import { describe, expect, it } from 'vitest'

import type { ModelEntry } from '@feynman-learn-partner/contracts'
import {
  defaultContextLimit,
  defaultReasoningLevel,
  normalizeModelConfig,
  supportsReasoning,
} from './model-options'

const model: ModelEntry = {
  id: 'a',
  connectionId: 'c',
  providerId: 'openai',
  providerName: 'OpenAI',
  baseUrl: 'https://example.com',
  modelId: 'a',
  contextWindow: 400_000,
  defaultReasoningLevel: 'high',
  reasoningLevels: ['none', 'high'],
  status: 'connected',
}

describe('model options', () => {
  it('derives supported defaults', () => {
    expect(supportsReasoning(model)).toBe(true)
    expect(defaultReasoningLevel(model)).toBe('high')
    expect(defaultContextLimit(model)).toBe(200_000)
    expect(defaultContextLimit({ ...model, contextWindow: 128_000 })).toBeNull()
    expect(
      defaultReasoningLevel({ ...model, providerId: 'custom' }),
    ).toBeUndefined()
  })

  it('normalizes values that no longer belong to the model', () => {
    expect(
      normalizeModelConfig(model, {
        reasoningLevel: 'max',
        contextUsageLimit: 1_000_000,
      }),
    ).toEqual({ reasoningLevel: 'high', contextUsageLimit: 200_000 })
    expect(
      normalizeModelConfig(
        { ...model, reasoningLevels: [] },
        { reasoningLevel: 'max', contextUsageLimit: 200_000 },
      ),
    ).toEqual({ reasoningLevel: null, contextUsageLimit: 200_000 })
  })
})

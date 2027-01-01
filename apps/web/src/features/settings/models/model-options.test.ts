import { describe, expect, it } from 'vitest'

import type { ModelEntry } from '@/lib/http/rpc-types'
import {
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
    expect(
      defaultReasoningLevel({ ...model, providerId: 'custom' }),
    ).toBeUndefined()
  })

  it('normalizes values that no longer belong to the model', () => {
    expect(
      normalizeModelConfig(model, {
        reasoningLevel: 'max',
      }),
    ).toEqual({ reasoningLevel: 'high' })
    expect(
      normalizeModelConfig(
        { ...model, reasoningLevels: [] },
        { reasoningLevel: 'max' },
      ),
    ).toEqual({ reasoningLevel: null })
  })
})

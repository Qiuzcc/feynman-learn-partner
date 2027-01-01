import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  CONTEXT_LIMIT_TIERS,
  type ReasoningLevel,
} from '@feynman-learn-partner/contracts'
import { PROVIDER_PRESETS } from './provider-presets'
import {
  chatContextLimit,
  DEFAULT_CONTEXT_LIMIT,
  type ConversationRuntimeConfig,
  getAvailableContextLimits,
} from './settings-types'

describe('ConversationRuntimeConfig', () => {
  it('allows custom models to omit reasoning strength', () => {
    const config: ConversationRuntimeConfig = {
      modelEntryId: 'custom-model-entry',
      connectionId: 'custom-connection',
      providerId: 'custom',
      providerName: 'Custom',
      baseUrl: 'https://example.com/v1',
      modelId: 'custom-model',
      contextUsageLimit: null,
    }

    expect(config.reasoningLevel).toBeUndefined()
    expectTypeOf<
      NonNullable<ConversationRuntimeConfig['reasoningLevel']>
    >().toEqualTypeOf<ReasoningLevel>()
  })

  it('accepts a valid reasoning strength for provider models', () => {
    const config: ConversationRuntimeConfig = {
      modelEntryId: 'provider-model-entry',
      connectionId: 'provider-connection',
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      modelId: 'deepseek-chat',
      reasoningLevel: 'high',
      contextUsageLimit: 200_000,
    }

    expect(config.reasoningLevel).toBe('high')
    const invalidConfig: ConversationRuntimeConfig = {
      ...config,
      // @ts-expect-error Provider models must specify a valid reasoning level.
      reasoningLevel: 'invalid',
    }
    expect(invalidConfig).toBeDefined()
  })
})

describe('getAvailableContextLimits', () => {
  it('only offers tiers within the model context window', () => {
    expect(getAvailableContextLimits(500_000)).toEqual([200_000, 400_000])
    expect(getAvailableContextLimits(999_999)).toEqual([200_000, 400_000])
    expect(getAvailableContextLimits(1_000_000)).toEqual(CONTEXT_LIMIT_TIERS)
    expect(getAvailableContextLimits(1_048_576)).toContain(1_000_000)
  })

  it('offers no tiers for windows smaller than 200K', () => {
    expect(getAvailableContextLimits(128_000)).toEqual([])
  })

  it('offers no tiers when the context window is unknown', () => {
    expect(getAvailableContextLimits(null)).toEqual([])
  })

  it('includes a tier that exactly matches the context window', () => {
    expect(getAvailableContextLimits(400_000)).toEqual([200_000, 400_000])
  })

  it('defaults to 200K', () => {
    expect(DEFAULT_CONTEXT_LIMIT).toBe(200_000)
  })
})

describe('PROVIDER_PRESETS', () => {
  it('contains the supported providers in display order', () => {
    expect(PROVIDER_PRESETS.map(item => item.id)).toEqual([
      'bailian',
      'volcengine',
      'deepseek',
      'glm',
      'minimax',
      'moonshot',
      'step',
    ])
  })

  it('provides connection details and model capabilities', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(preset.baseUrl).toMatch(/^https:\/\//)
      expect(preset.apiKeyUrl).toMatch(/^https:\/\//)
      expect(preset.models.length).toBeGreaterThan(0)
      for (const model of preset.models) {
        if (['bailian', 'volcengine'].includes(preset.id)) {
          expect(model.id).toBeTruthy()
          continue
        }
        expect(model.contextWindow).toBeGreaterThan(0)
        expect(model.reasoningLevels).toContain(model.defaultReasoningLevel)
        expect(model.reasoningLevels).toEqual(
          expect.arrayContaining(['low', 'high', 'max']),
        )
      }
    }
  })
})

it.each([
  [32000, 32000],
  [128000, 128000],
  [200000, 200000],
  [400000, 200000],
  [1000000, 200000],
  [null, 200000],
] as const)('caps chat history for a %s window', (window, expected) => {
  expect(chatContextLimit(window)).toBe(expected)
})

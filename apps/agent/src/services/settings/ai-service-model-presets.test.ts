import { expect, it } from 'vitest'
import { getAiServicePresets, modelBaseUrl } from './ai-service-model-presets'
import { toReasoningProviderOptions } from '../../mastra/models/model-registry'
it('平台目录保持稳定顺序和独立调用 ID', () => {
  const all = getAiServicePresets(['bailian', 'volcengine'])
  expect(
    all.map(p => [
      p.models.filter(m => !m.family).length,
      p.models.filter(m => m.family).length,
    ]),
  ).toEqual([
    [2, 15],
    [3, 5],
  ])
  expect(all.map(p => p.models[0]?.id)).toEqual([
    'qwen3.8-flash',
    'doubao-seed-2-2-turbo-261215',
  ])
  expect(
    all.map(p => p.models.find(m => m.displayName === 'GLM-5.4')?.id),
  ).toEqual(['glm-5.4', 'glm-5-4-261123'])
  expect(() => modelBaseUrl('bailian', 'bad.example')).toThrow()
  expect(getAiServicePresets([])).toEqual([])
})
it('推理参数按平台原生 ID 和档位生成', () => {
  expect(
    toReasoningProviderOptions({
      providerId: 'volcengine',
      modelId: 'doubao-seed-2-2-turbo-261215',
      reasoningLevel: 'xhigh',
    }),
  ).toEqual({ openaiCompatible: { reasoningEffort: 'max' } })
  expect(
    toReasoningProviderOptions({
      providerId: 'bailian',
      modelId: 'glm-5.4',
      reasoningLevel: 'max',
    }),
  ).toBeUndefined()
})

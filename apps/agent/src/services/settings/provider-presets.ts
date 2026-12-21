import {
  getAiServicePresets,
  enabledPlatforms,
} from './ai-service-model-presets'
import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type { ProviderPreset } from '../../schemas/settings'

// Keep provider endpoints and capabilities here so the UI never duplicates them.
// Calibrated against the official API documentation on 2026-12-19.
export const PROVIDER_PRESETS: ProviderPreset[] = [
  ...getAiServicePresets(enabledPlatforms),
  {
    id: 'deepseek',
    displayName: 'DeepSeek',
    shortName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    apiKeyUrl: 'https://platform.deepseek.com/api_keys',
    enabled: true,
    models: [
      {
        id: 'deepseek-flash',
        displayName: 'DeepSeek Flash',
        contextWindow: 1_048_576,
        reasoningLevels: ['none', 'low', 'high', 'max'],
        defaultReasoningLevel: 'high',
      },
      {
        id: 'deepseek-v4-pro',
        displayName: 'DeepSeek V4 Pro',
        contextWindow: 1_048_576,
        reasoningLevels: ['none', 'low', 'high', 'max'],
        defaultReasoningLevel: 'high',
      },
    ],
  },
  {
    id: 'glm',
    displayName: '智谱 GLM',
    shortName: 'GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKeyUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    enabled: true,
    models: [
      {
        id: 'glm-5.4',
        displayName: 'GLM-5.4',
        contextWindow: 1_000_000,
        reasoningLevels: ['low', 'high', 'max'],
        defaultReasoningLevel: 'max',
      },
    ],
  },
  {
    id: 'minimax',
    displayName: 'MiniMax',
    shortName: 'MiniMax',
    baseUrl: 'https://api.minimax.cn/v1',
    apiKeyUrl: 'https://platform.minimax.cn/console/keys',
    enabled: true,
    models: [
      {
        id: 'MiniMax-M4',
        displayName: 'MiniMax M4',
        contextWindow: 1_000_000,
        reasoningLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
        defaultReasoningLevel: 'max',
      },
    ],
  },
  {
    id: 'moonshot',
    displayName: 'Moonshot Kimi',
    shortName: 'Moonshot',
    baseUrl: 'https://api.moonshot.cn/v1',
    apiKeyUrl: 'https://platform.kimi.com/console/api-keys',
    enabled: true,
    models: [
      {
        id: 'kimi-k3.1-pro',
        displayName: 'Kimi K3.1 Pro',
        contextWindow: 1_048_576,
        reasoningLevels: ['low', 'high', 'max'],
        defaultReasoningLevel: 'max',
      },
    ],
  },
  {
    id: 'step',
    displayName: '阶跃星辰 Step',
    shortName: 'Step',
    baseUrl: 'https://api.stepfun.com/v1',
    apiKeyUrl: 'https://platform.stepfun.com/interface-key',
    enabled: true,
    models: [
      {
        id: 'step-5',
        displayName: 'Step 5',
        contextWindow: 1_000_000,
        reasoningLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
        // Step documents high as its recommendation for everyday use.
        defaultReasoningLevel: 'high',
      },
    ],
  },
]

export function modelReasoning(
  providerId: string,
  modelId: string,
  stored: ReasoningLevel[],
) {
  if (providerId === 'custom') return { reasoningLevels: [] }
  const preset = PROVIDER_PRESETS.find(
    provider => provider.id === providerId,
  )?.models.find(model => model.id === modelId)
  // Models no longer in the catalog retain their saved capabilities.
  const reasoningLevels = preset?.reasoningLevels ?? stored
  const defaultReasoningLevel =
    preset?.defaultReasoningLevel ?? reasoningLevels[0]
  return {
    reasoningLevels,
    ...(defaultReasoningLevel && { defaultReasoningLevel }),
  }
}

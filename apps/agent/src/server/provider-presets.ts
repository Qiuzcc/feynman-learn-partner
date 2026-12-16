import type { ProviderPreset } from '@feynman-learn-partner/contracts'

// Keep provider endpoints and capabilities here so the UI never duplicates them.
// Calibrated against the official API documentation on 2026-12-11.
export const PROVIDER_PRESETS: ProviderPreset[] = [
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
        contextWindow: 1_024_000,
        reasoningLevels: ['off', 'standard', 'deep'],
        defaultReasoningLevel: 'standard',
      },
      {
        id: 'deepseek-v4-pro',
        displayName: 'DeepSeek V4 Pro',
        contextWindow: 1_024_000,
        reasoningLevels: ['off', 'standard', 'deep'],
        defaultReasoningLevel: 'standard',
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
        contextWindow: 200_000,
        reasoningLevels: ['standard', 'deep'],
        defaultReasoningLevel: 'standard',
      },
      {
        id: 'glm-5.1',
        displayName: 'GLM-5.1',
        contextWindow: 200_000,
        reasoningLevels: ['standard', 'deep'],
        defaultReasoningLevel: 'standard',
      },
    ],
  },
  {
    id: 'minimax',
    displayName: 'MiniMax',
    shortName: 'MiniMax',
    baseUrl: 'https://api.minimax.io/v1',
    apiKeyUrl:
      'https://platform.minimax.io/user-center/basic-information/api-key',
    enabled: true,
    models: [
      {
        id: 'MiniMax-M4',
        displayName: 'MiniMax M4',
        contextWindow: 1_000_000,
        reasoningLevels: ['standard', 'deep'],
        defaultReasoningLevel: 'standard',
      },
      {
        id: 'MiniMax-M3.1-Flash',
        displayName: 'MiniMax M3.1 Flash',
        contextWindow: 1_000_000,
        reasoningLevels: ['standard', 'deep'],
        defaultReasoningLevel: 'standard',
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
        contextWindow: 1_024_000,
        reasoningLevels: ['standard', 'deep'],
        defaultReasoningLevel: 'standard',
      },
    ],
  },
  {
    id: 'step',
    displayName: '阶跃星辰 Step',
    shortName: 'Step',
    baseUrl: 'https://api.stepfun.com/v1',
    apiKeyUrl: 'https://platform.stepfun.com/',
    enabled: true,
    models: [
      {
        id: 'step-3.5-flash',
        displayName: 'Step 3.5 Flash',
        contextWindow: 256_000,
        reasoningLevels: ['off', 'standard', 'deep'],
        defaultReasoningLevel: 'standard',
      },
    ],
  },
]

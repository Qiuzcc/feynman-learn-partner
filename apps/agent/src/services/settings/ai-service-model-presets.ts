// 北京地域的标准 API 模型。排在首位的自研模型用于首次预选。
// https://help.aliyun.com/zh/model-studio/model-pricing
// https://console.volcengine.com/ark/region%3Acn-beijing/docs/model-list
// 更新后运行 node docs/superpowers/prototypes/sync-ai-service-presets.mjs 同步离线原型。
type ModelPreset = {
  id: string
  displayName: string
  /** 第三方模型按系列分组，自研模型省略。 */
  family?: string
}

type ProviderPreset = {
  id: 'bailian' | 'volcengine'
  displayName: string
  models: ModelPreset[]
}

export const AI_SERVICE_MODEL_PRESETS: ProviderPreset[] = [
  {
    id: 'bailian',
    displayName: '阿里云百炼',
    models: [
      { id: 'qwen3.7-plus', displayName: 'Qwen3.7-Plus' },
      { id: 'qwen3.8-flash', displayName: 'Qwen3.8-Flash' },
      { id: 'qwen4-max', displayName: 'Qwen4-Max' },
      {
        id: 'deepseek-v4.1-flash-1214',
        displayName: 'DeepSeek V4.1 Flash',
        family: 'DeepSeek',
      },
      {
        id: 'deepseek-v4-pro-0813',
        displayName: 'DeepSeek V4 Pro',
        family: 'DeepSeek',
      },
      {
        id: 'deepseek-v4-flash-0731',
        displayName: 'DeepSeek V4 Flash',
        family: 'DeepSeek',
      },
      {
        id: 'vanchin/deepseek-v3.2-think',
        displayName: 'DeepSeek V3.2 Think',
        family: 'DeepSeek',
      },
      {
        id: 'vanchin/deepseek-v3.1-terminus',
        displayName: 'DeepSeek V3.1 Terminus',
        family: 'DeepSeek',
      },
      {
        id: 'vanchin/deepseek-r1',
        displayName: 'DeepSeek R1',
        family: 'DeepSeek',
      },
      {
        id: 'vanchin/deepseek-v3',
        displayName: 'DeepSeek V3',
        family: 'DeepSeek',
      },
      { id: 'glm-5.4', displayName: 'GLM-5.4', family: '智谱 GLM' },
      { id: 'glm-5.3', displayName: 'GLM-5.3', family: '智谱 GLM' },
      { id: 'glm-5.3-prime', displayName: 'GLM-5.3 Prime', family: '智谱 GLM' },
      {
        id: 'ZHIPU/GLM-5.3-Flash',
        displayName: 'GLM-5.3 Flash',
        family: '智谱 GLM',
      },
      {
        id: 'ZHIPU/GLM-5.3-FlashX',
        displayName: 'GLM-5.3 FlashX',
        family: '智谱 GLM',
      },
      { id: 'glm-5.2', displayName: 'GLM-5.2', family: '智谱 GLM' },
      {
        id: 'glm-5.2-fast-preview',
        displayName: 'GLM-5.2 Fast Preview',
        family: '智谱 GLM',
      },
      { id: 'glm-5.1', displayName: 'GLM-5.1', family: '智谱 GLM' },
      { id: 'ZHIPU/GLM-5', displayName: 'GLM-5', family: '智谱 GLM' },
      {
        id: 'kimi-k3.1-pro',
        displayName: 'Kimi K3.1 Pro',
        family: '月之暗面 Kimi',
      },
      {
        id: 'kimi-k3.1-pro-prime',
        displayName: 'Kimi K3.1 Pro Prime',
        family: '月之暗面 Kimi',
      },
      {
        id: 'kimi/kimi-k3.1-pro-highspeed',
        displayName: 'Kimi K3.1 Pro 高速版',
        family: '月之暗面 Kimi',
      },
      { id: 'kimi-k3', displayName: 'Kimi K3', family: '月之暗面 Kimi' },
      {
        id: 'kimi-k2.7-code',
        displayName: 'Kimi K2.7 Code',
        family: '月之暗面 Kimi',
      },
      {
        id: 'kimi/kimi-k2.7-code-highspeed',
        displayName: 'Kimi K2.7 Code 高速版',
        family: '月之暗面 Kimi',
      },
      { id: 'kimi-k2.6', displayName: 'Kimi K2.6', family: '月之暗面 Kimi' },
      {
        id: 'kimi/kimi-k2.5',
        displayName: 'Kimi K2.5',
        family: '月之暗面 Kimi',
      },
      {
        id: 'MiniMax/MiniMax-M4',
        displayName: 'MiniMax M4',
        family: 'MiniMax',
      },
      {
        id: 'MiniMax/MiniMax-M3.1-Flash',
        displayName: 'MiniMax M3.1 Flash',
        family: 'MiniMax',
      },
      {
        id: 'MiniMax/MiniMax-M3',
        displayName: 'MiniMax M3',
        family: 'MiniMax',
      },
      {
        id: 'MiniMax/MiniMax-M2.7',
        displayName: 'MiniMax M2.7',
        family: 'MiniMax',
      },
      {
        id: 'MiniMax/MiniMax-M2.5',
        displayName: 'MiniMax M2.5',
        family: 'MiniMax',
      },
      {
        id: 'MiniMax/MiniMax-M2.1',
        displayName: 'MiniMax M2.1',
        family: 'MiniMax',
      },
      {
        id: 'xiaomi/mimo-v2.6-pro-ultraspeed',
        displayName: 'MiMo V2.6 Pro UltraSpeed',
        family: '小米 MiMo',
      },
      {
        id: 'xiaomi/mimo-v2.5-pro',
        displayName: 'MiMo V2.5 Pro',
        family: '小米 MiMo',
      },
      { id: 'stepfun/step-5', displayName: 'Step 5', family: '阶跃星辰 Step' },
      {
        id: 'stepfun/step-5-preview',
        displayName: 'Step 5 Preview',
        family: '阶跃星辰 Step',
      },
      {
        id: 'stepfun/step-3.7-flash',
        displayName: 'Step 3.7 Flash',
        family: '阶跃星辰 Step',
      },
      {
        id: 'unisound/unisound-u2',
        displayName: 'Unisound U2',
        family: '云知声 Unisound',
      },
      {
        id: 'antdigital/ling-3.2-air',
        displayName: 'Ling 3.2 Air',
        family: '蚂蚁数科 Ling',
      },
      {
        id: 'antdigital/Ling-3.1-flash',
        displayName: 'Ling 3.1 Flash',
        family: '蚂蚁数科 Ling',
      },
      {
        id: 'Xing/Xing4.1-Preview',
        displayName: 'Xing 4.1 Preview',
        family: 'Xing',
      },
    ],
  },
  {
    id: 'volcengine',
    displayName: '火山引擎',
    models: [
      {
        id: 'doubao-seed-2-2-turbo-261215',
        displayName: 'Doubao Seed 2.2 Turbo',
      },
      {
        id: 'doubao-seed-2-1-lite-260915',
        displayName: 'Doubao Seed 2.1 Lite',
      },
      { id: 'doubao-seed-2-1-pro-260915', displayName: 'Doubao Seed 2.1 Pro' },
      {
        id: 'deepseek-v4-1-flash-261214',
        displayName: 'DeepSeek V4.1 Flash',
        family: 'DeepSeek',
      },
      {
        id: 'deepseek-v4-1-flash-economy-261214',
        displayName: 'DeepSeek V4.1 Flash Economy',
        family: 'DeepSeek',
      },
      {
        id: 'deepseek-v4-pro-ga-260813',
        displayName: 'DeepSeek V4 Pro',
        family: 'DeepSeek',
      },
      {
        id: 'deepseek-v4-flash-ga-260731',
        displayName: 'DeepSeek V4 Flash',
        family: 'DeepSeek',
      },
      { id: 'glm-5-4-261123', displayName: 'GLM-5.4', family: '智谱 GLM' },
      {
        id: 'glm-5-3-flash-260828',
        displayName: 'GLM-5.3 Flash',
        family: '智谱 GLM',
      },
      { id: 'glm-5-2-260617', displayName: 'GLM-5.2', family: '智谱 GLM' },
      {
        id: 'kimi-k3-1-pro-261024',
        displayName: 'Kimi K3.1 Pro',
        family: '月之暗面 Kimi',
      },
    ],
  },
]

import { workspace } from '../../schemas/settings'
import type { ProviderPreset as Preset } from '../../schemas/settings'
export type Platform = ProviderPreset['id']
const ark = 'https://ark.cn-beijing.volces.com/api/v3'
export function modelBaseUrl(provider: Platform, workspaceId?: string) {
  if (provider === 'volcengine') return ark
  return (
    'https://' +
    workspace.parse(workspaceId) +
    '.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'
  )
}
export const enabledPlatforms: readonly Platform[] = ['bailian', 'volcengine']
export function getAiServicePresets(enabled: readonly Platform[]): Preset[] {
  return AI_SERVICE_MODEL_PRESETS.filter(p => enabled.includes(p.id)).map(
    p => ({
      ...p,
      enabled: true,
      shortName: p.id === 'bailian' ? '百炼' : '方舟',
      baseUrl:
        p.id === 'bailian'
          ? 'https://{workspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'
          : ark,
      apiKeyUrl:
        p.id === 'bailian'
          ? 'https://bailian.console.aliyun.com/?tab=model#/api-key'
          : 'https://console.volcengine.com/ark/region:cn-beijing/apiKey',
      requiresWorkspace: p.id === 'bailian',
      models: p.models.map((m): Preset['models'][number] => {
        if (m.family) return m
        const native = {
          ...m,
          contextWindow: p.id === 'bailian' ? 1000000 : 1048576,
          tools: true,
          structuredOutput: true,
        }
        if (m.id === 'qwen4-max')
          return {
            ...native,
            reasoningLevels: ['low', 'high', 'xhigh'],
            defaultReasoningLevel: 'high',
          }
        if (m.id === 'doubao-seed-2-2-turbo-261215')
          return {
            ...native,
            reasoningLevels: ['low', 'medium', 'high', 'xhigh'],
            defaultReasoningLevel: 'medium',
          }
        return native
      }),
    }),
  )
}

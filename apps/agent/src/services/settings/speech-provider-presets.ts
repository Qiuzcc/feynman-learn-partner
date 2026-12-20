import { z } from 'zod'

const webLink = z.url({ protocol: /^https$/ })
const common = z.object({
  displayName: z.string().min(1),
  modelLabel: z.string().min(1),
  apiKeyUrl: webLink,
  docsUrl: webLink,
  endpoint: z.string().startsWith('wss://'),
  model: z.string().min(1),
})

const resourceOptions = z
  .array(
    z
      .object({
        id: z.string().min(1),
        label: z.string().min(1),
      })
      .readonly(),
  )
  .nonempty()
  .readonly()
  .parse([
    { id: 'volc.seedasr.sauc.duration', label: '小时版' },
    { id: 'volc.seedasr.sauc.concurrent', label: '并发版' },
  ])

export const SPEECH_PROVIDER_PRESETS = Object.freeze({
  bailian: common
    .extend({
      provider: z.literal('bailian'),
      auth: z.literal('Bearer'),
    })
    .readonly()
    .parse({
      provider: 'bailian',
      displayName: '阿里云百炼',
      modelLabel: 'Fun-ASR-Realtime（北京）',
      apiKeyUrl:
        'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key',
      docsUrl:
        'https://help.aliyun.com/zh/model-studio/fun-asr-realtime-websocket-api',
      endpoint:
        'wss://{workspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference',
      model: 'fun-asr-realtime',
      auth: 'Bearer',
    }),
  volcengine: Object.freeze({
    resourceOptions,
    defaultResourceId: resourceOptions[0]!.id,
    ...common
      .extend({
        provider: z.literal('volcengine'),
        auth: z.literal('X-Api-Key'),
      })
      .readonly()
      .parse({
        provider: 'volcengine',
        displayName: '火山引擎',
        modelLabel: '豆包流式语音识别 2.0',
        apiKeyUrl:
          'https://console.volcengine.com/speech/new/setting/apikeys?projectName=default',
        docsUrl: 'https://www.volcengine.com/docs/6561/1354869',
        endpoint: 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async',
        model: 'bigmodel',
        auth: 'X-Api-Key',
      }),
  }),
})

import type { publicClient } from './rpc'
declare const client: ReturnType<typeof publicClient>
const res = await client.identity.$get()
if (res.status === 200) {
  const body = await res.json()
  const id: string = body.userId
  const kind: 'anonymous' | 'member' = body.kind
  void kind
  void id
  // @ts-expect-error 身份响应不包含凭据
  void body.apiKey
}
// @ts-expect-error 身份查询没有写操作
void client.identity.$post
const settings = client.settings
// @ts-expect-error 模型 ID 必须是字符串
void settings.models.$post({ json: { models: [{ modelId: 1 }] } })
const docs = client['knowledge-docs']
void docs[':id'].favorite.$patch({
  param: { id: 'x' },
  // @ts-expect-error 收藏标记必须是布尔值
  json: { favorite: 'true' },
})
const retelling = client.retellings[':id']
// @ts-expect-error 修订号必须是数字
void retelling.$patch({ param: { id: 'x' }, json: { revision: '1' } })
const thread = client.conversations[':threadId']
const forkInput = { messageId: 'm' }
void thread.forks.$post({
  param: { threadId: 'x' },
  // @ts-expect-error 归属只能由服务端提供
  json: { ...forkInput, resourceId: 'forged' },
})
void client.context.usage.$get({ query: { threadId: 't' } })
void client.context.compact.$post({ json: { threadId: 't' } })
void client.suggestions.welcome.$post({ json: {} })
// @ts-expect-error 不能误把聊天流注册成 RPC
void client.chat
// @ts-expect-error 纯 HTTP 类型不得回流共享协议包
import type { ConversationDTO } from '@feynman-learn-partner/contracts'
export type RemovedContractProbe = ConversationDTO
// @ts-expect-error 不存在的路径不应通过类型检查
void client.missing
const detail = await thread.$get({ param: { threadId: 'test' } })
if (detail.status === 409) {
  const result = await detail.json()
  // @ts-expect-error 冲突响应不能按成功体消费
  void result.conversation
}

const ai = await settings['ai-services'].$post({
  json: {
    provider: 'bailian',
    modelIds: ['demo'],
    speech: true,
    webSearch: true,
    credentials: { shared: { connectionId: 'demo' } },
  },
})
if (ai.status === 200 || ai.status === 422) {
  const result = await ai.json()
  void result.settings.searchSettings.active
  // @ts-expect-error 服务摘要不包含密钥
  void result.settings.reusableConnections[0]?.apiKey
}
void client['guest-sessions'].$post({ json: {} })
// @ts-expect-error 旧版意图仍限定在既有枚举
void client['guest-sessions'].$post({ json: { intent: 'invalid' } })
void client['guest-sessions'].$post({ json: { intent: 'chat' } })
const publicStatus = await client['public-services'].status.$get({ query: {} })
if (publicStatus.status === 200) {
  // @ts-expect-error 不向浏览器提供公共密钥
  void (await publicStatus.json()).apiKey
}

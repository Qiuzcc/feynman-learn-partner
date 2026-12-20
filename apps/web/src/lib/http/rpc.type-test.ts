import type { publicClient } from './rpc'
declare const client: ReturnType<typeof publicClient>
const res = await client.identity.$get()
if (res.status === 200) {
  const body = await res.json()
  const id: string = body.userId
  void id
  // @ts-expect-error 身份响应不包含凭据
  void body.apiKey
}
// @ts-expect-error 身份查询没有写操作
void client.identity.$post
const settings = client.settings
// @ts-expect-error 模型 ID 必须是字符串
void settings.models.$post({ json: { models: [{ modelId: 1 }] } })

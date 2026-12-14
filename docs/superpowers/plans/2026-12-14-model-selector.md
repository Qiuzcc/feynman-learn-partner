# 输入框模型选择器（方案 A 单列浮层）实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 在输入框左下角加模型选择器，设置**当前会话**的模型、思考强度、上下文窗口，并让新会话的上下文用量面板显示真实阈值。

**架构：** 会话级配置写 `thread.metadata.runtimeConfig`：新增 `PUT /conversations/:threadId/model-config` 整体重写快照，`POST /conversations` 支持可选初始配置（草稿选择落盘）；`ConversationDTO` 增加 `modelConfig` 原始值供前端回显。前端用 `ComposerExtra` 插槽挂选择器（不改 `thread.aui.tsx`），浮层复用 `@base-ui/react/popover`；模型列表来自 `getSettings()` 的模块级缓存；选择器本地乐观更新，失败局部回滚。

**技术栈：** React 19 + assistant-ui + Tailwind v4（主题 token）+ `@base-ui/react/popover` + lucide-react；agent 侧 Mastra + Hono + zod；契约在 `@mastra-demo/contracts`；测试 vitest + @testing-library/react。

**规格：** `docs/superpowers/specs/2026-12-14-model-selector-design.md`（执行者需通读）

## 全局约束

- 档位与默认值：`CONTEXT_LIMIT_TIERS = [200_000, 400_000, 1_024_000]`、`DEFAULT_CONTEXT_LIMIT = 200_000`（设置侧）；`DEFAULT_CONTEXT_USAGE_LIMIT = 128_000`（用量与 chat-route 兜底）。
- `ReasoningLevel = 'off' | 'standard' | 'deep'`。
- 新接口：`POST /conversations`（body 可选 `modelConfig`）、`PUT /conversations/:threadId/model-config`（body `{ resourceId, modelEntryId, reasoningLevel?, contextUsageLimit }`）；错误消息 `Model not found` / `Invalid reasoning level` / `Unsupported context usage limit`；越权 404。
- 触发器文案：`未配置模型` / `选择模型` / `加载中…`；面板文案：`仅对当前会话生效`、`该模型不支持思考强度与上下文窗口设置`、`暂无已连接的模型`、`前往模型管理`、`未找到匹配的模型`、搜索框 `搜索模型`；发送禁用原因：`未配置模型，无法发送` / `请先选择模型`。
- 浮层：`side="top" align="start" sideOffset={8}`，宽 320px；搜索阈值 8 个模型、列表限高约 196px（可微调，不做像素断言）。
- 样式只用主题 token，禁止写死颜色；字号按语义层级（触发器与行 `text-meta`，说明与辅助 `text-caption`）。
- 不改 `thread.aui.tsx` 槽位机制、`ContextUsageIndicator` 的结构与压缩逻辑、`ConversationDTO.contextUsageLimit` 语义。
- 失败反馈是选择器局部的，**不写 provider 全局 `error`**。
- 测试断言行为与契约，不锁定文案、尺寸、颜色或 className。
- commit message 用 Conventional Commits，中文 subject；每个任务一次 commit。
- 本 plan 未经用户确认前不提交任何 commit。

## 审查重点

1. **草稿有已连接模型但没有全局默认**：发送应被禁用并提示「请先选择模型」，触发器显示「选择模型」；不能静默创建会话吃 409（Task 7 测试）。
2. **会话模型已不在已连接列表**（被删/未连接）：触发器显示「选择模型」，**不禁用发送**；只有 1 个模型时该行仍可选，而不是静态展示（Task 6、7 测试）。
3. **模型选项加载中**：不禁用发送；触发器显示「加载中…`；草稿阈值显示 128K 而不是 0（Task 6、7、8 测试）。
4. **连续快速切换 / 请求失败**：过期响应被丢弃，乐观值收敛到服务端结果；失败回滚并显示局部错误，不出现页面级错误横幅（Task 5、6 测试）。
5. **模型被编辑导致快照里的强度/档位失效**：面板按当前模型能力校正回显；点击任一项写完整三元组（Task 6 测试）。

---

### Task 1：契约扩展 + `buildRuntimeConfig`

**文件：**
- 修改：`packages/contracts/src/conversations.ts`
- 修改：`apps/agent/src/server/settings-repository.ts:362-391`（新增 `buildRuntimeConfig`）
- 修改：`apps/agent/src/server/settings-service.ts:282-287`（透传）
- 测试：`apps/agent/src/server/settings-repository.test.ts`
- 修改：因 `ConversationDTO.modelConfig` 必填而报错的测试夹具（typecheck 驱动，见步骤 5）

**接口：**
- 产出：

```ts
// packages/contracts/src/conversations.ts
export type ConversationModelConfig = {
  modelEntryId: string
  reasoningLevel: ReasoningLevel | null
  contextUsageLimit: number | null
}
export type ConversationModelConfigInput = {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
  contextUsageLimit: number | null
}
// ConversationDTO 增加：modelConfig: ConversationModelConfig | null
```

```ts
// settings-repository.ts 与 settings-service.ts
buildRuntimeConfig(input: ConversationModelConfigInput): Promise<ConversationRuntimeConfig>
```

- 规则：按 `modelEntryId` 查 `model_entries`，**不读 `app_settings`**；`reasoningLevels` 为空（custom）时省略 `reasoningLevel` 字段；校验失败抛 `Error`，消息为 `Model not found` / `Invalid reasoning level` / `Unsupported context usage limit`；`contextUsageLimit: null` 合法。

- [ ] **步骤 1：编写失败测试**（`settings-repository.test.ts`）

```ts
it('builds a runtime config for an arbitrary model entry', async () => {
  const runtime = await repository.buildRuntimeConfig({
    modelEntryId: 'model-b',
    reasoningLevel: 'deep',
    contextUsageLimit: 400_000,
  })
  expect(runtime).toMatchObject({ modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000 })
})

it('omits the reasoning level for models without reasoning levels', async () => {
  const runtime = await repository.buildRuntimeConfig({ modelEntryId: 'custom-model', contextUsageLimit: null })
  expect(runtime).not.toHaveProperty('reasoningLevel')
})

it.each([
  ['unknown model', { modelEntryId: 'missing', contextUsageLimit: null }, 'Model not found'],
  ['unsupported level', { modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: null }, 'Invalid reasoning level'],
  ['unsupported tier', { modelEntryId: 'model-b', contextUsageLimit: 1_024_000 }, 'Unsupported context usage limit'],
])('rejects %s', async (_name, input, message) => {
  await expect(repository.buildRuntimeConfig(input)).rejects.toThrow(message)
})
```

（`model-b` 用现有夹具里 `reasoningLevels` 不含 `deep`、`contextWindow` 为 400K 的模型；夹具不满足时先补一条。）

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter agent test src/server/settings-repository.test.ts`
预期：失败，`buildRuntimeConfig is not a function`。

- [ ] **步骤 3：实现**

`settings-repository.ts` 新增 `buildRuntimeConfig`（复用现有 `parseReasoningLevels` 与 `settings-types.ts` 的 `getAvailableContextLimits`）；`settings-service.ts` 加同名透传方法；`packages/contracts/src/conversations.ts` 加两个类型并给 `ConversationDTO` 加 `modelConfig`。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter agent test src/server/settings-repository.test.ts && pnpm --filter @mastra-demo/contracts typecheck && pnpm --filter agent typecheck`
预期：全部通过。

- [ ] **步骤 5：修复 `modelConfig` 必填带来的夹具报错**

运行：`pnpm --filter web typecheck`
预期：构造 `ConversationDTO` 的测试夹具报缺 `modelConfig`；逐个补上（`modelConfig: null` 或真实值）。预期涉及 `conversation-runtime-slot.test.tsx`、`conversations-provider.test.tsx`、`app-shell.test.tsx`、`chat-page.test.tsx`、`chat-runtime-integration.test.tsx`、`conversation-list.test.tsx`、`conversation-groups.test.ts`，以 typecheck 输出为准。再次运行至通过。

- [ ] **步骤 6：提交**

```bash
git add packages/contracts/src/conversations.ts apps/agent/src/server/settings-repository.ts \
  apps/agent/src/server/settings-service.ts apps/agent/src/server/settings-repository.test.ts \
  apps/web/src
git commit -m "feat(agent): 新增按模型条目构造会话运行配置的能力" \
  -m "- contracts 增加 ConversationModelConfig / ConversationModelConfigInput 与 DTO.modelConfig
- SettingsRepository/SettingsService 新增 buildRuntimeConfig（按 modelEntryId 查表，不读全局默认）
- 补齐受 DTO 必填字段影响的测试夹具"
```

### Task 2：会话服务层（创建带初始配置 + 更新配置）

**文件：**
- 修改：`apps/agent/src/server/conversation-service.ts:48-50`（provider 接口）、`:79-112`（`toDTO`）、`:137-145`（`create`）
- 测试：`apps/agent/src/server/conversation-service.test.ts`

**接口：**
- 使用：Task 1 的 `buildRuntimeConfig`、`ConversationModelConfigInput`、`ConversationModelConfig`
- 产出：

```ts
export type ConversationSettingsProvider = {
  getConversationRuntimeConfig(): Promise<ConversationRuntimeConfig>
  buildRuntimeConfig(input: ConversationModelConfigInput): Promise<ConversationRuntimeConfig>
}

class ConversationService {
  create(resourceId: string, modelConfig?: ConversationModelConfigInput): Promise<ConversationDTO>
  updateModelConfig(
    resourceId: string,
    threadId: string,
    input: ConversationModelConfigInput,
  ): Promise<ConversationDTO>
}
```

- `toDTO`：`runtimeConfig` 存在时输出 `modelConfig: { modelEntryId, reasoningLevel: runtimeConfig.reasoningLevel ?? null, contextUsageLimit: runtimeConfig.contextUsageLimit }`，否则 `null`。
- `buildRuntimeConfig` 抛出的错误统一转成 `ConversationValidationError`（保留原 message）；`updateModelConfig` 先 `ownedThread`（越权 404），再用 `updateThread({ id, metadata: { ...thread.metadata, runtimeConfig } })` 写回。

- [ ] **步骤 1：编写失败测试**（`conversation-service.test.ts`）

```ts
it('writes the model config and keeps the other thread metadata', async () => {
  const updated = await service.updateModelConfig('resource-a', thread.id, {
    modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000,
  })
  const metadata = memory.threads.get(thread.id)?.metadata
  expect(metadata?.titleSource).toBe('auto')
  expect(metadata?.runtimeConfig).toMatchObject({ modelEntryId: 'model-b' })
  expect(updated.modelConfig).toEqual({ modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000 })
})

it('rejects a model config for a thread owned by another resource', async () => {
  await expect(service.updateModelConfig('resource-b', thread.id, input)).rejects.toBeInstanceOf(ConversationNotFoundError)
})

it('surfaces build failures as validation errors', async () => {
  settings.buildRuntimeConfig.mockRejectedValue(new Error('Model not found'))
  await expect(service.updateModelConfig('resource-a', thread.id, input)).rejects.toThrow('Model not found')
})

it('creates with the provided model config and falls back to defaults without it', async () => {
  await service.create('resource-a', { modelEntryId: 'model-b', contextUsageLimit: null })
  expect(settings.buildRuntimeConfig).toHaveBeenCalledWith({ modelEntryId: 'model-b', contextUsageLimit: null })
  await service.create('resource-a')
  expect(settings.getConversationRuntimeConfig).toHaveBeenCalled()
})

it('exposes a null model config for threads without a runtime config', async () => {
  expect((await service.get('resource-a', legacyThreadId)).modelConfig).toBeNull()
})
```

同时把现有断言完整 DTO 的用例补上 `modelConfig` 期望值。

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter agent test src/server/conversation-service.test.ts`
预期：失败（`updateModelConfig is not a function` / `modelConfig` 缺失）。

- [ ] **步骤 3：实现**

按接口块实现；`create` 有 `modelConfig` 时走 `buildRuntimeConfig`，否则保持 `getConversationRuntimeConfig()`；新增私有方法把 `buildRuntimeConfig` 的错误转成 `ConversationValidationError`。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter agent test src/server/conversation-service.test.ts && pnpm --filter agent typecheck`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/server/conversation-service.ts apps/agent/src/server/conversation-service.test.ts
git commit -m "feat(agent): 会话服务支持创建初始配置与更新模型配置" \
  -m "- create 支持可选 modelConfig，updateModelConfig 整体重写 runtimeConfig 并保留其它 metadata
- toDTO 输出 modelConfig 原始值；构建失败转为 400 校验错误"
```

### Task 3：会话路由（POST 初始配置 + PUT 更新配置）

**文件：**
- 修改：`apps/agent/src/server/conversation-routes.ts:19`（`createBodySchema`）、`:92-158`（新增路由）
- 测试：`apps/agent/src/server/conversation-routes.test.ts`

**接口：**
- 使用：Task 2 的 `service.create(resourceId, modelConfig?)`、`service.updateModelConfig(resourceId, threadId, input)`
- 产出：`POST /conversations` 接受 `{ resourceId, modelConfig? }`；`PUT /conversations/:threadId/model-config` 接受 `{ resourceId, modelEntryId, reasoningLevel?, contextUsageLimit }`，返回 `{ conversation }`；现有 `PATCH /conversations/:threadId`（改标题）不动。

- [ ] **步骤 1：编写失败测试**（`conversation-routes.test.ts`）

```ts
it('updates the model config of a conversation', async () => {
  const response = await call('PUT', `/conversations/${THREAD_ID}/model-config`, {
    resourceId: RESOURCE_ID, modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000,
  })
  expect(response.status).toBe(200)
  expect((await response.json()).conversation.modelConfig.modelEntryId).toBe('model-b')
})

it('returns 400 for an invalid model config body', async () => {
  const response = await call('PUT', `/conversations/${THREAD_ID}/model-config`, { resourceId: RESOURCE_ID, modelEntryId: '' })
  expect(response.status).toBe(400)
})

it('returns 404 for a thread owned by another resource', async () => { /* PUT + 其它 resourceId → 404 */ })

it('creates a conversation with an initial model config', async () => {
  const response = await call('POST', '/conversations', { resourceId: RESOURCE_ID, modelConfig: { modelEntryId: 'model-b', contextUsageLimit: null } })
  expect(response.status).toBe(201)
})
```

（`call` 沿用该测试文件现有的路由调用辅助函数。）

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter agent test src/server/conversation-routes.test.ts`
预期：失败（404 路由不存在 / body 校验不通过）。

- [ ] **步骤 3：实现**

`createBodySchema` 加 `modelConfig: modelConfigSchema.optional()`；新增 `modelConfigSchema`（`modelEntryId: z.string().min(1)`、`reasoningLevel: z.enum(['off','standard','deep']).optional()`、`contextUsageLimit: z.number().nullable()`）与 `updateModelConfigBodySchema`（`resourceId` + 上述三项展平）；注册 `PUT /conversations/:threadId/model-config`，沿用 `handle()` 与 `errorResponse()`。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter agent test src/server/conversation-routes.test.ts && pnpm --filter agent test && pnpm --filter agent typecheck`
预期：全部通过（含 agent 全量回归）。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/server/conversation-routes.ts apps/agent/src/server/conversation-routes.test.ts
git commit -m "feat(agent): 新增会话模型配置写入接口" \
  -m "- POST /conversations 支持可选 modelConfig（草稿选择落盘）
- 新增 PUT /conversations/:threadId/model-config 整体更新会话运行配置"
```

### Task 4：前端共享联动规则 + 模型选项 hook

**文件：**
- 修改：`apps/web/src/features/settings/model-options.ts`
- 修改：`apps/web/src/features/settings/conversation-settings.tsx:76-105`（改为复用）
- 创建：`apps/web/src/features/settings/use-model-options.ts`
- 修改：`apps/web/src/features/settings/add-model-dialog.tsx:219`、`model-settings.tsx:90,135,159`、`conversation-settings.tsx:113`（写操作成功后调用 `invalidateModelOptions()`）
- 测试：创建 `apps/web/src/features/settings/use-model-options.test.tsx`；回归 `conversation-settings.test.tsx`

**接口：**
- 产出：

```ts
// model-options.ts
export function supportsReasoning(model: ModelEntry): boolean
export function defaultReasoningLevel(model: ModelEntry): ReasoningLevel | undefined
export function defaultContextLimit(model: ModelEntry): number | null
export function normalizeModelConfig(
  model: ModelEntry,
  config: { reasoningLevel: ReasoningLevel | null; contextUsageLimit: number | null },
): { reasoningLevel: ReasoningLevel | null; contextUsageLimit: number | null }
```

```ts
// use-model-options.ts
export type ModelOptions = {
  models: ModelEntry[] // status === 'connected'
  defaults: SettingsResponse['conversationDefaults'] | null
  status: 'loading' | 'ready' | 'error'
}
export function useModelOptions(): ModelOptions
export function invalidateModelOptions(): void
```

- 规则：`supportsReasoning` = `providerId !== 'custom' && reasoningLevels.length > 0`；`defaultReasoningLevel` = 支持时优先 `standard`，否则 `reasoningLevels[0]`；`defaultContextLimit` = 可用档位含 `DEFAULT_CONTEXT_LIMIT` 取之，否则 `null`；`normalizeModelConfig` 把不在支持列表的强度与不在可用档位的窗口回落到上述默认值（只用于显示）。`conversation-settings.tsx` 的现有行为与测试保持不变。

- [ ] **步骤 1：编写失败测试**（`use-model-options.test.tsx`）

```ts
it('loads connected models once for concurrent consumers', async () => {
  const first = renderHook(() => useModelOptions())
  const second = renderHook(() => useModelOptions())
  await waitFor(() => expect(first.result.current.status).toBe('ready'))
  expect(getSettings).toHaveBeenCalledTimes(1)
  expect(first.result.current.models.every(model => model.status === 'connected')).toBe(true)
})

it('refetches after invalidate', async () => {
  const view = renderHook(() => useModelOptions())
  await waitFor(() => expect(view.result.current.status).toBe('ready'))
  invalidateModelOptions()
  await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
})
```

（`model-options.ts` 的纯函数用现有设置测试同目录新增用例覆盖：`custom` 模型不返回强度、窗口不足 200K 返回 `null`、`normalizeModelConfig` 回落。）

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter web test src/features/settings/use-model-options.test.tsx`
预期：失败（模块不存在）。

- [ ] **步骤 3：实现**

`model-options.ts` 加四个纯函数；`conversation-settings.tsx` 改为调用它们；新建 `use-model-options.ts`（模块级缓存 + in-flight 去重，`status` 三态，`invalidateModelOptions()` 清缓存并让下一次读取重取）；在四个设置写操作成功分支调用 `invalidateModelOptions()`。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter web test src/features/settings && pnpm --filter web typecheck`
预期：全部通过（`conversation-settings.test.tsx` 无回归）。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/settings
git commit -m "feat(web): 抽出模型联动规则并新增模型选项缓存 hook" \
  -m "- model-options 提供 supportsReasoning / defaultReasoningLevel / defaultContextLimit / normalizeModelConfig，设置页复用
- use-model-options 模块级缓存 + invalidate，设置页写操作后失效"
```

### Task 5：会话 API 客户端 + provider 状态

**文件：**
- 修改：`apps/web/src/features/chat/api.ts:64-74`
- 修改：`apps/web/src/features/chat/conversations-provider.tsx:257-335`、`:639-678`
- 测试：`apps/web/src/features/chat/api.test.ts`、`apps/web/src/features/chat/conversations-provider.test.tsx`

**接口：**
- 使用：Task 1 的 `ConversationModelConfigInput`
- 产出：

```ts
// api.ts
export async function createConversation(
  resourceId: string,
  modelConfig?: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO>

export async function updateConversationModelConfig(
  resourceId: string,
  threadId: string,
  input: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO>
```

```ts
// conversations-provider.tsx（context value 新增）
draftModelConfig: ConversationModelConfigInput | null
setDraftModelConfig(input: ConversationModelConfigInput | null): void
updateModelConfig(
  threadId: string,
  input: ConversationModelConfigInput,
): Promise<{ ok: true } | { ok: false; message: string }>
```

- 规则：`draftModelConfig` 在 `openDraft` 新建草稿分支与 `ensureDraftThread` 成功后重置为 `null`；`ensureDraftThread` 把 `draftModelConfig ?? undefined` 传给 `createConversation`；`updateModelConfig` 成功时 `setConversations(map)` 替换该会话 DTO 并返回 `{ ok: true }`，失败返回 `{ ok: false; message }`，**不改状态、不调用 `setError`**。

- [ ] **步骤 1：编写失败测试**

`api.test.ts`：更新现有 `createConversation(RESOURCE_ID, fetchImpl)` 调用为 `createConversation(RESOURCE_ID, undefined, fetchImpl)`（body 仍为 `{ resourceId }`）；新增：

```ts
it('creates a conversation with an initial model config', async () => {
  const fetchImpl = fetchReturning(jsonResponse({ conversation }, 201))
  await createConversation(RESOURCE_ID, { modelEntryId: 'model-b', contextUsageLimit: null }, fetchImpl)
  expect(requestBody(fetchImpl)).toEqual({ resourceId: RESOURCE_ID, modelConfig: { modelEntryId: 'model-b', contextUsageLimit: null } })
})

it('updates the model config of a conversation', async () => {
  const fetchImpl = fetchReturning(jsonResponse({ conversation }))
  await updateConversationModelConfig(RESOURCE_ID, THREAD_ID, { modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000 }, fetchImpl)
  expect(fetchImpl.mock.calls[0]?.[0]).toBe(`http://localhost:4111/conversations/${ENCODED_THREAD_ID}/model-config?resourceId=${ENCODED_RESOURCE_ID}`)
  expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
})
```

`conversations-provider.test.tsx`：

```ts
it('passes the draft model config when creating the draft thread', async () => { /* setDraftModelConfig 后触发 ensureDraftThread → createConversation 收到该 modelConfig */ })
it('replaces the conversation after a successful model config update', async () => { /* updateModelConfig 成功 → conversations 中该条 modelConfig 更新，返回 { ok: true } */ })
it('keeps state and the global error untouched when the update fails', async () => { /* 返回 { ok: false }，conversations 不变，error 为 null */ })
```

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter web test src/features/chat/api.test.ts src/features/chat/conversations-provider.test.tsx`
预期：失败（函数不存在 / 断言不满足）。

- [ ] **步骤 3：实现**

按接口块实现；`updateModelConfig` 复用 `errorMessage(cause)` 生成 message，不走 `runTransition`、不 `setError`。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter web test src/features/chat/api.test.ts src/features/chat/conversations-provider.test.tsx && pnpm --filter web typecheck`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/api.ts apps/web/src/features/chat/api.test.ts \
  apps/web/src/features/chat/conversations-provider.tsx apps/web/src/features/chat/conversations-provider.test.tsx
git commit -m "feat(chat): 会话 API 与 provider 支持当前会话的模型配置" \
  -m "- createConversation 支持初始 modelConfig，新增 updateConversationModelConfig
- provider 新增 draftModelConfig / setDraftModelConfig / updateModelConfig（失败不污染全局 error）"
```

### Task 6：模型选择器组件

**文件：**
- 创建：`apps/web/src/features/chat/assistant-ui/elements/model-selector.aui.tsx`
- 测试：创建 `apps/web/src/features/chat/assistant-ui/elements/model-selector.test.tsx`

**接口：**
- 使用：Task 4 的 `supportsReasoning` / `defaultReasoningLevel` / `defaultContextLimit` / `normalizeModelConfig` / `ModelOptions`；Task 1 的 `ConversationModelConfig`、`ConversationModelConfigInput`
- 产出：

```tsx
export type ModelSelectorProps = {
  modelConfig: ConversationModelConfig | null
  models: ModelEntry[]
  status: 'loading' | 'ready' | 'error'
  onChange: (input: ConversationModelConfigInput) => Promise<{ ok: true } | { ok: false; message: string }>
}
export function ModelSelector(props: ModelSelectorProps): JSX.Element
```

- 规则（实现者需知）：
  - 触发器：`@base-ui/react/popover` 的 `Popover.Trigger`，`aria-haspopup="dialog"` + `aria-expanded`；文案按状态：模型可解析 → `displayName ?? modelId`；`status === 'loading'` 且无法解析 → `加载中…`；无已连接模型 → `未配置模型`；否则 `选择模型`。
  - 浮层：`Popover.Portal` + `Popover.Positioner side="top" align="start" sideOffset={8}` + `Popover.Popup`（宽 320px，`role="dialog"`，`aria-label="会话模型设置"`）。
  - 三组单选用 `role="radiogroup"` / `role="radio"` + `aria-checked`；模型行右侧显示「供应商 · 窗口」，选中行加粗 + 勾选图标；不支持的整段不渲染；超出模型窗口的档位 `disabled`。
  - 切换模型时用 `defaultReasoningLevel` / `defaultContextLimit` 重算，并一次写完整三元组；渲染时用 `normalizeModelConfig` 校正显示值（不静默写服务端）。
  - 只有 1 个已连接模型且它就是当前会话模型时渲染静态一行（非按钮）；否则渲染为可选单行。
  - `models.length > 8` 时列表限高滚动并显示搜索框（按名称/供应商过滤，过滤只重渲染列表、保持输入焦点）；无匹配显示 `未找到匹配的模型`。
  - 无已连接模型：空状态（标题 + 说明 + `前往模型管理` 按钮，`onClick` 用路由跳 `/settings/models`）。
  - 乐观更新：点击后本地立即高亮 → `await onChange(input)` → 失败回滚到 props 值并显示 `role="alert"` 错误；用请求序号丢弃过期响应；props 变化时重置本地值（渲染期守卫，沿用 `context-usage.aui.tsx:52-57` 写法）。

- [ ] **步骤 1：编写失败测试**（`model-selector.test.tsx`）

```tsx
it('shows the current model and opens the panel', async () => { /* 触发器文本为模型名；点击后出现 dialog */ })
it('writes the full triple when the model changes', async () => {
  // 当前 gpt-5（400K，标准/200K），点击 claude（200K）→ onChange 收到 { modelEntryId: 'claude', reasoningLevel: 'standard', contextUsageLimit: 200_000 }
})
it('hides unsupported sections', async () => { /* custom 模型：面板内没有思考强度与上下文窗口 radiogroup，底部出现不支持提示 */ })
it('disables tiers above the model window', async () => { /* 400K 模型：1M 档位 disabled */ })
it('normalizes a stale snapshot for display', async () => { /* modelConfig.reasoningLevel='deep' 但模型只支持 off/standard → 面板高亮 standard，且未调用 onChange */ })
it('renders a static row only when the single model is the current one', async () => { /* 单模型且为当前模型 → 无 radio；单模型但非当前模型 → 有 radio */ })
it('filters models with the search box and keeps focus', async () => { /* 24 个模型 → 输入框出现；输入后列表过滤；document.activeElement 仍是输入框 */ })
it('shows the empty state without models', async () => { /* 触发器「未配置模型」；面板有「前往模型管理」 */ })
it('shows a loading trigger while the model list is unresolved', async () => { /* status='loading' 且 modelConfig 为 null → 触发器「加载中…」，面板不渲染列表 */ })
it('rolls back and shows a local error when the update fails', async () => { /* onChange 返回 { ok: false } → 选中项回到原值，出现 role="alert" */ })
it('ignores a stale response', async () => { /* 连续两次点击，先返回的响应不覆盖后一次的结果 */ })
```

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter web test src/features/chat/assistant-ui/elements/model-selector.test.tsx`
预期：失败（模块不存在）。

- [ ] **步骤 3：实现**

按接口与规则块实现；样式只用主题 token；图标 `aria-hidden`。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter web test src/features/chat/assistant-ui/elements/model-selector.test.tsx && pnpm --filter web typecheck && pnpm --filter web lint`
预期：全部通过，无新增告警。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/model-selector.aui.tsx \
  apps/web/src/features/chat/assistant-ui/elements/model-selector.test.tsx
git commit -m "feat(chat): 新增输入框模型选择器浮层" \
  -m "- 触发器显示当前会话模型，浮层设置模型 / 思考强度 / 上下文窗口，即选即生效
- 覆盖无模型、单模型、多模型搜索与失败回滚"
```

### Task 7：接线到输入框（`Assistant` + `ConversationRuntimeSlot`）

**文件：**
- 修改：`apps/web/src/features/chat/assistant.tsx:16-22`、`:57-69`、`:105-111`
- 修改：`apps/web/src/features/chat/conversation-runtime-slot.tsx:45-48`、`:143-156`
- 测试：`apps/web/src/features/chat/assistant.test.tsx`、`apps/web/src/features/chat/conversation-runtime-slot.test.tsx`

**接口：**
- 使用：Task 4 的 `useModelOptions`；Task 5 的 `draftModelConfig` / `setDraftModelConfig` / `updateModelConfig`；Task 6 的 `ModelSelector`
- 产出：

```ts
// assistant.tsx
export type AssistantProps = {
  // …现有
  modelConfig: ConversationModelConfig | null
  onModelConfigChange: (input: ConversationModelConfigInput) => Promise<{ ok: true } | { ok: false; message: string }>
  modelBlockReason?: string
}
// canSend = canStartRun && !modelBlockReason
// sendDisabledReason = modelBlockReason ?? (canStartRun ? undefined : RUN_LIMIT_MESSAGE)
// components memo 增加：ComposerExtra: () => <ModelSelector … />
```

- 规则：
  - `conversation-runtime-slot` 解析显示用 `modelConfig`：已有会话用 `conversation.modelConfig`；草稿用 `draftModelConfig`（`reasoningLevel` 缺省转 `null`）→ 无显式选择时用 `defaults`（`defaults.modelEntryId` 存在时）→ 否则 `null`。
  - `onModelConfigChange`：草稿（`threadId === DRAFT_THREAD_ID`）走 `setDraftModelConfig(input)` 并返回 `{ ok: true }`；已有会话走 `updateModelConfig(resolvedThreadId, input)`。
  - `modelBlockReason`（仅草稿）：`status === 'ready'` 且已连接模型数为 0 → `未配置模型，无法发送`；已连接模型 > 0 但无显式选择且 `defaults.modelEntryId` 为空 → `请先选择模型`；其余（含 `status !== 'ready'`、已有会话）为 `undefined`。
  - 草稿的 `contextUsageLimit`：`draftModelConfig?.contextUsageLimit ?? defaults?.contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT`；已有会话仍传 DTO 的 `contextUsageLimit`。
  - `ModelSelector` 的 `models` / `status` 来自 `useModelOptions()`（`defaults` 只用于本任务解析草稿显示值与阈值，不传给选择器）。

- [ ] **步骤 1：编写失败测试**

`assistant.test.tsx`：新增 `ComposerExtra` 注入与 `modelBlockReason` 组合的用例（`modelBlockReason` 存在时发送禁用且显示该原因；`canStartRun` 为假时仍显示 `RUN_LIMIT_MESSAGE`）。

`conversation-runtime-slot.test.tsx`：更新现有「草稿传 `undefined`」用例为断言解析后的阈值，并新增：

```ts
it('passes the draft threshold from the draft selection, then defaults', async () => { /* 草稿选择 400K → 400_000；无选择且默认 200K → 200_000；默认为 null → 128_000；模型选项加载中 → 128_000 */ })
it('blocks a draft send without connected models', async () => { /* modelBlockReason = '未配置模型，无法发送' */ })
it('blocks a draft send without a default model and without a selection', async () => { /* '请先选择模型' */ })
it('never blocks an existing conversation or a loading model list', async () => { /* modelBlockReason undefined */ })
it('shows 选择模型 when the conversation model is no longer connected', async () => { /* modelConfig 指向未连接模型 → 不禁用发送 */ })
```

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter web test src/features/chat/assistant.test.tsx src/features/chat/conversation-runtime-slot.test.tsx`
预期：失败（新 props 未传 / 阈值与禁用原因不符）。

- [ ] **步骤 3：实现**

按接口与规则块实现；`components` memo 的依赖数组补上 `modelConfig`、`onModelConfigChange`、`modelBlockReason` 与模型选项。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter web test src/features/chat && pnpm --filter web typecheck && pnpm --filter web lint`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/assistant.tsx apps/web/src/features/chat/assistant.test.tsx \
  apps/web/src/features/chat/conversation-runtime-slot.tsx apps/web/src/features/chat/conversation-runtime-slot.test.tsx
git commit -m "feat(chat): 输入框接入模型选择器与草稿阈值" \
  -m "- Assistant 通过 ComposerExtra 插槽挂载选择器，叠加模型相关的发送禁用原因
- runtime-slot 解析会话/草稿的模型配置与草稿上下文阈值"
```

### Task 8：用量面板阈值去门控

**文件：**
- 修改：`apps/web/src/features/chat/assistant-ui/elements/context-usage.aui.tsx:58-60`
- 测试：`apps/web/src/features/chat/assistant-ui/elements/context-usage.test.tsx`

**接口：**
- 使用：Task 7 传入的 `contextUsageLimit`（草稿已解析）
- 产出：`const limit = contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT`（去掉 `messageId` 门控）；`disabled` 条件保持不变（仍要求 `messageId` 且 `used > 0`）。

- [ ] **步骤 1：编写失败测试**（`context-usage.test.tsx`）

```ts
it('shows the real threshold before the first reply', async () => {
  mocks.useContextUsage.mockReturnValue({ used: 0, messageId: '' })
  renderIndicator(200_000)
  await openPanel()

  expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '0')
  expect(screen.getByRole('meter').getAttribute('aria-valuetext')).toContain('200K')
  expect(screen.getByRole('button', { name: '整理上下文' })).toBeDisabled()
})
```

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter web test src/features/chat/assistant-ui/elements/context-usage.test.tsx`
预期：失败（`aria-valuetext` 为 `0 / 0`）。

- [ ] **步骤 3：实现**

把 `const limit = messageId ? (contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT) : 0` 改为 `const limit = contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT`；其余不动。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter web test src/features/chat/assistant-ui/elements && pnpm --filter web typecheck`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/context-usage.aui.tsx \
  apps/web/src/features/chat/assistant-ui/elements/context-usage.test.tsx
git commit -m "fix(chat): 新会话上下文用量面板显示真实阈值" \
  -m "- 去掉 messageId 门控，阈值改用会话/草稿解析值，无 usage 时百分比与压缩按钮行为不变"
```

### Task 9：全量回归与手动验证

**文件：** 无新增（如验证发现问题，修复落在对应文件并单独提交）。

- [ ] **步骤 1：全量检查**

运行：`pnpm test && pnpm typecheck && pnpm --filter web lint`
预期：全部通过，无新增告警。

- [ ] **步骤 2：手动验证（`pnpm dev`）**

清单：

1. 已有会话：触发器显示当前模型；浮层切换模型 / 强度 / 窗口后，下一条消息按新配置生效；进行中的回复不受影响。
2. 草稿：先在浮层选模型与窗口，再发首条消息 → 生效；刷新页面后草稿选择回到全局默认。
3. 极端情况：无模型（空状态 + 发送禁用 + 原因）、1 个模型（静态行）、多模型（搜索 + 滚动）。
4. 无全局默认但有已连接模型：草稿发送禁用并提示「请先选择模型」。
5. 新会话用量面板显示真实阈值与「剩余」；在浮层改窗口档位后阈值同步；发首条消息后与 DTO 一致。
6. 设置页新增/连接模型后回到对话页，浮层能看到新模型。
7. 失败路径：断网或服务端 400 时浮层内报错并回滚，不出现页面级错误横幅。
8. 明暗主题；860 窄窗口下面板不越界；与 slash 命令弹层不互相遮挡。

- [ ] **步骤 3：收尾**

无代码改动则无提交；有修复则 `fix(chat): ...` / `fix(agent): ...` 单独提交。向用户汇报验证结果与证据。

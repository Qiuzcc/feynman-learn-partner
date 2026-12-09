# 上下文用量指示器与手动压缩 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在对话输入框右下角展示「当前上下文距离压缩还有多远」的环形用量指示器，点击可查看明细并手动触发一次 Observational Memory 压缩。

**Architecture:** 后端开启 Mastra Observational Memory（阈值 6000，关闭后台异步缓冲），新增 `ContextService` 封装 `om.getStatus` / `om.observe`，经两条自定义 API 路由 `/context/usage`、`/context/compact` 暴露。前端新增 `ContextUsageIndicator` 组件（SVG 环形 + base-ui Popover），通过 `thread.aui.tsx` 新增的 composer 右侧插槽挂载。

**Tech Stack:** TypeScript、Mastra 1.87（`@mastra/memory@1.42`）、Hono + `registerApiRoute`、zod、Next 16 + React 19、`@base-ui/react/popover`、lucide-react、Vitest + Testing Library。

**Spec:** `docs/superpowers/specs/2026-12-10-context-usage-indicator-design.md`

## Global Constraints

- 工作目录：worktree `/Users/timegogo/projects/demo/mastra-demo/.worktrees/feat-context-usage`，分支 `feat/context-usage-indicator`。所有命令以此目录为根。
- OM 配置固定值：`observation.messageTokens: 6000`、`observation.bufferTokens: false`、`observation.maxRetries: 2`，`model` 复用 agent 主模型。
- 用量口径：分子 `pendingTokens`，分母 `threshold`；不展示模型上下文窗口总量。
- 新接口返回字段固定为：`enabled`、`messageTokens`、`messageThreshold`、`observationTokens`、`observationThreshold`、`isCompacting`、`canCompact`、`lastObservedAt`、`generationCount`。
- 错误码固定：400 缺参、404 线程不存在或不属于该 resource、503 OM 未启用、500 其它。
- 界面文案为中文（`Context usage: 57%` 的 `aria-label` 除外，沿用仓库内英文可访问名习惯）；不引入新依赖。
- 不改聊天流协议，不消费 `data-om-status`，不展示观察笔记正文。
- 每个任务结束都要 `git add` 并提交，提交信息按任务给定。

## Review Focus

- **压缩失败**：deepseek 报错或超时 → `observe` 抛错 → 路由 500，UI 必须显示错误文案且保留旧用量，不允许静默成功或清空数字。
- **空线程**：线程存在但没有消息 → `messageTokens: 0`，压缩按钮禁用并提示「暂无可压缩内容」，百分比不得出现 `NaN`。
- **阈值为 0 或异常小**：百分比必须 clamp 到 0–100，除数为 0 时按 0% 处理。
- **重复点击压缩**：`compacting` 期间按钮必须禁用，重复点击不得发出第二个请求。
- **线程切换竞态**：旧线程请求晚到不得覆盖新线程的用量（effect 内用取消标记丢弃）。

---

### Task 1: 开启 Observational Memory

**Files:**
- Modify: `apps/agent/src/mastra/memory.ts`
- Modify: `apps/agent/src/mastra/index.ts:22-26`
- Test: `apps/agent/src/mastra/memory.test.ts`
- Modify: `apps/agent/src/mastra/agents/personal-assistant.test.ts:11`
- Modify: `apps/agent/src/server/conversation-service.integration.test.ts:29`

**Interfaces:**
- Consumes: `MastraModelConfig`（`@mastra/core/llm`）、`createOpenAICompatibleModel`（`../model`）。
- Produces: `createAgentMemory(storage: LibSQLStore, model: MastraModelConfig): Memory`；`index.ts` 内的 `agentMemory` 开启 OM。

- [ ] **Step 1: 改写测试断言并更新调用点（先失败）**

在 `memory.test.ts` 末尾的 `memory configuration` 用例里，把

```ts
expect(config.observationalMemory).toBe(false)
```

替换为：

```ts
const om = await memory.omEngine
expect(om).not.toBeNull()
expect(om?.getObservationConfig().messageTokens).toBe(6000)
```

并把该文件里 5 处 `createAgentMemory(...)` 调用改为传入第二个参数 `testModel()`，文件顶部加：

```ts
import { createOpenAICompatibleModel } from './model'

const testModel = () =>
  createOpenAICompatibleModel({ baseURL: 'http://localhost:1/v1', modelId: 'test-model' })
```

同样给 `personal-assistant.test.ts` 与 `conversation-service.integration.test.ts` 的 `createAgentMemory(...)` 调用补上 `testModel()`（各自文件内按同样方式定义）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter agent test -- src/mastra/memory.test.ts`
Expected: FAIL —— `omEngine` 为 `null`（或 `createAgentMemory` 只接受 1 个参数导致类型/断言失败）。

- [ ] **Step 3: 实现 OM 配置**

`memory.ts` 改为：

```ts
import type { MastraModelConfig } from '@mastra/core/llm'
import type { LibSQLStore } from '@mastra/libsql'
import { Memory } from '@mastra/memory'

export const OBSERVATION_MESSAGE_TOKENS = 6000

export function createAgentMemory(
  storage: LibSQLStore,
  model: MastraModelConfig,
): Memory {
  return new Memory({
    storage,
    vector: false,
    options: {
      lastMessages: 20,
      semanticRecall: false,
      observationalMemory: {
        model,
        observation: {
          messageTokens: OBSERVATION_MESSAGE_TOKENS,
          bufferTokens: false,
          maxRetries: 2,
        },
      },
      workingMemory: {
        enabled: true,
        scope: 'resource',
        template: USER_PROFILE_TEMPLATE,
      },
    },
  })
}
```

`index.ts` 中先创建一次模型再复用：

```ts
const model = createModelFromEnvironment()
export const agentMemory = createAgentMemory(storage, model)
export const personalAssistant = createPersonalAssistant({ memory: agentMemory, model })
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter agent test`
Expected: PASS（全部 agent 测试，含更新后的 `memory.test.ts`）。

- [ ] **Step 5: 提交**

```bash
git add apps/agent/src/mastra apps/agent/src/server/conversation-service.integration.test.ts
git commit -m "feat(agent): enable observational memory with a 6000 token threshold"
```

---

### Task 2: ContextService（用量读取与压缩）

**Files:**
- Create: `apps/agent/src/server/context-service.ts`
- Test: `apps/agent/src/server/context-service.test.ts`

**Interfaces:**
- Consumes: `ConversationNotFoundError`（`./conversation-service`）。
- Produces:
  - `type ContextUsage = { enabled: boolean; messageTokens: number; messageThreshold: number; observationTokens: number; observationThreshold: number; isCompacting: boolean; canCompact: boolean; lastObservedAt: string | null; generationCount: number }`
  - `type ContextCompactResult = { usage: ContextUsage; observed: boolean; reflected: boolean }`
  - `class ContextUnavailableError extends Error`（`readonly status = 503`）
  - `type ContextMemory = { getThreadById(args: { threadId: string }): Promise<{ id: string; resourceId: string } | null>; omEngine: Promise<ContextOmEngine | null> }`
  - `type ContextOmEngine = { getStatus(opts: { threadId: string; resourceId?: string }): Promise<ContextOmStatus>; observe(opts: { threadId: string; resourceId?: string; force?: boolean }): Promise<{ observed: boolean; reflected: boolean }> }`
  - `type ContextOmStatus = { pendingTokens: number; threshold: number; effectiveObservationTokensThreshold: number; record: { observationTokenCount: number; isObserving: boolean; isReflecting: boolean; lastObservedAt?: Date; generationCount: number } }`
  - `class ContextService { constructor(memory: ContextMemory); usage(resourceId: string, threadId: string): Promise<ContextUsage>; compact(resourceId: string, threadId: string): Promise<ContextCompactResult> }`

- [ ] **Step 1: 写失败的测试**

`context-service.test.ts` 用内存假实现，覆盖四件事：

```ts
import { describe, expect, it, vi } from 'vitest'

import { ContextService, ContextUnavailableError } from './context-service'
import { ConversationNotFoundError } from './conversation-service'

const RESOURCE_ID = 'resource-a'

function status(overrides: Partial<ContextOmStatus> = {}) {
  return {
    pendingTokens: 3420,
    threshold: 6000,
    effectiveObservationTokensThreshold: 40000,
    record: {
      observationTokenCount: 120,
      isObserving: false,
      isReflecting: false,
      lastObservedAt: new Date('2026-12-10T10:00:00.000Z'),
      generationCount: 2,
    },
    ...overrides,
  }
}

function memoryWith(engine: ContextOmEngine | null, resourceId = RESOURCE_ID) {
  return {
    getThreadById: vi.fn(async ({ threadId }: { threadId: string }) => ({
      id: threadId,
      resourceId,
    })),
    omEngine: Promise.resolve(engine),
  }
}

it('maps observational memory status to the usage payload', async () => {
  const engine = { getStatus: vi.fn(async () => status()), observe: vi.fn() }
  const service = new ContextService(memoryWith(engine))

  await expect(service.usage(RESOURCE_ID, 'thread-a')).resolves.toEqual({
    enabled: true,
    messageTokens: 3420,
    messageThreshold: 6000,
    observationTokens: 120,
    observationThreshold: 40000,
    isCompacting: false,
    canCompact: true,
    lastObservedAt: '2026-12-10T10:00:00.000Z',
    generationCount: 2,
  })
})

it('reports an empty thread as zero usage that cannot be compacted', async () => {
  const engine = {
    getStatus: vi.fn(async () =>
      status({
        pendingTokens: 0,
        record: {
          observationTokenCount: 0,
          isObserving: false,
          isReflecting: false,
          generationCount: 0,
        },
      }),
    ),
    observe: vi.fn(),
  }
  const service = new ContextService(memoryWith(engine))

  const usage = await service.usage(RESOURCE_ID, 'thread-a')

  expect(usage.messageTokens).toBe(0)
  expect(usage.canCompact).toBe(false)
  expect(usage.lastObservedAt).toBeNull()
})

it('rejects a thread owned by another resource', async () => {
  const service = new ContextService(memoryWith({ getStatus: vi.fn(), observe: vi.fn() }, 'other'))
  await expect(service.usage(RESOURCE_ID, 'thread-a')).rejects.toBeInstanceOf(
    ConversationNotFoundError,
  )
})

it('rejects when observational memory is not configured', async () => {
  const service = new ContextService(memoryWith(null))
  await expect(service.usage(RESOURCE_ID, 'thread-a')).rejects.toBeInstanceOf(
    ContextUnavailableError,
  )
})

it('forces an observation and returns the refreshed usage', async () => {
  const getStatus = vi
    .fn()
    .mockResolvedValueOnce(status())
    .mockResolvedValueOnce(status({ pendingTokens: 800 }))
  const observe = vi.fn(async () => ({ observed: true, reflected: false }))
  const service = new ContextService(memoryWith({ getStatus, observe }))

  await expect(service.compact(RESOURCE_ID, 'thread-a')).resolves.toEqual({
    usage: expect.objectContaining({ messageTokens: 800, canCompact: true }),
    observed: true,
    reflected: false,
  })
  expect(observe).toHaveBeenCalledWith({
    threadId: 'thread-a',
    resourceId: RESOURCE_ID,
    force: true,
  })
})
```

文件顶部补上类型导入：`import type { ContextOmEngine, ContextOmStatus } from './context-service'`。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter agent test -- src/server/context-service.test.ts`
Expected: FAIL —— 模块 `./context-service` 不存在。

- [ ] **Step 3: 实现 `context-service.ts`**

按上面 Interfaces 定义类型；`ContextUnavailableError` 的 message 为 `'Observational memory is not configured'`。核心逻辑：

- `private async engine(resourceId, threadId)`：`getThreadById({ threadId })` → 不存在或 `resourceId` 不匹配抛 `ConversationNotFoundError`；`await omEngine` 为空抛 `ContextUnavailableError`。
- `usage()`：`om.getStatus({ threadId, resourceId })` → `toUsage(status)`。
- `compact()`：`om.observe({ threadId, resourceId, force: true })` → 再次 `getStatus` → 返回 `{ usage, observed, reflected }`。
- `toUsage(status)`：`isCompacting = record.isObserving || record.isReflecting`；`canCompact = pendingTokens > 0 && !isCompacting`；`lastObservedAt` 用 `record.lastObservedAt ? new Date(record.lastObservedAt).toISOString() : null`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter agent test -- src/server/context-service.test.ts`
Expected: PASS（5 个用例）。

- [ ] **Step 5: 提交**

```bash
git add apps/agent/src/server/context-service.ts apps/agent/src/server/context-service.test.ts
git commit -m "feat(agent): add context usage service backed by observational memory"
```

---

### Task 3: `/context/usage` 与 `/context/compact` 路由

**Files:**
- Create: `apps/agent/src/server/context-routes.ts`
- Test: `apps/agent/src/server/context-routes.test.ts`
- Modify: `apps/agent/src/mastra/index.ts`（注册路由，抽出共用 `getMemory`）
- Test: `apps/agent/src/mastra/index.test.ts:34-42`

**Interfaces:**
- Consumes: `ContextService`、`ContextMemory`、`ContextUnavailableError`（Task 2）；`ConversationNotFoundError`、`ConversationValidationError`。
- Produces: `createContextRoutes(getMemory: () => Promise<ContextMemory>): ApiRoute[]`，注册 `GET /context/usage`、`POST /context/compact`。

- [ ] **Step 1: 写失败的路由测试**

`context-routes.test.ts` 沿用 `conversation-routes.test.ts` 的 Hono 装配方式：

```ts
function createApp(memory: ContextMemory) {
  const app = new Hono()
  for (const route of createContextRoutes(async () => memory)) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
  return app
}
```

用例（假 `ContextMemory` 结构同 Task 2 测试）：

1. `GET /context/usage?resourceId=resource-a&threadId=thread-a` → 200，body `{ usage: expect.objectContaining({ messageTokens: 3420, messageThreshold: 6000 }) }`。
2. `GET /context/usage?threadId=thread-a`（缺 resourceId）→ 400，body `{ error: 'resourceId is required' }`。
3. `GET /context/usage?resourceId=resource-a&threadId=missing` → 404，body `{ error: 'Conversation not found' }`。
4. `omEngine` 为 `Promise.resolve(null)` 时 → 503，body `{ error: 'Observational memory is not configured' }`。
5. `POST /context/compact` body `{ resourceId: 'resource-a', threadId: 'thread-a' }` → 200，body `{ usage: expect.objectContaining({ messageTokens: 800 }), observed: true, reflected: false }`，且 `observe` 收到 `force: true`。
6. `observe` 抛 `new Error('observer failed')` 时 → 500，body `{ error: 'Internal server error' }`。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter agent test -- src/server/context-routes.test.ts`
Expected: FAIL —— 模块 `./context-routes` 不存在。

- [ ] **Step 3: 实现 `context-routes.ts`**

- `resourceIdSchema = z.string().trim().min(1, 'resourceId is required').max(128)`；`compactBodySchema = z.object({ resourceId: resourceIdSchema, threadId: z.string().trim().min(1, 'threadId is required') })`。
- 本文件内实现 `handle(getMemory, operation)` 与 `errorResponse(c, error)`：`ConversationValidationError → 400`、`ConversationNotFoundError → 404`、`ContextUnavailableError → 503`、其它 → `500 { error: 'Internal server error' }`。
- `GET /context/usage`：`resourceId` 取 query，`threadId` 取 `c.req.query('threadId')`；用 `new ContextService(await getMemory()).usage(resourceId, threadId)` 返回 `c.json({ usage })`。`threadId` 缺失时同样抛 `ConversationValidationError('threadId is required')`。
- `POST /context/compact`：zod 校验 body，返回 `c.json(await service.compact(body.resourceId, body.threadId))`。

- [ ] **Step 4: 注册路由并更新 index 测试**

`index.ts` 抽出共用访问器并注册：

```ts
const getMemory = async () => {
  const memory = await personalAssistant.getMemory()
  if (!memory) throw new Error('Agent memory is not configured')
  return memory
}
// apiRoutes: [createChatRoute(), ...createConversationRoutes(getMemory), ...createContextRoutes(getMemory)]
```

`index.test.ts` 的 `arrayContaining` 增加 `'/context/usage'` 与 `'/context/compact'`。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm --filter agent test`
Expected: PASS（全部 agent 测试）。

- [ ] **Step 6: 提交**

```bash
git add apps/agent/src/server/context-routes.ts apps/agent/src/server/context-routes.test.ts apps/agent/src/mastra/index.ts apps/agent/src/mastra/index.test.ts
git commit -m "feat(agent): expose context usage and compaction routes"
```

---

### Task 4: 前端 API 客户端

**Files:**
- Modify: `apps/web/lib/api.ts`（追加在 `deleteConversation` 之后）
- Test: `apps/web/lib/api.test.ts`

**Interfaces:**
- Produces:
  - `type ContextUsage = { enabled: boolean; messageTokens: number; messageThreshold: number; observationTokens: number; observationThreshold: number; isCompacting: boolean; canCompact: boolean; lastObservedAt: string | null; generationCount: number }`
  - `type ContextCompactResult = { usage: ContextUsage; observed: boolean; reflected: boolean }`
  - `getContextUsage(resourceId: string, threadId: string, fetchImpl?: typeof fetch): Promise<ContextUsage>`
  - `compactContext(resourceId: string, threadId: string, fetchImpl?: typeof fetch): Promise<ContextCompactResult>`

- [ ] **Step 1: 写失败的测试**

`api.test.ts` 追加两个用例（复用文件内 `jsonResponse` / `fetchReturning` / `requestBody` 辅助）：

```ts
it('reads context usage for a thread', async () => {
  const usage = { enabled: true, messageTokens: 3420, messageThreshold: 6000, observationTokens: 0, observationThreshold: 40000, isCompacting: false, canCompact: true, lastObservedAt: null, generationCount: 0 }
  const fetchImpl = fetchReturning(jsonResponse({ usage }))

  await expect(getContextUsage(RESOURCE_ID, THREAD_ID, fetchImpl)).resolves.toEqual(usage)
  expect(fetchImpl.mock.calls[0]?.[0]).toBe(
    `${MASTRA_URL}/context/usage?resourceId=${ENCODED_RESOURCE_ID}&threadId=${ENCODED_THREAD_ID}`,
  )
})

it('requests a compaction for a thread', async () => {
  const result = { usage: { enabled: true, messageTokens: 800, messageThreshold: 6000, observationTokens: 200, observationThreshold: 40000, isCompacting: false, canCompact: true, lastObservedAt: '2026-12-10T10:00:00.000Z', generationCount: 1 }, observed: true, reflected: false }
  const fetchImpl = fetchReturning(jsonResponse(result))

  await expect(compactContext(RESOURCE_ID, THREAD_ID, fetchImpl)).resolves.toEqual(result)
  expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
  expect(requestBody(fetchImpl)).toEqual({ resourceId: RESOURCE_ID, threadId: THREAD_ID })
})
```

顶部导入补 `compactContext, getContextUsage`，并确认 `MASTRA_URL` 已从 `./config` 导入（未导入则补）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web test -- lib/api.test.ts`
Expected: FAIL —— `getContextUsage` 未导出。

- [ ] **Step 3: 实现两个函数**

```ts
function contextPath(resourceId: string, threadId: string): string {
  return `/context/usage?resourceId=${encodeURIComponent(resourceId)}&threadId=${encodeURIComponent(threadId)}`
}

export async function getContextUsage(resourceId, threadId, fetchImpl?): Promise<ContextUsage> {
  const result = await request<{ usage: ContextUsage }>(contextPath(resourceId, threadId), { method: 'GET' }, fetchImpl)
  return result.usage
}

export async function compactContext(resourceId, threadId, fetchImpl?): Promise<ContextCompactResult> {
  return request<ContextCompactResult>('/context/compact', { method: 'POST', body: JSON.stringify({ resourceId, threadId }) }, fetchImpl)
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter web test -- lib/api.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/web/lib/api.ts apps/web/lib/api.test.ts
git commit -m "feat(web): add context usage api client"
```

---

### Task 5: ContextUsageIndicator 组件

**Files:**
- Create: `apps/web/components/assistant-ui/elements/context-usage.aui.tsx`
- Test: `apps/web/components/assistant-ui/elements/context-usage.test.tsx`

**Interfaces:**
- Consumes: `getContextUsage`、`compactContext`、`ContextUsage`（Task 4）；`Button`（`@/components/ui/button`）；`Popover` from `@base-ui/react/popover`；`CircleGauge` from `lucide-react`。
- Produces: `type ContextUsageIndicatorProps = { resourceId: string; threadId: string; isRunning?: boolean }`、`ContextUsageIndicator: FC<ContextUsageIndicatorProps>`；渲染带 `data-slot="context-usage-trigger"` 的按钮（`aria-label` 形如 `Context usage: 57%`、`data-tone` 为 `normal | warning | critical`）与 `data-slot="context-usage-panel"` 弹层；不可用或尚未取到数据时不渲染任何 DOM。

**行为约束:**
- 百分比：`messageThreshold <= 0` 时按 0；否则 `Math.min(100, Math.round(messageTokens / messageThreshold * 100))`。
- `data-tone`：`>= 100` → `critical`，`>= 80` → `warning`，否则 `normal`。
- 刷新时机：挂载与 `threadId` 变化、`isRunning` 由 `true` 变 `false`、弹层打开、压缩成功后。effect 内用 `cancelled` 标记丢弃晚到响应。
- 压缩按钮：`usage.messageTokens === 0 || usage.isCompacting || state === 'compacting'` 时 `disabled`；进行中显示 `压缩中…`。
- 压缩成功且 `observed === false && reflected === false` → 显示「暂无可压缩内容」；否则显示「已压缩」。
- 压缩失败 → 弹层内显示错误文案（`error.message`，截断 200 字），用量数字保持原值。
- 数字格式：`3,420 / 6,000 token`（`toLocaleString('en-US')`）；剩余量文案「还能再放约 N token」；观察笔记行「观察笔记 X / Y」；状态行「尚未压缩」或「上次压缩 3 分钟前 · 第 N 代」。

- [ ] **Step 1: 写失败的测试**

`context-usage.test.tsx`：

```tsx
vi.mock('@/lib/api', () => ({ getContextUsage: vi.fn(), compactContext: vi.fn() }))
```

用例：

1. `messageTokens: 3420, messageThreshold: 6000` → `await screen.findByRole('button', { name: 'Context usage: 57%' })` 且 `data-tone="normal"`；`messageTokens: 5400` → `90%` 且 `data-tone="warning"`；`messageThreshold: 0` → `0%`（不出现 `NaN`）。
2. 点击后弹层出现 `3,420 / 6,000 token`、`还能再放约 2,580 token`、`观察笔记 0 / 40,000`、`尚未压缩`，以及按钮「立即压缩上下文」。
3. `lastObservedAt: '2026-12-10T10:00:00.000Z'` + `vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-10T10:03:00.000Z').getTime())` → 出现 `上次压缩 3 分钟前 · 第 2 代`（不要用 fake timers，否则 `userEvent` 会卡住）。
4. 点击压缩：`compactContext` 返回 `{ usage: { ...usage, messageTokens: 800 }, observed: true, reflected: false }` → 出现「已压缩」，面板数字变为 `800 / 6,000 token`，且 `compactContext` 只被调用一次（连续两次点击）。
5. `compactContext` 返回 `{ usage, observed: false, reflected: false }` → 出现「暂无可压缩内容」，按钮 `toBeDisabled()`。
6. `messageTokens: 0` → 压缩按钮禁用。
7. `compactContext` reject `new Error('observer failed')` → 出现 `observer failed`，且仍显示 `3,420 / 6,000 token`。
8. `getContextUsage` 返回 `enabled: false` → `queryByRole('button', { name: /Context usage/ })` 为 `null`。
9. 竞态：先以 `threadId="thread-a"` 渲染并让首次请求挂起，`rerender` 成 `threadId="thread-b"` 且第二次请求返回 `800`，随后让第一次请求返回 `3420` → 最终显示 `800 / 6,000 token`。
10. `isRunning` 由 `true` 变 `false` → `getContextUsage` 被调用两次。

每个用例都应 `await` 首次 `findByRole`，避免未激活的断言。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web test -- components/assistant-ui/elements/context-usage.test.tsx`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现组件**

结构要点（实现者自行补样式细节）：

- `'use client'`；`useEffect` + `useState<ContextUsage | null>`、`useState<'idle'|'compacting'|'done'|'empty'>`、`useState<string | null>`、`useRef` 记录上一轮 `isRunning`。
- `refresh = useCallback(async () => { ... }, [resourceId, threadId])`，内部用 `let cancelled = false` 与 effect 清理丢弃过期响应；错误写入 `error` 且不清空 `usage`。
- 环形：`<svg width={28} height={28} viewBox="0 0 28 28">` 内两个 `<circle r={11} strokeWidth={2.5}>`，进度圆 `strokeDasharray={`${(percent / 100) * 2 * Math.PI * 11} 999`}`、`transform="rotate(-90 14 14)"`、`strokeLinecap="round"`。
- 触发按钮：`<Popover.Trigger render={<Button variant="ghost" size="icon-sm" ... />} data-slot="context-usage-trigger" data-tone={tone} aria-label={`Context usage: ${percent}%`} title={...}>`，内含环形 SVG 与 `CircleGauge`（`className="size-3.5"`），图标与环叠放用相对定位容器。
- 弹层：`<Popover.Portal><Popover.Positioner side="top" align="end" sideOffset={8}><Popover.Popup data-slot="context-usage-panel" className="bg-popover text-popover-foreground w-70 rounded-xl p-3 text-xs ring-1 ring-foreground/10 shadow-md">`。
- 进度条用两个 `div`（轨道 `bg-muted`、填充 `bg-foreground/70`，宽度 `style={{ width: `${percent}%` }}`），不引入新依赖。
- 压缩按钮用 `Button`（`size="sm"`、`variant="secondary"`），文案在状态变化时切换。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter web test -- components/assistant-ui/elements/context-usage.test.tsx`
Expected: PASS（10 个用例）。

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/assistant-ui/elements/context-usage.aui.tsx apps/web/components/assistant-ui/elements/context-usage.test.tsx
git commit -m "feat(web): add context usage indicator with popover and manual compaction"
```

---

### Task 6: 挂载到 Composer 右下角

**Files:**
- Modify: `apps/web/components/assistant-ui/elements/thread.aui.tsx`（`ThreadComponents` 与 `ComposerAction`）
- Modify: `apps/web/app/assistant.tsx`
- Test: `apps/web/app/assistant.test.tsx`

**Interfaces:**
- Consumes: `ContextUsageIndicator`（Task 5）。
- Produces: `ThreadComponents` 新增 `ComposerContextUsage?: ComponentType | undefined`，在 composer 右侧按钮组内、语音按钮之前渲染。

- [ ] **Step 1: 写失败的测试**

`assistant.test.tsx` 新增用例（其它用例不动；用 `vi.stubGlobal` 只在当前用例生效，`afterEach` 里 `vi.unstubAllGlobals()`）：

```tsx
it('renders the context usage indicator in the composer', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(
        JSON.stringify({
          usage: {
            enabled: true,
            messageTokens: 3420,
            messageThreshold: 6000,
            observationTokens: 0,
            observationThreshold: 40000,
            isCompacting: false,
            canCompact: true,
            lastObservedAt: null,
            generationCount: 0,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    ),
  )

  render(<Assistant resourceId="resource-a" threadId="thread-a" initialMessages={initialMessages} onFinish={vi.fn()} />)

  expect(await screen.findByRole('button', { name: 'Context usage: 57%' })).toBeInTheDocument()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web test -- app/assistant.test.tsx`
Expected: FAIL —— 找不到该按钮。

- [ ] **Step 3: 增加插槽并注入**

`thread.aui.tsx`：
- `ThreadComponents` 增加 `ComposerContextUsage?: ComponentType | undefined;`（注释说明位置在发送按钮左侧）。
- `ComposerAction` 读取 `const { ComposerExtra, ComposerContextUsage } = useContext(ThreadComponentsContext);`，在右侧 `<div className="flex items-center gap-1.5">` 的最前面渲染 `{ComposerContextUsage ? <ComposerContextUsage /> : null}`。

`assistant.tsx` 增加内部组件，并在 Provider 内替换 `<Thread />`：

```tsx
const ThreadWithContextUsage: FC<{ resourceId: string; threadId: string }> = ({ resourceId, threadId }) => {
  const isRunning = useAuiState(s => s.thread.isRunning)
  const components = useMemo<ThreadComponents>(
    () => ({
      ComposerContextUsage: () => (
        <ContextUsageIndicator resourceId={resourceId} threadId={threadId} isRunning={isRunning} />
      ),
    }),
    [resourceId, threadId, isRunning],
  )
  return <Thread components={components} />
}
```

`useAuiState` 从 `@assistant-ui/react` 导入，`ThreadComponents` 从 `./elements/thread.aui` 的导出中取（未导出则补 `export type`）。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter web test`
Expected: PASS（全部 web 测试，含原有 47+ 与新增用例）。

- [ ] **Step 5: 全量验证**

```bash
pnpm test && pnpm typecheck && pnpm --filter web lint
```

Expected: 全部通过，无新增警告。

- [ ] **Step 6: 手动冒烟**

`cp` 已存在的 `.env` 保持不变，运行 `pnpm dev`（agent 4111 / web 3000）：

1. 新会话发 3–4 轮长消息，观察环形百分比上升；`≥ 80%` 变琥珀色。
2. 点击环形 → 弹层数字与进度条一致；状态行显示「尚未压缩」。
3. 点击「立即压缩上下文」→ 按钮变为 `压缩中…`，完成后 `messageTokens` 明显下降、观察笔记行变大、状态行出现「上次压缩 刚刚 · 第 1 代」。
4. 再点一次 → 出现「暂无可压缩内容」（若消息不足）。

- [ ] **Step 7: 提交**

```bash
git add apps/web/components/assistant-ui/elements/thread.aui.tsx apps/web/app/assistant.tsx apps/web/app/assistant.test.tsx
git commit -m "feat(web): show context usage in the composer"
```

---

## 完成标准

- `pnpm test`、`pnpm typecheck`、`pnpm --filter web lint` 全部通过。
- 输入框右下角出现用量环形按钮；`<80%` 灰、`≥80%` 琥珀、`≥100%` 红；点击可看明细并手动压缩。
- 压缩失败有可见错误且用量不清空；空线程与阈值为 0 不出现 `NaN`。

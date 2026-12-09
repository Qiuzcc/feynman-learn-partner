# 会话消息历史分页 + 虚拟列表实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 会话消息改为按页加载（游标分页），消息列表用 `@tanstack/react-virtual` 做消息级虚拟化，长会话首屏只渲染最近一页。

**Architecture:** Mastra `recall` 以 `createdAt DESC` + `dateRange.endExclusive` 游标取最近一页，前端把更早一页通过 `useAISDKChat().setMessages` prepend 进 assistant-ui runtime。列表用稳定的 `ThreadPrimitive.MessageByIndex` + `messages.length` 驱动 `useVirtualizer`，沿用现有 `ThreadMessage` 渲染，不引入实验 API。

**Tech Stack:** Mastra 1.87 / TypeScript / Hono / zod 4 / Next 16 / React 19 / assistant-ui 0.15 / `@assistant-ui/ai-sdk` / `@tanstack/react-virtual` / Vitest 5 + Testing Library。

**Spec:** `docs/superpowers/specs/2026-12-10-message-pagination-virtualization-design.md`

## Global Constraints

- 分页大小 `CONVERSATION_MESSAGES_PAGE_SIZE = 50`；后端 `limit` 允许 1–200，默认 50。
- 后端消息返回顺序始终为升序（最旧 → 最新）；`nextCursor` 是本页最旧消息的 `createdAt` ISO 字符串，没有更早页时为 `null`。
- 消息列表使用稳定 API：`ThreadPrimitive.MessageByIndex`、`useAuiState(s => s.thread.messages.length)`；不得新增 `unstable_useThreadMessageIds` / `Unstable_MessageById` 依赖。
- `turnAnchor` 改为 `"bottom"`；关闭 `scrollToBottomOnInitialize` 与 `scrollToBottomOnThreadSwitch`。
- 不修改 `/chat` 传输协议与 agent memory 配置。
- 所有前端组件文件使用项目现有引号/分号风格（`thread.aui.tsx` 用双引号，其余前端文件用单引号、无分号——改哪个文件就跟随该文件的现有风格）。
- 命令一律在仓库根目录执行；验证命令：`pnpm -C apps/agent test`、`pnpm -C apps/web test`、`pnpm -C apps/web typecheck`、`pnpm -C apps/web lint`。

## Review Focus

- 加载更早一页后，当前阅读位置必须保持不动（依赖 `scrollHeight` 差值补偿），否则用户会被弹回顶部或跳到中间。
- 历史加载失败必须能在顶部重试，重试复用同一游标，且不得清空已加载消息。
- 消息不足一屏时应自动补页；`hasEarlier=false` 之后不得再发起请求（防止无限请求）。
- 切换会话时，旧会话的历史页数据不得混入新会话（依赖 `key={selectedId}` 重建）。
- 虚拟项索引短暂越界（消息刚被删除那一帧）时 `MessageByIndex` 不得抛错崩溃。

---

### Task 1: 后端 `ConversationService.messages` 游标分页

**Files:**
- Modify: `apps/agent/src/server/conversation-service.ts`
- Test: `apps/agent/src/server/conversation-service.test.ts`

**Interfaces:**
- Consumes: `memory.recall(args)`（Mastra `Memory.recall`），现有 `ownedThread`、`toAISdkMessages`。
- Produces:
  - `export type ConversationMessagesPage = { messages: UIMessage[]; hasMore: boolean; nextCursor: string | null }`
  - `ConversationMemory.recall(args: { threadId: string; perPage?: number | false; page?: number; orderBy?: { field: 'createdAt'; direction: 'ASC' | 'DESC' }; filter?: { dateRange?: { end?: Date; endExclusive?: boolean } }; includeTotal?: boolean }): Promise<{ messages: MastraDBMessage[]; hasMore: boolean }>`
  - `ConversationService.messages(resourceId: string, threadId: string, options?: { limit?: number; before?: Date }): Promise<ConversationMessagesPage>`

- [ ] **Step 1: 让测试里的 fake memory 按 recall 参数排序/分页，并写失败测试**

把 `conversation-service.test.ts` 中 `FakeConversationMemory.recall` 换成按参数模拟存储行为：

```ts
async recall(args: {
  threadId: string
  perPage?: number | false
  page?: number
  orderBy?: { field: 'createdAt'; direction: 'ASC' | 'DESC' }
  filter?: { dateRange?: { end?: Date; endExclusive?: boolean } }
  includeTotal?: boolean
}) {
  this.recallCalls += 1
  const all = [...(this.messages.get(args.threadId) ?? [])]
  const sorted =
    args.orderBy?.direction === 'DESC'
      ? all.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      : all
  const end = args.filter?.dateRange?.end
  const filtered = end
    ? sorted.filter(message =>
        args.filter?.dateRange?.endExclusive
          ? message.createdAt.getTime() < end.getTime()
          : message.createdAt.getTime() <= end.getTime(),
      )
    : sorted
  const perPage =
    typeof args.perPage === 'number' ? args.perPage : filtered.length
  const start = (args.page ?? 0) * perPage
  const window = filtered.slice(start, start + perPage)
  return {
    messages: window,
    hasMore: start + window.length < filtered.length,
  }
}
```

新增 fixture 与用例（三条消息 createdAt 为 `...00:00:00Z` / `...00:00:01Z` / `...00:00:02Z`，id 为 `m0/m1/m2`）：

```ts
function seeded(): FakeConversationMemory {
  const memory = new FakeConversationMemory([thread()])
  memory.messages.set('thread-a', [
    message('m0', '2026-01-01T00:00:00.000Z'),
    message('m1', '2026-01-01T00:00:01.000Z'),
    message('m2', '2026-01-01T00:00:02.000Z'),
  ])
  return memory
}

it('pages history from newest to oldest and returns the oldest cursor', async () => {
  const memory = seeded()
  const service = new ConversationService(memory)

  const page = await service.messages(RESOURCE_ID, 'thread-a', { limit: 2 })

  expect(page.messages.map(item => item.id)).toEqual(['m1', 'm2'])
  expect(page).toMatchObject({
    hasMore: true,
    nextCursor: '2026-01-01T00:00:01.000Z',
  })
})

it('loads older pages with an exclusive end cursor', async () => {
  const memory = seeded()
  const service = new ConversationService(memory)

  const page = await service.messages(RESOURCE_ID, 'thread-a', {
    limit: 2,
    before: new Date('2026-01-01T00:00:01.000Z'),
  })

  expect(page.messages.map(item => item.id)).toEqual(['m0'])
  expect(page).toMatchObject({ hasMore: false, nextCursor: null })
})
```

同时把既有用例 `returns AI SDK v7 history with text and tool parts` 改为断言 `page.messages`，并新增 `it('omits the date filter on the first page')`，断言 fake 收到的 `args.filter` 为 `undefined`（在 fake 里记录 `lastRecallArgs`）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm -C apps/agent test src/server/conversation-service.test.ts`
Expected: FAIL — `service.messages` 返回数组，`page.messages` 为 `undefined`。

- [ ] **Step 3: 实现分页**

在 `conversation-service.ts` 中新增 `ConversationMessagesPage`，扩展 `ConversationMemory.recall` 签名，并实现：

```ts
async messages(
  resourceId: string,
  threadId: string,
  options: { limit?: number; before?: Date } = {},
): Promise<ConversationMessagesPage> {
  await this.ownedThread(resourceId, threadId)
  const limit = options.limit ?? 50
  const { messages, hasMore } = await this.memory.recall({
    threadId,
    perPage: limit,
    page: 0,
    orderBy: { field: 'createdAt', direction: 'DESC' },
    ...(options.before
      ? { filter: { dateRange: { end: options.before, endExclusive: true } } }
      : {}),
    includeTotal: false,
  })
  const ordered = [...messages].reverse()
  const oldest = ordered[0]
  return {
    messages: toAISdkMessages(ordered, { version: 'v7' }),
    hasMore,
    nextCursor: hasMore && oldest ? oldest.createdAt.toISOString() : null,
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm -C apps/agent test src/server/conversation-service.test.ts`
Expected: PASS（全部用例）。

- [ ] **Step 5: 提交**

```bash
git add apps/agent/src/server/conversation-service.ts apps/agent/src/server/conversation-service.test.ts
git commit -m "feat(agent): paginate conversation messages with a createdAt cursor"
```

---

### Task 2: 消息路由接受 `limit` 与 `before`

**Files:**
- Modify: `apps/agent/src/server/conversation-routes.ts`
- Test: `apps/agent/src/server/conversation-routes.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `ConversationService.messages(resourceId, threadId, { limit?, before? })`。
- Produces: `GET /conversations/:threadId/messages?resourceId=...&limit=...&before=...` 返回 `{ messages, hasMore, nextCursor }`；非法参数 400。

- [ ] **Step 1: 写失败测试**

在 `conversation-routes.test.ts` 新增（`FakeConversationMemory.recall` 先按 Task 1 的 fake 改造，并记录 `lastRecallArgs`）：

```ts
it.each([
  ['limit=0', '/conversations/thread-a/messages?resourceId=resource-a&limit=0'],
  ['limit=201', '/conversations/thread-a/messages?resourceId=resource-a&limit=201'],
  ['limit=abc', '/conversations/thread-a/messages?resourceId=resource-a&limit=abc'],
  ['before=not-a-date', '/conversations/thread-a/messages?resourceId=resource-a&before=not-a-date'],
])('rejects invalid pagination (%s)', async (_name, path) => {
  const app = createApp(new FakeConversationMemory([makeThread()]))

  const response = await app.request(path)

  expect(response.status).toBe(400)
})

it('forwards limit and before to the service', async () => {
  const memory = new FakeConversationMemory([makeThread()])
  const app = createApp(memory)

  const response = await app.request(
    '/conversations/thread-a/messages?resourceId=resource-a&limit=2&before=2026-01-01T00%3A00%3A01.000Z',
  )

  expect(response.status).toBe(200)
  expect(await json(response)).toMatchObject({ hasMore: false, nextCursor: null })
  expect(memory.lastRecallArgs).toMatchObject({
    perPage: 2,
    orderBy: { field: 'createdAt', direction: 'DESC' },
    filter: {
      dateRange: {
        end: new Date('2026-01-01T00:00:01.000Z'),
        endExclusive: true,
      },
    },
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm -C apps/agent test src/server/conversation-routes.test.ts`
Expected: FAIL — 非法 `limit` 返回 200，`lastRecallArgs` 不含分页参数。

- [ ] **Step 3: 实现 query 校验与透传**

在 `conversation-routes.ts` 中新增：

```ts
const messagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  before: z
    .string()
    .refine(value => !Number.isNaN(Date.parse(value)), 'before must be an ISO timestamp')
    .optional(),
})
```

改造 messages 路由：

```ts
registerApiRoute('/conversations/:threadId/messages', {
  method: 'GET',
  handler: handle(getMemory, async (service, c) => {
    const query = parseWith(messagesQuerySchema, {
      limit: c.req.query('limit'),
      before: c.req.query('before'),
    })
    return c.json(
      await service.messages(queryResourceId(c), pathThreadId(c), {
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.before === undefined
          ? {}
          : { before: new Date(query.before) }),
      }),
    )
  }),
}),
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm -C apps/agent test src/server/conversation-routes.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/agent/src/server/conversation-routes.ts apps/agent/src/server/conversation-routes.test.ts
git commit -m "feat(agent): validate message pagination query parameters"
```

---

### Task 3: 真实 LibSQL 下的游标翻页集成测试

**Files:**
- Modify: `apps/agent/src/server/conversation-service.integration.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `service.messages(...)`。
- Produces: 无新增导出；验证真实存储支持 `dateRange.endExclusive`。

- [ ] **Step 1: 更新既有断言并新增翻页用例**

把既有 `await expect(service.messages('resource-a', created.id)).resolves.toEqual([...])` 改为：

```ts
await expect(service.messages('resource-a', created.id)).resolves.toMatchObject({
  messages: [
    expect.objectContaining({
      id: 'message-user',
      parts: [{ type: 'text', text: 'Persisted message' }],
    }),
  ],
  hasMore: false,
  nextCursor: null,
})
```

新增用例：写入 60 条 user 消息（`createdAt` 递增，id 为 `message-0`…`message-59`），按 `{ limit: 25 }` 逐页向下取，断言：

```ts
const first = await service.messages('resource-a', created.id, { limit: 25 })
expect(first.messages.map(item => item.id)).toEqual(
  Array.from({ length: 25 }, (_, index) => `message-${35 + index}`),
)
expect(first.hasMore).toBe(true)

const second = await service.messages('resource-a', created.id, {
  limit: 25,
  before: new Date(first.nextCursor!),
})
expect(second.messages.map(item => item.id)).toEqual(
  Array.from({ length: 25 }, (_, index) => `message-${10 + index}`),
)

const third = await service.messages('resource-a', created.id, {
  limit: 25,
  before: new Date(second.nextCursor!),
})
expect(third.messages.map(item => item.id)).toEqual(
  Array.from({ length: 10 }, (_, index) => `message-${index}`),
)
expect(third).toMatchObject({ hasMore: false, nextCursor: null })
```

注意 `before` 游标取上一页最旧消息（即 `nextCursor`），三页合起来必须无重复、无遗漏。

- [ ] **Step 2: 运行集成测试**

Run: `pnpm -C apps/agent test src/server/conversation-service.integration.test.ts`
Expected: PASS。若 `endExclusive` 不生效（出现重复的边界消息），先修 Task 1 的 recall 参数，不改本测试。

- [ ] **Step 3: 提交**

```bash
git add apps/agent/src/server/conversation-service.integration.test.ts
git commit -m "test(agent): verify cursor pagination against libsql"
```

---

### Task 4: 前端 API 层分页

**Files:**
- Modify: `apps/web/lib/api.ts`
- Test: `apps/web/lib/api.test.ts`

**Interfaces:**
- Consumes: Task 2 的响应 `{ messages, hasMore, nextCursor }`。
- Produces:
  - `export type ConversationMessagesPage = { messages: UIMessage[]; hasMore: boolean; nextCursor: string | null }`
  - `export type ConversationMessagesOptions = { limit?: number; before?: string }`
  - `export const CONVERSATION_MESSAGES_PAGE_SIZE = 50`
  - `getConversationMessages(resourceId: string, threadId: string, options?: ConversationMessagesOptions, fetchImpl?: typeof fetch): Promise<ConversationMessagesPage>`

- [ ] **Step 1: 更新并新增失败测试**

把既有 `loads AI SDK v7 messages without writing history` 改为：

```ts
const page = { messages, hasMore: true, nextCursor: '2026-01-01T00:00:00.000Z' }
const fetchImpl = fetchReturning(jsonResponse(page))

await expect(
  getConversationMessages(RESOURCE_ID, THREAD_ID, { limit: 50 }, fetchImpl),
).resolves.toEqual(page)
expect(fetchImpl.mock.calls[0]?.[0]).toBe(
  `http://localhost:4111/conversations/${ENCODED_THREAD_ID}/messages?resourceId=${ENCODED_RESOURCE_ID}&limit=50`,
)
expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('GET')
expect(fetchImpl.mock.calls[0]?.[1]?.body).toBeUndefined()
```

新增：

```ts
it('omits pagination parameters that were not requested', async () => {
  const fetchImpl = fetchReturning(
    jsonResponse({ messages: [], hasMore: false, nextCursor: null }),
  )

  await getConversationMessages(RESOURCE_ID, THREAD_ID, {}, fetchImpl)

  expect(fetchImpl.mock.calls[0]?.[0]).toBe(
    `http://localhost:4111/conversations/${ENCODED_THREAD_ID}/messages?resourceId=${ENCODED_RESOURCE_ID}`,
  )
})

it('encodes the before cursor', async () => {
  const fetchImpl = fetchReturning(
    jsonResponse({ messages: [], hasMore: false, nextCursor: null }),
  )

  await getConversationMessages(
    RESOURCE_ID,
    THREAD_ID,
    { limit: 50, before: '2026-01-01T00:00:00.000Z' },
    fetchImpl,
  )

  expect(fetchImpl.mock.calls[0]?.[0]).toBe(
    `http://localhost:4111/conversations/${ENCODED_THREAD_ID}/messages?resourceId=${ENCODED_RESOURCE_ID}&limit=50&before=2026-01-01T00%3A00%3A00.000Z`,
  )
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm -C apps/web test lib/api.test.ts`
Expected: FAIL — 第 3 参被当作 `fetchImpl`，URL 缺 `limit`。

- [ ] **Step 3: 实现**

用 `URLSearchParams` 拼 query，按 `resourceId`、`limit`、`before` 的顺序设置；`limit`/`before` 未传时不 append。函数签名按上方 Interfaces 定义。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm -C apps/web test lib/api.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/web/lib/api.ts apps/web/lib/api.test.ts
git commit -m "feat(web): paginate conversation message requests"
```

---

### Task 5: Workspace 首次与切换会话按页加载

**Files:**
- Modify: `apps/web/components/chat/conversation-workspace.tsx`
- Test: `apps/web/components/chat/conversation-workspace.test.tsx`

**Interfaces:**
- Consumes: Task 4 的 `getConversationMessages(..., { limit })` 与 `CONVERSATION_MESSAGES_PAGE_SIZE`。
- Produces: Assistant 的 `initialMessages: UIMessage[]` 与 `initialPage: { hasMore: boolean; nextCursor: string | null }` props（Task 6 消费）。

- [ ] **Step 1: 更新测试**

把测试里所有 `apiMocks.getConversationMessages.mockResolvedValue([...])` 改为分页对象：

```ts
apiMocks.getConversationMessages.mockResolvedValue({
  messages: [message('history-b', 'History B')],
  hasMore: false,
  nextCursor: null,
})
```

带 `mockImplementation` 的用例改为返回 `{ messages, hasMore: false, nextCursor: null }`。

断言改为：

```ts
expect(apiMocks.getConversationMessages).toHaveBeenLastCalledWith(
  expect.any(String),
  'thread-b',
  { limit: 50 },
)
```

在 `FakeAssistant` 中把 `props.initialPage` 透出（例如 `data-has-earlier={String(props.initialPage.hasMore)}`），并新增断言：首屏 `hasMore: true` 时 `data-has-earlier="true"`。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm -C apps/web test components/chat/conversation-workspace.test.tsx`
Expected: FAIL — 返回值被当作数组，`initialPage` 不存在。

- [ ] **Step 3: 实现**

先在 `apps/web/app/assistant.tsx` 的 `AssistantProps` 中新增 `initialPage: { hasMore: boolean; nextCursor: string | null }`（Task 6 会把它替换为 `HistoryPage`，结构相同）。

把 `const [messages, setMessages] = useState<UIMessage[]>([])` 替换为：

```ts
const [page, setPage] = useState<ConversationMessagesPage>({
  messages: [],
  hasMore: false,
  nextCursor: null,
})
```

三处加载改为 `await getConversationMessages(resourceId, id, { limit: CONVERSATION_MESSAGES_PAGE_SIZE })`；`selectConversation(conversation, page)` 接收整页；`handleDelete` 里的 `setMessages(history)` 改为 `setPage(history)`；渲染 Assistant 时：

```tsx
<AssistantComponent
  key={selectedId}
  resourceId={resourceId ?? ''}
  threadId={selectedId}
  initialMessages={page.messages}
  initialPage={{ hasMore: page.hasMore, nextCursor: page.nextCursor }}
  onFinish={handleFinish}
  onRuntimeReady={handleRuntimeReady}
/>
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm -C apps/web test components/chat/conversation-workspace.test.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/chat/conversation-workspace.tsx apps/web/components/chat/conversation-workspace.test.tsx
git commit -m "feat(web): load conversations one message page at a time"
```

---

### Task 6: `HistoryPagingProvider` 与 Assistant 接入

**Files:**
- Create: `apps/web/components/chat/history-paging.tsx`
- Modify: `apps/web/app/assistant.tsx`
- Test: `apps/web/components/chat/history-paging.test.tsx`
- Test: `apps/web/app/assistant.test.tsx`（仅补 `initialPage` prop，断言不变）

**Interfaces:**
- Consumes: Task 4 的 `getConversationMessages`、`CONVERSATION_MESSAGES_PAGE_SIZE`；`useAISDKChat()`（`@assistant-ui/ai-sdk`）。
- Produces:
  - `export type HistoryPage = { hasMore: boolean; nextCursor: string | null }`
  - `export type HistoryPagingContextValue = { hasEarlier: boolean; isLoadingEarlier: boolean; error: string | null; loadEarlier: () => void; retryEarlier: () => void }`
  - `export function HistoryPagingProvider(props: { resourceId: string; threadId: string; initialPage: HistoryPage; children: ReactNode })`
  - `export function useHistoryPaging(): HistoryPagingContextValue`
  - `AssistantProps` 新增 `initialPage: HistoryPage`

分页逻辑放在独立文件而不是 `assistant.tsx` 内部：`assistant.tsx` 导入 `Thread`，若 `thread.aui.tsx` 再反向导入 `assistant.tsx` 的 context 会形成循环依赖。

- [ ] **Step 1: 写失败测试**

新建 `history-paging.test.tsx`。顶部：

```tsx
const apiMocks = vi.hoisted(() => ({ getConversationMessages: vi.fn() }))

vi.mock('@/lib/api', () => ({
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))
```

探针组件（在真实 `useChatRuntime` 下读取 runtime 消息）：

```tsx
function Probe() {
  const { hasEarlier, isLoadingEarlier, error, loadEarlier, retryEarlier } =
    useHistoryPaging()
  const ids = useAuiState(state =>
    state.thread.messages.map(item => item.id).join(','),
  )
  return (
    <div>
      <span data-testid="ids">{ids}</span>
      <span data-testid="has-earlier">{String(hasEarlier)}</span>
      <span data-testid="loading">{String(isLoadingEarlier)}</span>
      <span data-testid="error">{error ?? ''}</span>
      <button type="button" onClick={loadEarlier}>load</button>
      <button type="button" onClick={retryEarlier}>retry</button>
    </div>
  )
}

function Harness({ initialPage }: { initialPage: HistoryPage }) {
  const runtime = useChatRuntime({
    id: 'thread-a',
    messages: [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
    ],
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <HistoryPagingProvider
        resourceId="resource-a"
        threadId="thread-a"
        initialPage={initialPage}
      >
        <Probe />
      </HistoryPagingProvider>
    </AssistantRuntimeProvider>
  )
}
```

用例：

1. `prepends the older page and updates the cursor`：`apiMocks.getConversationMessages.mockResolvedValue({ messages: [{ id: 'm0', role: 'user', parts: [{ type: 'text', text: 'older' }] }, { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] }], hasMore: false, nextCursor: null })`；点击 `load` 后 `ids` 为 `m0,m1`（去重），`has-earlier` 为 `false`，调用参数为 `('resource-a', 'thread-a', { limit: 50, before: '2026-01-01T00:00:02.000Z' })`。
2. `keeps the cursor and shows an error when the page fails`：`mockRejectedValueOnce(new Error('boom'))` → 点击 `load` 后 `error` 为 `boom`，`ids` 仍为 `m1`；再点击 `retry`（`mockResolvedValue` 成功）→ 断言最后一次调用仍是同一个 `before`。
3. `does not request when there is no earlier page`：`initialPage.hasMore=false`，点击 `load` 后 `getConversationMessages` 未被调用。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm -C apps/web test components/chat/history-paging.test.tsx`
Expected: FAIL — 模块不存在。

- [ ] **Step 3: 实现 `history-paging.tsx`**

用 `useState` 维护 `{ hasEarlier, cursor, isLoadingEarlier, error }`，`useRef` 做 in-flight 锁；`loadEarlier` 的关键逻辑：

```ts
const chat = useAISDKChat<UIMessage>()
const canLoad =
  hasEarlier &&
  cursor !== null &&
  !loadingRef.current &&
  chat !== undefined &&
  chat.status !== 'streaming' &&
  chat.status !== 'submitted'
if (!canLoad) return
```

请求成功后：

```ts
const page = await getConversationMessages(resourceId, threadId, {
  limit: CONVERSATION_MESSAGES_PAGE_SIZE,
  before: cursor,
})
chat.setMessages(current => {
  const existing = new Set(current.map(item => item.id))
  return [...page.messages.filter(item => !existing.has(item.id)), ...current]
})
setState({
  hasEarlier: page.hasMore,
  cursor: page.nextCursor,
  isLoadingEarlier: false,
  error: null,
})
```

失败时保留 `cursor`、只写 `error`。`retryEarlier` = 清空 `error` 后再次 `loadEarlier()`。`before` 使用当前的 `cursor` 字符串（不重新格式化）。

若 `useAISDKChat()` 在当前 runtime 下返回 `undefined` 或拿不到 `status`，改用 `useAuiState(state => state.thread.isRunning)` 做运行中判断，其余逻辑不变。

- [ ] **Step 4: 接入 `assistant.tsx`**

`AssistantProps` 增加 `initialPage: HistoryPage`；在 `AssistantRuntimeProvider` 内包裹：

```tsx
<HistoryPagingProvider
  resourceId={resourceId}
  threadId={threadId}
  initialPage={initialPage}
>
  <div className="h-dvh min-w-0 flex-1">
    <Thread />
  </div>
</HistoryPagingProvider>
```

更新 `assistant.test.tsx` 的既有 render 调用，补 `initialPage={{ hasMore: false, nextCursor: null }}`。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm -C apps/web test components/chat/history-paging.test.tsx app/assistant.test.tsx`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/web/components/chat/history-paging.tsx apps/web/components/chat/history-paging.test.tsx apps/web/app/assistant.tsx apps/web/app/assistant.test.tsx
git commit -m "feat(web): prepend older message pages into the runtime"
```

---

### Task 7: 虚拟消息列表与 Thread 接入

**Files:**
- Create: `apps/web/components/assistant-ui/elements/virtual-message-list.tsx`
- Modify: `apps/web/components/assistant-ui/elements/thread.aui.tsx`
- Test: `apps/web/components/assistant-ui/elements/virtual-message-list.test.ts`
- Test: `apps/web/app/assistant.test.tsx`
- Modify: `apps/web/package.json`（依赖）

**Interfaces:**
- Consumes: Task 6 的 `useHistoryPaging()`；Task 1–6 的 `initialPage`；`ThreadPrimitive.MessageByIndex`、`useAuiState`。
- Produces:
  - `VirtualMessageList` 组件，props：`{ scrollElement: HTMLDivElement | null; components: MessagesComponentConfig; hasEarlier: boolean; isLoadingEarlier: boolean; error: string | null; onLoadEarlier: () => void; onRetryEarlier: () => void }`
  - `export function computePrependScrollTop(prev: PrependScrollSnapshot, next: { firstId: string | null; count: number; scrollHeight: number }): number | null`
  - `export type PrependScrollSnapshot = { firstId: string | null; count: number; scrollHeight: number; scrollTop: number }`

`components` 由 `thread.aui.tsx` 传入（`{ Message: ThreadMessage }`），而不是让 `virtual-message-list.tsx` 反向导入 `ThreadMessage`，否则两文件会形成循环依赖。

- [ ] **Step 1: 安装依赖**

Run: `pnpm --filter web add @tanstack/react-virtual`
Expected: `apps/web/package.json` 出现 `@tanstack/react-virtual`。

- [ ] **Step 2: 写滚动补偿纯函数的失败测试**

新建 `virtual-message-list.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { computePrependScrollTop } from './virtual-message-list'

describe('computePrependScrollTop', () => {
  it('keeps the reading position when older messages are prepended', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 2, scrollHeight: 800, scrollTop: 300 },
        { firstId: 'm0', count: 4, scrollHeight: 1200 },
      ),
    ).toBe(700)
  })

  it('does nothing when the first message did not change', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 2, scrollHeight: 800, scrollTop: 300 },
        { firstId: 'm1', count: 3, scrollHeight: 900 },
      ),
    ).toBeNull()
  })

  it('does nothing when messages were only removed', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 3, scrollHeight: 900, scrollTop: 300 },
        { firstId: 'm1', count: 2, scrollHeight: 800 },
      ),
    ).toBeNull()
  })
})
```

- [ ] **Step 3: 运行纯函数测试确认失败**

Run: `pnpm -C apps/web test components/assistant-ui/elements/virtual-message-list.test.ts`
Expected: FAIL — 模块不存在。

- [ ] **Step 4: 实现 `virtual-message-list.tsx` 与 `computePrependScrollTop`**

实现规则：

```ts
export function computePrependScrollTop(
  prev: PrependScrollSnapshot,
  next: { firstId: string | null; count: number; scrollHeight: number },
): number | null {
  if (next.count <= prev.count) return null
  if (next.firstId === prev.firstId) return null
  return prev.scrollTop + (next.scrollHeight - prev.scrollHeight)
}
```

组件主体（`components` 由 props 传入）：

- `const count = useAuiState(state => state.thread.messages.length)`。
- `const firstId = useAuiState(state => state.thread.messages[0]?.id ?? null)`。
- `useVirtualizer({ count, getScrollElement: () => scrollElement, estimateSize: () => 160, overscan: 6 })`。
- 虚拟容器 `style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}`，每个虚拟项按设计文档第 6 节结构渲染，仅当 `item.index < count` 时渲染，内部用 `<ThreadPrimitive.MessageByIndex index={item.index} components={components} />`，最后一项不加 `pb-6`。
- 顶部状态行（在虚拟容器之前，固定 `min-h-6` 行高）：`isLoadingEarlier` 显示 `role="status"` 的 `Loading earlier messages…`；`error` 显示错误文本与 `Retry` 按钮（`onRetryEarlier`）。
- 滚动监听：`scrollElement.addEventListener('scroll', handler, { passive: true })`，`scrollTop < 200 && hasEarlier && !isLoadingEarlier` 时 `onLoadEarlier()`。
- 不足一屏补页：effect 中 `hasEarlier && !isLoadingEarlier && virtualizer.range.endIndex >= count - 1 && virtualizer.getTotalSize() <= scrollElement.clientHeight + 200` 时 `onLoadEarlier()`。
- 初始定位：`scrollElement` 与 `count > 0` 就绪后 `virtualizer.scrollToIndex(count - 1, { align: 'end' })`，用 `didInitialAlignRef` 只执行一次。
- prepend 补偿：`useLayoutEffect` 用 `prevSnapshotRef` 与当前 `{ firstId, count, scrollHeight: scrollElement.scrollHeight }` 调 `computePrependScrollTop`，非 null 时赋给 `scrollElement.scrollTop`；随后写入新快照。
- 二次校正：补偿成功后设置 `pendingCorrectionRef = true`，下一个 layout effect 中若 `scrollElement.scrollHeight` 与补偿时记录的值相差超过 8px，按相同差值再补一次后清空标记，否则直接清空标记。

- [ ] **Step 5: 改造 `thread.aui.tsx`**

- `const ThreadMessage: FC = ...`保持不导出（作为 `components` 传入虚拟列表，避免循环依赖）。
- `ThreadRoot` 内新增 `const [viewport, setViewport] = useState<HTMLDivElement | null>(null)` 与 `const paging = useHistoryPaging()`。
- `ThreadPrimitive.Viewport` 增加 `ref={setViewport}`、`turnAnchor="bottom"`、`scrollToBottomOnInitialize={false}`、`scrollToBottomOnThreadSwitch={false}`。若 `tsc` 报 ref 类型错误，按设计文档第 7 节的局部类型断言处理。
- 删除 `ThreadLoadEarlier` 组件、`<ThreadLoadEarlier />` 及其 `useLayoutEffect/nextFocusable` 辅助代码（只被它使用）。
- 把 `<ThreadPrimitive.Messages>...</ThreadPrimitive.Messages>` 替换为：

```tsx
<VirtualMessageList
  scrollElement={viewport}
  components={{ Message: ThreadMessage }}
  hasEarlier={paging.hasEarlier}
  isLoadingEarlier={paging.isLoadingEarlier}
  error={paging.error}
  onLoadEarlier={paging.loadEarlier}
  onRetryEarlier={paging.retryEarlier}
/>
```

`MessageByIndex` 的 memo 比较器逐字段比较 components，因此每次渲染新建对象不会造成额外重渲染。

- [ ] **Step 6: 更新 `assistant.test.tsx` 并补虚拟列表测试**

在文件顶部新增（mock 可通过 `virtualLimit` / `virtualTotalSize` 变量调节；测试文件同时从 `@testing-library/react` 导入 `fireEvent`）：

```tsx
const virtualOptions = vi.hoisted(() => ({
  limit: null as number | null,
  totalSize: null as number | null,
  hiddenIndex: null as number | null,
}))

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => {
    const size = virtualOptions.limit ?? count
    const indices = Array.from({ length: size }, (_, index) => index).filter(
      index => index !== virtualOptions.hiddenIndex,
    )
    return {
      getVirtualItems: () =>
        indices.map(index => ({ index, key: index, start: index * 160, size: 160 })),
      getTotalSize: () => virtualOptions.totalSize ?? count * 160,
      measureElement: () => {},
      scrollToIndex: () => {},
      range: { startIndex: 0, endIndex: Math.max(size - 1, 0) },
    }
  },
}))

const apiMocks = vi.hoisted(() => ({ getConversationMessages: vi.fn() }))
vi.mock('@/lib/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...apiMocks,
}))
```

每个用例开始前重置 `virtualOptions`（`beforeEach`），避免互相污染。

新增用例：

1. `renders only the messages the virtualizer asks for`：用 `virtualOptions.hiddenIndex = 1` 让第二条消息不进入虚拟项，断言它不在文档中。
2. `loads an older page when scrolled to the top`：render 时传 `initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:00.000Z' }}`，`apiMocks.getConversationMessages.mockResolvedValue({ messages: [{ id: 'older', role: 'user', parts: [{ type: 'text', text: 'Older question' }] }], hasMore: false, nextCursor: null })`；取 `document.querySelector('[data-slot="aui_thread-viewport"]')`，`fireEvent.scroll(viewport, { target: { scrollTop: 0 } })`，断言 `getConversationMessages` 被调用一次且参数带 `{ limit: 50, before: '2026-01-01T00:00:00.000Z' }`，随后 `screen.findByText('Older question')` 出现且原有消息文本只出现一次。
3. `loads more when the content does not fill the viewport`：`virtualOptions.totalSize = 100`、`initialPage.hasMore = true`，render 后无需滚动即断言 `getConversationMessages` 被调用一次；随后把 mock 改为 `hasMore: false`，再次 render 时不得重复请求。
4. `ignores virtual items beyond the message count`：`virtualOptions.limit = 2` 且 `hiddenIndex = null`（count 为 1 时返回 2 个索引），渲染不抛错。

- [ ] **Step 7: 运行前端测试确认通过**

Run: `pnpm -C apps/web test`
Expected: PASS（全部文件）。

- [ ] **Step 8: 全量验证**

Run: `pnpm -C apps/agent test && pnpm -C apps/web test && pnpm -C apps/web typecheck && pnpm -C apps/web lint`
Expected: 全部通过。

- [ ] **Step 9: 提交**

```bash
git add apps/web/package.json apps/web/components/assistant-ui/elements/virtual-message-list.tsx apps/web/components/assistant-ui/elements/virtual-message-list.test.ts apps/web/components/assistant-ui/elements/thread.aui.tsx apps/web/app/assistant.test.tsx pnpm-lock.yaml
git commit -m "feat(web): virtualize the conversation message list"
```

---

## 手动验证清单

- 打开一个超过 200 条消息的会话：首屏快速出现最近 50 条，滚动条长度约为 50 条。
- 向上滚动到顶部：出现加载状态，加载完成后阅读位置不跳动，可继续向上。
- 消息不足一屏且还有更早历史：自动补页，填满后停止。
- 发送消息：自动滚到底部，流式输出正常，期间不触发历史加载。
- 网络失败（断网后上滚）：顶部出现错误与 `Retry`，恢复网络后重试成功，已加载消息不丢失。
- 切换会话、删除会话：消息与标题正确，不残留上一个会话的历史页。

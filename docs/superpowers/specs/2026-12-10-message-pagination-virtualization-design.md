# 会话消息历史分页 + 虚拟列表设计

日期：2026-12-10

## 意图与动机

当前会话消息是「一次全量加载 + 全量渲染」：后端 `recall({ perPage: false })` 返回整个 thread，前端把全部消息交给 `useChatRuntime`，`ThreadPrimitive.Messages` 一次性渲染所有消息。长会话（数百条消息，含代码块、表格、KaTeX、Mermaid）首次进入或切换会话时会有一次 O(n) 的 markdown 解析与 React 渲染，造成明显卡顿；`content-visibility` 只能减少绘制，无法降低主线程开销。

本次要做两件事：

1. **历史分页**：首次只加载最近一页消息，向上滚动时按游标加载更早的页。
2. **虚拟列表**：用 `@tanstack/react-virtual` 只渲染视口附近的消息。

## 目标

- 首屏只请求并渲染最近 50 条消息，长会话首屏耗时不随总消息数线性增长。
- 滚动到顶部附近自动加载更早一页，加载后滚动位置保持（视觉不跳动）。
- 现有消息渲染（user/assistant、工具调用、reasoning、Markdown、action bar）保持视觉与交互不变。
- 发送消息、流式输出、切换会话、删除会话的现有行为不变。

## 非目标

- 不拆分单条超长消息（消息级虚拟化，不按 part 行虚拟化）。
- 不改动聊天流式传输协议（`/chat` 与 `AssistantChatTransport` 不动）。
- 不做会话列表（thread sidebar）的虚拟化或分页。
- 不改动 agent 的 memory 配置（`lastMessages: 20` 等）。

## 约束与现状

- `@assistant-ui/react` 0.15 + `@assistant-ui/ai-sdk` 0.0.20 + `ai` 7。
- assistant-ui 的虚拟化支持有两组 API：稳定的 `ThreadPrimitive.MessageByIndex`（按索引渲染单条消息，未标 deprecated）配合 `useAuiState(s => s.thread.messages.length)`；以及实验性的 `unstable_useThreadMessageIds()` + `ThreadPrimitive.Unstable_MessageById`（按消息 id 渲染，源码标注 "Experimental since 2026-06-23. Not scheduled for removal."）。本设计采用稳定组合。
- `useChatRuntime` **没有**实现 `loadEarlier`（`@assistant-ui/ai-sdk` 未实现 `hasEarlier`），因此 assistant-ui 自带的 `ThreadPrimitive.LoadEarlier` 在当前 runtime 下永远不会出现，本设计不复用它。
- `@assistant-ui/ai-sdk` 暴露 `useAISDKChat()`，可拿到 AI SDK `useChat` 的 helpers，其中含 `setMessages`，用于把更早一页 prepend 进 runtime。
- Mastra `Memory.recall` 直接委托 storage 的 `listMessages`，支持 `perPage` / `page` / `orderBy: { field: 'createdAt', direction }` / `filter.dateRange`（含 `endExclusive`）/ `includeTotal`，并返回 `hasMore`；`hasMore` 在 `includeTotal: false` 时由多取一行推导。
- Mastra 存储（LibSQL）在 `recall` 时会过滤 `role === 'system'` 的消息，`hasMore` 基于未过滤的结果计算。
- 当前 thread 使用 `turnAnchor="top"`；本次改为 `"bottom"`（用户已确认），与虚拟列表和自动滚动兼容性最好。
- 前端测试环境是 jsdom，没有真实布局；虚拟化行为需在测试中打桩，真实滚动体验靠浏览器手动验证。

## 方案对比

### 方案 A：消息级虚拟化（选定）

`ThreadPrimitive.MessageByIndex` + `useAuiState(s => s.thread.messages.length)` + `@tanstack/react-virtual`，每个虚拟项是一条完整消息；保留现有 `ThreadMessage` 组件树不动，只替换列表容器。分页用游标 + `useAISDKChat().setMessages` prepend。

- 优点：渲染逻辑零改动，视觉回归风险最低；不依赖实验 API；流式期间列表容器零重渲染。
- 缺点：单条超长消息无法分片虚拟化；prepend 时可见消息按位置重新渲染一次（低频）。

### 方案 B：行级虚拟化（未选）

`createThreadRowsSelector` + `ThreadPrimitive.Row`，一条 assistant 消息会被拆成多个 part 行，可对超长单条消息分片虚拟化。但需要重写 `AssistantMessage` 的容器结构，把 action bar、turn footer 重新挂到 row 上，视觉回归风险高，且本次需求不要求单条消息分片。

### 方案 C：只做分页 + 懒渲染（未选）

不引入 `react-virtual`，仅做游标分页并保留 `content-visibility`，用 IntersectionObserver 懒挂载 Markdown。改动最小，但用户明确要求引入 `@tanstack/react-virtual`。

## 详细设计

### 1. 后端 API

`GET /conversations/:threadId/messages?resourceId=...&limit=50&before=<ISO8601>`

查询参数：

- `resourceId`：必填（沿用 `resourceIdSchema`）。
- `limit`：可选，1–200 的整数，默认 50。
- `before`：可选，ISO 时间字符串；返回 `createdAt < before` 的消息。

响应：

```ts
type ConversationMessagesPage = {
  messages: UIMessage[]   // 按时间升序（最旧 -> 最新）
  hasMore: boolean        // 是否还有更早一页
  nextCursor: string | null // 本页最旧消息的 createdAt（ISO），无更早页时为 null
}
```

校验失败统一抛 `ConversationValidationError`，由现有 `errorResponse` 转 400。

### 2. `ConversationService.messages`

```ts
messages(
  resourceId: string,
  threadId: string,
  options: { limit?: number; before?: Date } = {},
): Promise<ConversationMessagesPage>
```

实现要点：

1. `await this.ownedThread(resourceId, threadId)` 保持不变。
2. `limit = options.limit ?? 50`。
3. 调用 `recall`：

```ts
const result = await this.memory.recall({
  threadId,
  perPage: limit,
  page: 0,
  orderBy: { field: 'createdAt', direction: 'DESC' },
  ...(options.before
    ? { filter: { dateRange: { end: options.before, endExclusive: true } } }
    : {}),
  includeTotal: false,
})
```

4. 把 `result.messages`（DESC，最新在前）`reverse()` 成 ASC 后再 `toAISdkMessages(ordered, { version: 'v7' })`。
5. `nextCursor = result.hasMore && ordered[0] ? ordered[0].createdAt.toISOString() : null`（`ordered[0]` 是转换前的最旧 `MastraDBMessage`，`createdAt` 是 `Date`）。

`ConversationMemory.recall` 的窄接口类型需同步扩展，允许上述新参数并返回 `hasMore`：

```ts
recall(args: {
  threadId: string
  perPage?: number | false
  page?: number
  orderBy?: { field: 'createdAt'; direction: 'ASC' | 'DESC' }
  filter?: { dateRange?: { end?: Date; endExclusive?: boolean } }
  includeTotal?: boolean
}): Promise<{ messages: MastraDBMessage[]; hasMore: boolean }>
```

`list` 使用的 `listThreads` 不变。

### 3. 前端 API 层

`apps/web/lib/api.ts`：

```ts
export type ConversationMessagesPage = {
  messages: UIMessage[]
  hasMore: boolean
  nextCursor: string | null
}

export type ConversationMessagesOptions = {
  limit?: number
  before?: string
}

export async function getConversationMessages(
  resourceId: string,
  threadId: string,
  options: ConversationMessagesOptions = {},
  fetchImpl?: typeof fetch,
): Promise<ConversationMessagesPage>
```

请求路径：`/conversations/:threadId/messages?resourceId=...&limit=...&before=...`，未传的可选参数不拼进 query。

调用点同步更新：`conversation-workspace.tsx`（3 处）与 `lib/api.test.ts`（第 3 参改为 options，`fetchImpl` 后移）。

### 4. ConversationWorkspace 数据层

- 新增 `const [page, setPage] = useState<ConversationMessagesPage>({ messages: [], hasMore: false, nextCursor: null })`，与现有 `messages` 合并为一个 page 对象，避免两个 state 不同步。
- 首次加载、`handleSelect`、`handleDelete` 都改用 `getConversationMessages(resourceId, id, { limit: PAGE_SIZE })`（`PAGE_SIZE = 50`，定义在 `lib/api.ts` 或 workspace 内）。
- `selectConversation(conversation, page)` 签名改为接收整页。
- 新增 `initialPage` 传给 `Assistant`。

`AssistantProps` 变为：

```ts
export type AssistantProps = {
  resourceId: string
  threadId: string
  initialMessages: UIMessage[]
  initialPage: { hasMore: boolean; nextCursor: string | null }
  onFinish?: NonNullable<ChatInit<UIMessage>['onFinish']>
  onRuntimeReady?: (runtime: AssistantRuntime) => void
}
```

`ConversationWorkspace` 的 `pending` 逻辑不变；消息加载失败仍走现有 `setError`。

### 5. Assistant 内的分页状态

`useChatRuntime` 必须在 `AssistantRuntimeProvider` 外层调用，而 `useAISDKChat()` 必须在 Provider 内部调用。因此在 `Assistant` 内新增一个内部组件 `HistoryPagingProvider`，放在 `AssistantRuntimeProvider` 里面、包裹 `Thread`：

```tsx
<AssistantRuntimeProvider runtime={runtime}>
  <HistoryPagingProvider
    resourceId={resourceId}
    threadId={threadId}
    initialPage={initialPage}
  >
    <div className="h-dvh min-w-0 flex-1">
      <Thread />
    </div>
  </HistoryPagingProvider>
</AssistantRuntimeProvider>
```

`HistoryPagingProvider` 职责：

```ts
type HistoryPagingContextValue = {
  hasEarlier: boolean
  isLoadingEarlier: boolean
  error: string | null
  loadEarlier: () => void
  reloadEarlier: () => void
}
```

- 初始 `hasEarlier = initialPage.hasMore`，`cursor = initialPage.nextCursor`。
- `loadEarlier()`：
  - 若 `!hasEarlier || isLoadingEarlier || !cursor` 直接返回。
  - 若 `useAuiState(s => s.thread.isRunning)` 为 true 则返回（避免与流式输出冲突）。
  - `setIsLoadingEarlier(true)`；`getConversationMessages(resourceId, threadId, { limit: PAGE_SIZE, before: cursor })`。
  - 成功后用 `useAISDKChat()!.setMessages(current => [...dedupeOlder, ...current])` prepend，按 id 去重（`current` 中已存在的 id 不重复插入）。
  - 更新 `cursor = page.nextCursor`、`hasEarlier = page.hasMore`。
  - 失败时 `setError(message)`，不清空已有消息；`reloadEarlier` 只是清空 error 后再次调用 `loadEarlier`，并保留同一 cursor。
- 组件卸载后不再 setState（`mountedRef`）。
- 降级路径：若实测 `setMessages` 的 prepend 无法被 assistant-ui 的 message repository 正确承接（branch 树重建导致消息丢失/重复），则改为 `useChatRuntime({ messages })` 的 `id` 加页码后缀强制重建 runtime 并传入合并后的消息；这会丢失 composer 草稿与滚动位置，只作为兜底，且需在计划中作为可验证的备选步骤。先按 `setMessages` 实现并在集成测试中验证。

分页状态放在 Assistant 内部而不是 Workspace，因为 `key={selectedId}` 会在切换会话时重建 Assistant，而 Workspace 持有的 `initialMessages` 无需随 runtime 内部消息增长而更新。

### 6. 虚拟消息列表

新增 `apps/web/components/assistant-ui/elements/virtual-message-list.tsx`：

```tsx
const MESSAGE_COMPONENTS = { Message: ThreadMessage } // 模块级常量，保持引用稳定
```

（`ThreadMessage` 从 `thread.aui.tsx` 导出，逻辑不变。）

Props：

```ts
type VirtualMessageListProps = {
  scrollElement: HTMLDivElement | null
  hasEarlier: boolean
  isLoadingEarlier: boolean
  error: string | null
  onLoadEarlier: () => void
  onRetryEarlier: () => void
}
```

实现：

- 列表层订阅两个标量 selector（都是公开 state）：
  - `const count = useAuiState(s => s.thread.messages.length)`
  - `const firstId = useAuiState(s => s.thread.messages[0]?.id)`
- `useVirtualizer({ count, getScrollElement: () => scrollElement, estimateSize: () => 160, overscan: 6 })`（key 用默认的位置索引）。
- 容器：`<div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }} data-slot="aui_virtual-messages">`。
- 每个虚拟项（仅当 `item.index < count` 时渲染，避免删除消息那一帧的索引越界）：

```tsx
<div
  key={item.index}
  data-index={item.index}
  ref={virtualizer.measureElement}
  style={{
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    transform: `translateY(${item.start}px)`,
  }}
>
  <div className={item.index === count - 1 ? '' : 'pb-6'}>
    <ThreadPrimitive.MessageByIndex index={item.index} components={MESSAGE_COMPONENTS} />
  </div>
</div>
```

`pb-6` 替代原 `gap-y-6` 的 24px 间距；最后一项不留多余间距。

流式 token 只更新消息内部 state，`count` 与 `firstId` 不变，虚拟列表容器在流式期间不重渲染；prepend 时 `count` 与 `firstId` 同时变化，可见项按位置重新渲染一次，属于低频操作。

- 顶部触发：监听 `scrollElement` 的 `scroll`（passive），`scrollTop < 200 && hasEarlier && !isLoadingEarlier` 时调用 `onLoadEarlier()`。
- 内容不足一屏：`useEffect` 中若 `hasEarlier && !isLoadingEarlier` 且 virtualizer 的 `range.endIndex >= count - 1` 且 `virtualizer.getTotalSize() <= scrollElement.clientHeight + 200`，再触发一次 `onLoadEarlier()`（每次加载后会重新判断，直到填满或没有更早页）。
- 顶部状态行渲染在虚拟容器之前（固定元素，不参与虚拟化）：
  - `isLoadingEarlier`：`Loading earlier messages…`（`role="status"`）。
  - `error`：错误文本 + `Retry` 按钮（调用 `onRetryEarlier`）。

### 7. Thread 结构调整

`thread.aui.tsx` 的 `ThreadRoot`：

- `ThreadPrimitive.Viewport` 由 `turnAnchor="top"` 改为 `turnAnchor="bottom"`。
- 关闭 `scrollToBottomOnInitialize` 与 `scrollToBottomOnThreadSwitch`（虚拟列表自己负责首次定位，避免与 assistant-ui 的初始化滚动互相打架）；`scrollToBottomOnRunStart` 保留默认 `true`（发送消息时滚到底部）；`autoScroll` 保留默认值。
- 用 callback ref 获取 viewport DOM：

```tsx
const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
<ThreadPrimitive.Viewport ref={setViewport} turnAnchor="bottom" ... >
```

`ThreadPrimitive.Viewport` 的实现是 `forwardRef`，但 d.ts 的 props 用 `ComponentPropsWithoutRef`，不含 `ref` 类型。若 `tsc` 报错，用局部类型断言：

```ts
const Viewport = ThreadPrimitive.Viewport as ComponentType<
  ComponentProps<typeof ThreadPrimitive.Viewport> & { ref?: Ref<HTMLDivElement> }
>
```

- `<ThreadPrimitive.Messages>` 替换为 `<VirtualMessageList ... />`，分页状态从 `HistoryPagingContext` 读取。
- 删除 `ThreadLoadEarlier` 组件及其渲染（当前 runtime 下本就不会出现，避免死代码）。
- `ThreadPrimitive.ViewportFooter`（sticky composer）位置不变，虚拟容器总高度 + footer 构成 viewport 的滚动内容。

### 8. 滚动位置保持与初始定位

- **初始定位**：`scrollElement` 首次就绪后，执行一次 `virtualizer.scrollToIndex(count - 1, { align: 'end' })`；在随后第一次动态测量完成后再次校正一次（用 `didInitialAlignRef` 保证只做两次，不干扰用户后续滚动）。`turnAnchor="bottom"` 下这与「打开会话看到最新消息」一致。
- **prepend 保持**：用 ref 记录上一次渲染的 `firstId`、`count`、`scrollHeight`、`scrollTop`。`useLayoutEffect` 中若 `count > prev.count && firstId !== prev.firstId`（首项变化 = 往前追加），则 `scrollElement.scrollTop = prev.scrollTop + (scrollElement.scrollHeight - prev.scrollHeight)`。这保证加载更早消息后当前阅读位置不动。
- **二次校正**：prepend 后新插入的项使用 `estimateSize` 估算高度，动态测量完成后总高度会变化。补偿后的下一个 layout effect 中，如果 `|scrollHeight 变化| > 8px` 且本次变化由 prepend 触发（用一个只消费一次的标记），再按相同公式补偿一次，之后不再干预。
- 用户自己滚动、流式消息增长（首项不变）不触发补偿。
- 顶部加载状态行放在虚拟容器外、保持固定行高（加载中/错误行高度固定），出现与消失不做额外滚动补偿，避免与 prepend 补偿叠加。

### 9. 错误与边界

- 无更早消息：`hasMore=false`，不渲染加载状态行，不监听触发（仍保留监听但条件短路）。
- 加载失败：顶部显示错误与重试，已有消息保持可读；重试复用同一 cursor。
- 并发保护：`isLoadingEarlier` 期间忽略重复触发；`thread.isRunning` 时跳过。
- 去重：prepend 前按 `id` 过滤已存在于当前 runtime 的消息。
- 空会话：`messages=[]`、`hasMore=false`，虚拟列表 count=0 时不渲染任何项，Welcome/composer 行为不变。

## 已知限制

- 单条超长消息仍整体渲染与解析（消息级虚拟化不拆分消息内部）。
- 虚拟项按位置（index）渲染：prepend 后可见消息会重新渲染一次（低频）；消息删除的瞬间由 `item.index < count` 过滤兜底，避免 `MessageByIndex` 索引越界。
- 未采用 `unstable_useThreadMessageIds` + `Unstable_MessageById`：那组 API 能在 prepend 时保持可见项不重渲染，但被标注为实验性，本项目优先使用稳定 API。
- 游标使用 `createdAt` + `endExclusive`：同一毫秒内跨页边界的消息理论上可能丢失。消息由存储逐条写入，概率极低；不做复合游标。
- Mastra 过滤 `system` 消息后 `hasMore` 可能与可见消息数不完全一致，可能导致一次空请求（随后 `hasMore` 变为 false）。

## 测试计划

后端（`apps/agent`）：

- `conversation-service.test.ts`：分页入参（`perPage`、`page: 0`、`orderBy DESC`、`includeTotal: false`）；无 `before` 时不传 `filter`；有 `before` 时传 `dateRange.end` + `endExclusive`；返回顺序为 ASC；`hasMore`/`nextCursor` 计算；无更早页时 `nextCursor=null`。
- `conversation-routes.test.ts`：`limit` 非法（0、201、非数字）返回 400；`before` 非 ISO 返回 400；合法参数透传到 service。
- `conversation-service.integration.test.ts`：用真实 LibSQL 写入超过一页的消息，验证游标翻页无重复、无遗漏、最后一页 `hasMore=false`。

前端（`apps/web`）：

- `lib/api.test.ts`：query 拼装（limit/before 缺省时不出现）、响应解析。
- `conversation-workspace.test.tsx`：首次加载与切换会话调用 `getConversationMessages` 时带 `{ limit: 50 }`；`initialPage` 透传。
- `app/assistant.test.tsx`：现有渲染断言保持；新增「触发加载更早一页后消息被 prepend 且按 id 去重」。测试中用 `vi.mock('@tanstack/react-virtual')` 让虚拟列表渲染全部索引，并用 mock 的 `getConversationMessages`。
- 手动验证：长会话（>200 条）打开、向上滚动加载、加载时无跳动、发送消息后仍滚到底部、切换会话正常。

验证命令：`pnpm -C apps/agent test`、`pnpm -C apps/web test`、`pnpm -C apps/web typecheck`、`pnpm -C apps/web lint`。

## 文件清单

后端：

- `apps/agent/src/server/conversation-service.ts`：`ConversationMemory.recall` 类型扩展；`messages` 分页实现；新增 `ConversationMessagesPage`。
- `apps/agent/src/server/conversation-routes.ts`：`limit`/`before` 查询校验与透传。
- 对应测试文件。

前端：

- `apps/web/package.json`：新增 `@tanstack/react-virtual`。
- `apps/web/lib/api.ts`：分页类型与 `getConversationMessages` 签名。
- `apps/web/app/assistant.tsx`：`initialPage`、`HistoryPagingProvider`、`useAISDKChat` prepend。
- `apps/web/components/chat/conversation-workspace.tsx`：首次/切换/删除时按页加载并透传 `initialPage`。
- `apps/web/components/assistant-ui/elements/virtual-message-list.tsx`：新增，虚拟列表 + 顶部触发 + 状态行 + 滚动补偿。
- `apps/web/components/assistant-ui/elements/thread.aui.tsx`：导出 `ThreadMessage`；`turnAnchor="bottom"`；viewport ref；替换消息列表；删除 `ThreadLoadEarlier`。
- 对应测试文件。

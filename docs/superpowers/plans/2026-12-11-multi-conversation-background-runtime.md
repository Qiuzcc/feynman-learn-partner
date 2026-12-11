# 多会话后台运行实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans（Inline Execution）to implement this plan task-by-task。除非用户当次明确要求，不使用 subagent-driven-development 或 worktree。Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 让每个会话拥有独立且不随路由卸载的 runtime，支持多个会话后台生成，并限制最多 3 个会话同时运行。

**Architecture:** `ConversationsProvider` 管理按稳定 runtime key 组织的注册表；`ChatRuntimeHost` 在应用级持续挂载各个隐藏的 `ConversationRuntimeSlot`，只保留当前选中或正在运行的 runtime。可见 `Assistant` 改为消费 runtime 的视图，路由切换不再创建或销毁 runtime。

**Tech Stack:** React 19、TypeScript、TanStack Router、Assistant UI、AI SDK、Tailwind CSS 4、Vitest、Testing Library、pnpm workspace。

**Spec:** `docs/superpowers/specs/2026-12-11-multi-conversation-background-runtime-design.md`

## Global Constraints

- 切到知识库、设置或其他会话时，不停止其他正在运行的会话。
- `MAX_CONCURRENT_RUNS = 3`；第 4 个生成请求必须被阻止，已有会话不受影响。
- 运行席位包含发送预留和实际 running 状态，完成、失败、停止、删除时必须释放。
- 每个草稿实例使用独立稳定 runtime key；晋升正式 ID 后保留原 key 和 runtime。
- 只保留“当前选中会话 + 运行中会话”的 runtime；后台完成后回收。
- 运行状态只在侧栏展示，图标位于会话标题文案左侧。
- 动态图标使用三根纵向呼吸条，周期约 1.25 秒，并尊重 `prefers-reduced-motion`。
- 对话区标题栏、消息区域和全局导航不展示运行图标或后台运行提示文案。
- 不修改 chat API、transport 请求协议或服务端生成语义。
- 不引入依赖、导航 registry、通用 Schema 或额外抽象层。
- 每个 Task 完成后单独 commit；commit 前必须通过该 Task 的验证命令。
- 使用 Inline Execution，不创建 worktree，不使用 subagent-driven-development。

## Review Focus

- 快速连续发送不能绕过 3 个并发上限；Task 5 验证发送入口的原子预留和网络请求阻止。
- 草稿晋升后再次新建不能覆盖原 runtime；Task 3验证草稿 key 唯一、晋升保留 runtime、新草稿使用新 key。
- 后台完成与当前会话切换同一帧发生时不能错误回收活跃 runtime；Task 1 和 Task 3 验证按最新 active key 判断保留。
- 删除后台运行会话只能停止目标 runtime；Task 3 验证其他会话继续 running 且不被取消。
- 侧栏动态图标不能改变会话按钮 accessible name，也不能与 rename/delete 重叠；Task 6 验证图标位置、可访问名称和行操作。

---

### Task 1: 建立按会话隔离的 Runtime 注册表

**Files:**
- Create: `apps/web/src/features/chat/chat-runtime-registry.ts`
- Test: `apps/web/src/features/chat/chat-runtime-registry.test.ts`
- Modify: `apps/web/src/features/chat/conversations-provider.tsx`
- Test: `apps/web/src/features/chat/conversations-provider.test.tsx`

**Interfaces:**
- Consumes: `AssistantRuntime`、`UIMessage`、`HistoryPage`。
- Produces:

```ts
export const MAX_CONCURRENT_RUNS = 3
export const RUN_LIMIT_MESSAGE =
  '已有 3 个会话正在生成，请先停止其中一个会话后再发送。'

export type ChatRuntimeRecord = {
  runtimeKey: string
  threadId: string
  runtime: AssistantRuntime | null
  isRunning: boolean
  initialMessages: UIMessage[]
  initialPage: HistoryPage
}

export type ChatRuntimeRegistry = {
  records: ChatRuntimeRecord[]
  activeRuntimeKey: string | null
  runningRuntimeKeys: string[]
  runningThreadIds: string[]
  runningCount: number
  canStartRun: boolean
  activateRuntime: (record: ChatRuntimeRecord) => void
  setActiveRuntimeKey: (runtimeKey: string) => void
  attachRuntime: (runtimeKey: string, runtime: AssistantRuntime) => void
  updateRuntimeRunning: (runtimeKey: string, isRunning: boolean) => void
  updateRuntimeThread: (runtimeKey: string, threadId: string) => void
  detachRuntime: (runtimeKey: string) => void
  detachAll: () => void
  tryReserveRun: (runtimeKey: string, threadId: string) => boolean
  releaseRun: (runtimeKey: string) => void
}
```

- `ConversationsContextValue` 新增上述注册表字段和方法，但暂时保留旧 `registerRuntime`，避免本任务破坏现有 ChatPage。
- 新增 `markThreadDirty(threadId: string): void`，内部使用 `Set<string>` 记录 dirty 线程；旧 `dirtyRef` 暂时保留。

- [x] **Step 1: 写注册表失败测试**

覆盖以下行为：

1. `activateRuntime` 添加记录并设置 active key；同一 key 再次激活时保留已存在的 runtime 和 running 状态。
2. active runtime 停止后仍保留；非 active 且非 running 的 runtime 自动移除。
3. `tryReserveRun` 最多接受 3 个不同 key；第 4 个返回 `false`。
4. 同一 key 重复预留返回 `true` 且不重复计数。
5. `updateRuntimeRunning(key, true)` 将预留转换为 running，计数不变。
6. `releaseRun` 释放预留；`updateRuntimeRunning(key, false)` 释放 running。
7. `runningThreadIds` 合并预留和 running 记录，并按线程去重。
8. `updateRuntimeThread` 只更新 threadId，不更换 runtimeKey 或 runtime；如果该 key 已有发送预留，同步更新预留的 threadId。
9. `detachAll` 取消所有 running runtime 并清空记录。

- [x] **Step 2: 运行测试并确认因模块不存在而失败**

Run: `pnpm --filter web test chat-runtime-registry`

Expected: FAIL，原因是无法解析 `./chat-runtime-registry`。

- [x] **Step 3: 实现 `useChatRuntimeRegistry()`**

在 `chat-runtime-registry.ts` 实现 hook：

- 使用 state 保存渲染快照，使用 ref 保证同一事件循环内的原子预留和回收。
- `runningRuntimeKeys` 为预留 key 与 `isRunning=true` 记录 key 的并集。
- `canStartRun` 等于 `runningCount < MAX_CONCURRENT_RUNS`。
- 非 active runtime 变为非 running 且无预留时立即移除。
- `attachRuntime` 读取 `runtime.thread.getState().isRunning` 初始化状态。
- `updateRuntimeThread` 同步更新记录和发送预留中的 threadId，保证草稿晋升后侧栏运行状态立即关联正式会话。
- 所有公开方法使用 `useCallback` 保持稳定身份，返回对象使用 `useMemo`。

在 `ConversationsProvider` 中调用该 hook，并把结果暴露到 Context；不改变现有会话选择逻辑。

- [x] **Step 4: 运行注册表与 Provider 回归**

Run: `pnpm --filter web test chat-runtime-registry conversations-provider && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 新测试 PASS，现有 Provider 测试 PASS，typecheck 通过，lint 0 errors。

- [x] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/chat-runtime-registry.ts apps/web/src/features/chat/chat-runtime-registry.test.ts apps/web/src/features/chat/conversations-provider.tsx apps/web/src/features/chat/conversations-provider.test.tsx
git commit -m "feat(chat): 建立多会话 runtime 注册表"
```

---

### Task 2: 新增持久 Runtime Host 与隐藏 Slot

**Files:**
- Create: `apps/web/src/features/chat/chat-runtime-host.tsx`
- Create: `apps/web/src/features/chat/conversation-runtime-slot.tsx`
- Test: `apps/web/src/features/chat/chat-runtime-host.test.tsx`
- Test: `apps/web/src/features/chat/conversation-runtime-slot.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `ChatRuntimeRecord`、`ChatRuntimeRegistry` Context 字段，以及现有 `autoTitle`、`ensureDraftThread`、`markThreadDirty`。
- Produces:

```ts
type ChatRuntimeHostProps = Record<string, never>

type ConversationRuntimeSlotProps = {
  runtimeKey: string
  threadId: string
  initialMessages: UIMessage[]
  initialPage: HistoryPage
}
```

- `ChatRuntimeHost` 无 props，渲染 `activeRuntimeKey` 或 `runningRuntimeKeys` 对应的 slots。
- `ConversationRuntimeSlot` 返回 `null`，但始终创建并持有 runtime。

- [x] **Step 1: 写 Host 失败测试**

使用 `ConversationsProvider` 和测试 Probe 注入注册表记录，覆盖：

1. active runtime 渲染一个 slot。
2. 非 active 但 running 的 runtime 仍渲染 slot。
3. 非 active 且非 running 的 runtime 不渲染 slot。
4. 已预留但尚未 running 的 runtime 仍渲染 slot。

断言隐藏容器中不存在可见聊天 UI，只存在 slot 的测试标记。

- [x] **Step 2: 写 Slot 失败测试**

Mock `@assistant-ui/ai-sdk` 的 `useChatRuntime` 和 `createChatTransport`，覆盖：

1. mount 后调用 `attachRuntime(runtimeKey, runtime)`。
2. runtime 状态从 false 变为 true 时调用 `updateRuntimeRunning`。
3. 消息数量增加时调用 `markThreadDirty(threadId)`。
4. unmount 时取消订阅并调用 `detachRuntime(runtimeKey)`。
5. `onFinish` 使用解析后的真实 threadId 调用 `autoTitle`。
6. `onError` 释放该 key 的运行席位。

- [x] **Step 3: 运行测试并确认因组件不存在而失败**

Run: `pnpm --filter web test chat-runtime-host conversation-runtime-slot`

Expected: FAIL，原因是无法解析 `./chat-runtime-host` 或 `./conversation-runtime-slot`。

- [x] **Step 4: 实现 Host 与 Slot**

`ChatRuntimeHost` 从 Context 读取记录，过滤条件为：

```ts
record.runtimeKey === activeRuntimeKey ||
runningRuntimeKeys.includes(record.runtimeKey)
```

`ConversationRuntimeSlot`：

- 使用 `useChatRuntime({ id: runtimeKey, messages, transport, onFinish, onError })`。
- transport 的 `beforeSend` 先调用 `tryReserveRun`，再处理草稿 `ensureDraftThread`。
- 草稿发送成功后更新本地 `resolvedThreadId`；Provider 在 Task 3 负责更新注册表 threadId。
- 订阅 `runtime.thread`，同步 running 和 dirty 状态。
- cleanup 中退订并 `detachRuntime`。

本任务不修改 `AppShell` 或 `ChatPage`。

- [x] **Step 5: 运行聚焦验证**

Run: `pnpm --filter web test chat-runtime-host conversation-runtime-slot chat-runtime-registry && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 全部 PASS，typecheck 通过，lint 0 errors。

- [x] **Step 6: Commit**

```bash
git add apps/web/src/features/chat/chat-runtime-host.tsx apps/web/src/features/chat/conversation-runtime-slot.tsx apps/web/src/features/chat/chat-runtime-host.test.tsx apps/web/src/features/chat/conversation-runtime-slot.test.tsx
git commit -m "feat(chat): 新增持久会话运行时容器"
```

---

### Task 3: 改造会话选择、草稿与删除流程

**Files:**
- Modify: `apps/web/src/features/chat/conversations-provider.tsx`
- Test: `apps/web/src/features/chat/conversations-provider.test.tsx`

**Interfaces:**
- Consumes: Task 1 注册表方法、Task 2 的稳定 runtime key 约定。
- Produces:
  - `select(threadId)` 优先复用注册表中的 runtime，不停止其他会话。
  - `openDraft` 为每个草稿实例生成 `draft:<sequence>` key。
  - `ensureDraftThread` 晋升时保留原 runtimeKey。
  - `remove(threadId)` 只停止并清理目标 runtime。
  - `runTransition` 不再调用全局 `stopAndSettle()`。

- [x] **Step 1: 写新的 Provider 失败测试**

新增或改写以下用例：

1. `switches from A to B without cancelling A`：A running 时选择 B，A 的 `cancelRun` 未调用，B 历史加载。
2. `returns to a running conversation without reloading`：A running 时切到 B 再返回 A，不调用 `getConversationMessages`，active key 回到 A。
3. `reloads a completed background conversation`：A 后台完成后返回 A，重拉最新历史。
4. `keeps a promoted draft runtime and uses a new key for the next draft`：草稿晋升后 key 不变，再次新建得到不同 key。
5. `deletes only the target background runtime`：A、B 都 running，删除 A 只取消 A，B 保持 running。
6. `does not cancel runtimes when opening the knowledge route`：pathname 变为 `/knowledge` 时不调用任何 `cancelRun`。
7. `keeps the active runtime when it stops`：active runtime 完成后仍保留。

- [x] **Step 2: 运行测试并确认失败**

Run: `pnpm --filter web test conversations-provider`

Expected: FAIL，新语义尚未实现。

- [x] **Step 3: 实现 Provider 流程改造**

具体改动：

- `applyConversation(conversation, page, runtimeKey = conversation.id)` 调用 `activateRuntime`，并清除该线程 dirty 标记。
- 初始加载和删除后的下一个会话统一通过 `applyConversation` 创建或激活记录。
- `select` 先按 threadId 查找记录：存在记录时设置 active key、`loadedThreadId`、selected storage 并导航；不存在时才加载历史。
- `runTransition` 保留 pending、错误和串行加载逻辑，删除其中的 `stopAndSettle()`。
- `openDraft` 在当前已是草稿时直接返回；否则递增草稿序号，创建 `draft:<sequence>` 记录并设为 active。
- `ensureDraftThread` 创建正式会话后调用 `updateRuntimeThread(draftKey, created.id)`，不重建记录。
- `stopAndSettle(runtimeKey)` 只取消目标 runtime；`remove` 在删除目标前调用并在清理时 `detachRuntime(targetKey)`。
- Provider unmount 时调用 `detachAll()`。
- dirty 判断从单个 `dirtyRef` 改为 `dirtyThreadIdsRef.has(threadId)`。
- 保留旧 `registerRuntime` 直到 Task 4，避免当前 ChatPage 类型断裂。

- [x] **Step 4: 运行 Provider 与注册表回归**

Run: `pnpm --filter web test conversations-provider chat-runtime-registry && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 全部 PASS，typecheck 通过，lint 0 errors。

- [x] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/conversations-provider.tsx apps/web/src/features/chat/conversations-provider.test.tsx
git commit -m "feat(chat): 支持会话切换时保留后台运行"
```

---

### Task 4: 将 Assistant 改为 runtime 视图并接入持久 Host

**Files:**
- Modify: `apps/web/src/features/chat/assistant.tsx`
- Modify: `apps/web/src/features/chat/chat-page.tsx`
- Modify: `apps/web/src/routes/__root.tsx`
- Test: `apps/web/src/app/app-shell.test.tsx`
- Test: `apps/web/src/features/chat/assistant.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `runtimes`、Task 2 的 `ChatRuntimeHost`、Task 3 的会话选择语义。
- Produces:

```ts
export type AssistantProps = {
  resourceId: string
  threadId: string
  runtime: AssistantRuntime
  initialPage: HistoryPage
  canStartRun: boolean
}
```

- `Assistant` 不再接收 `initialMessages`、`beforeSend`、`onFinish` 或 `onRuntimeReady`。
- `ChatPage` 根据 `loadedThreadId` 从 `runtimes` 查找记录并传入 `record.runtime`。

- [x] **Step 1: 写 Assistant 视图失败测试**

覆盖：

1. 使用传入的 runtime 渲染 `AssistantRuntimeProvider`。
2. 不再调用 `useChatRuntime`。
3. `canStartRun=false` 时向 `Thread` 传递禁用发送状态。
4. `initialPage` 正确传给 `HistoryPagingProvider`。

- [x] **Step 2: 写 AppShell 集成失败测试**

新增：

1. A running → 知识库 → B，A 不取消且 B 可加载。
2. B running → 返回 A，A 的 runtime 身份不变。
3. chat → 知识库 → 设置 → 原会话，侧栏和路由保持共享。
4. 浏览器后退返回 chat 不取消后台 runtime。

更新旧测试：新建会话、切换会话不再断言调用 `cancelRun`。

- [x] **Step 3: 运行测试并确认失败**

Run: `pnpm --filter web test assistant app-shell`

Expected: FAIL，Assistant 接口和持久 Host 尚未接入。

- [x] **Step 4: 实现视图与根布局接线**

- 从 `assistant.tsx` 移除 `useChatRuntime`、transport、`resolvedThreadId` 和 runtime 注册 effect。
- 保留 `AssistantRuntimeProvider`、`HistoryPagingProvider`、`ThreadWithContextUsage`。
- `ChatPage` 删除 `assistantIdentity` 和 `registerRuntime(null)` cleanup。
- `ChatPage` 在 record.runtime 存在时渲染 `Assistant`，否则保持现有 loading 占位。
- `__root.tsx` 在 `AppShell` 前渲染 `<ChatRuntimeHost />`。
- 从 `ConversationsContextValue` 和 Provider 删除旧 `registerRuntime`、`runtimeRef`、`runtimeUnsubscribeRef`。

- [x] **Step 5: 运行集成回归**

Run: `pnpm --filter web test assistant app-shell conversations-provider chat-runtime-host conversation-runtime-slot && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 全部 PASS，typecheck 通过，lint 0 errors。

- [x] **Step 6: Commit**

```bash
git add apps/web/src/features/chat/assistant.tsx apps/web/src/features/chat/chat-page.tsx apps/web/src/routes/__root.tsx apps/web/src/app/app-shell.test.tsx apps/web/src/features/chat/assistant.test.tsx apps/web/src/features/chat/conversations-provider.tsx
git commit -m "refactor(chat): 将聊天页面改为持久 runtime 视图"
```

---

### Task 5: 落地 3 个并发上限与发送保护

**Files:**
- Modify: `apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`
- Modify: `apps/web/src/features/chat/assistant.tsx`
- Test: `apps/web/src/features/chat/conversation-runtime-slot.test.tsx`
- Test: `apps/web/src/features/chat/assistant.test.tsx`
- Test: `apps/web/src/app/app-shell.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `tryReserveRun`、`releaseRun`、`canStartRun`、`RUN_LIMIT_MESSAGE`。
- Produces:

```ts
export type ThreadProps = {
  components?: ThreadComponents | undefined
  autoFocus?: boolean | undefined
  onKnowledgeDocCommand?: (() => void) | undefined
  canSend?: boolean
  sendDisabledReason?: string
}
```

- `Composer` 和欢迎页 suggestions 在 `canSend=false` 时禁用。
- `ConversationRuntimeSlot` 的 transport `beforeSend` 是最终并发保护。

- [x] **Step 1: 写并发失败测试**

覆盖：

1. 前 3 个 key 预留成功，第 4 个 key 失败。
2. 失败时 transport 不调用 fetch，也不调用 `ensureDraftThread`。
3. 同一 key 重复发送不重复占位。
4. 完成、失败、停止后席位释放，第 4 个 key 可以再次预留。
5. `canStartRun=false` 时 Assistant 向 Thread 传递 `canSend=false` 和 `RUN_LIMIT_MESSAGE`。
6. AppShell 集成中达到上限后，当前会话发送控件禁用并显示提示。

- [x] **Step 2: 运行测试并确认失败**

Run: `pnpm --filter web test conversation-runtime-slot assistant app-shell`

Expected: FAIL，并发保护和 UI 尚未接入。

- [x] **Step 3: 实现发送保护与 UI**

- Slot 的 `beforeSend` 首先调用 `tryReserveRun`；失败时抛出 `RUN_LIMIT_MESSAGE`，不继续草稿创建或 transport。
- `onFinish`、`onError` 和 running→false 时释放对应席位。
- `ThreadProps` 增加 `canSend` 和 `sendDisabledReason`，沿 `Thread → ThreadRoot → Composer` 传递。
- `ComposerPrimitive.Input` 和 `ComposerPrimitive.Send` 在 `canSend=false` 时禁用。
- 欢迎页 suggestions 同样禁用，避免绕过发送按钮。
- composer 下方展示 `sendDisabledReason`，文案严格使用 `RUN_LIMIT_MESSAGE`。
- `Assistant` 从 Context 或 props 获取 `canStartRun` 并传给 Thread。

- [x] **Step 4: 运行并发与集成回归**

Run: `pnpm --filter web test conversation-runtime-slot assistant app-shell chat-runtime-registry && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 全部 PASS，typecheck 通过，lint 0 errors。

- [x] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx apps/web/src/features/chat/assistant.tsx apps/web/src/features/chat/conversation-runtime-slot.test.tsx apps/web/src/features/chat/assistant.test.tsx apps/web/src/app/app-shell.test.tsx
git commit -m "feat(chat): 限制同时生成的会话数量"
```

---

### Task 6: 在侧栏标题左侧添加动态运行图标

**Files:**
- Create: `apps/web/src/features/chat/running-indicator.tsx`
- Test: `apps/web/src/features/chat/running-indicator.test.tsx`
- Modify: `apps/web/src/features/chat/conversation-list.tsx`
- Modify: `apps/web/src/app/app-shell.tsx`
- Test: `apps/web/src/features/chat/conversation-list.test.tsx`
- Test: `apps/web/src/app/app-shell.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `runningThreadIds`。
- Produces:

```ts
type RunningIndicatorProps = Record<string, never>

type ConversationListProps = {
  // 现有 props 保持不变
  runningThreadIds?: string[]
}
```

- `RunningIndicator` 渲染 `role="img"`、`aria-label="运行中"` 的三根呼吸条 SVG。
- `AppShell` 将 `runningThreadIds` 传给 `ConversationList`。

- [x] **Step 1: 写图标失败测试**

覆盖：

1. 渲染可访问名称“运行中”。
2. SVG 三根条使用固定呼吸动画 class。
3. 图标自身宽度固定，不包含会话标题文本。

- [x] **Step 2: 写侧栏失败测试**

覆盖：

1. 运行中会话标题左侧显示图标。
2. 后台运行会话即使不是当前选中行也显示图标。
3. 非运行会话不显示图标。
4. 会话按钮 accessible name 仍为 `打开 <title>`，不包含“运行中”。
5. 图标不与右侧 rename/delete 按钮重叠。
6. 运行中会话进入编辑态时，表单和操作按钮仍可正常使用。

- [x] **Step 3: 运行测试并确认失败**

Run: `pnpm --filter web test running-indicator conversation-list app-shell`

Expected: FAIL，组件和侧栏接线尚不存在。

- [x] **Step 4: 实现动态图标与侧栏接线**

- 新建 `RunningIndicator`：16px SVG、三根 `rect`、1.25s `ease-in-out` 循环动画。
- 使用 `motion-reduce:animate-none` 或等价 CSS 尊重减少动态效果。
- `ConversationList` 新增 `runningThreadIds`，默认空数组。
- 图标放在会话标题按钮左侧，作为 role img 的兄弟节点，不进入按钮 accessible name。
- 编辑态保留表单可用性；图标不占据 rename/delete 按钮区域。
- `AppShell` 从 Context 读取并传递 `runningThreadIds`。
- 不在 `ChatPage`、标题栏或消息区域添加运行状态 UI。

- [x] **Step 5: 运行侧栏与集成回归**

Run: `pnpm --filter web test running-indicator conversation-list app-shell && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 全部 PASS，typecheck 通过，lint 0 errors。

- [x] **Step 6: Commit**

```bash
git add apps/web/src/features/chat/running-indicator.tsx apps/web/src/features/chat/running-indicator.test.tsx apps/web/src/features/chat/conversation-list.tsx apps/web/src/app/app-shell.tsx apps/web/src/features/chat/conversation-list.test.tsx apps/web/src/app/app-shell.test.tsx
git commit -m "feat(chat): 在侧栏显示后台运行动态图标"
```

---

### Task 7: 全量验证、手动冒烟与文档收尾

**Files:**
- Modify: `docs/superpowers/plans/2026-12-11-multi-conversation-background-runtime.md`
- Modify: `docs/superpowers/specs/2026-12-11-multi-conversation-background-runtime-design.md`

**Interfaces:**
- Consumes: Task 1–6 的全部功能。
- Produces: 已验证的多会话后台运行实现与完成记录。

- [x] **Step 1: 运行完整 Web 验证链**

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
```

Expected: 四条命令均退出码 0。

- [x] **Step 2: 检查旧引用与依赖边界**

Run: `rg 'registerRuntime|runtimeRef|assistantIdentity|ThreadSidebar|thread-sidebar' apps/web/src`

Expected: 无输出或仅存在无关历史说明；生产代码不再引用旧 runtime 生命周期。

- [x] **Step 3: 手动冒烟**

启动 Web 应用并验证：

1. A 生成中切到知识库，A 继续生成，侧栏图标保持动画。
2. A 生成中切到 B，A 不被取消，B 可独立生成。
3. 返回 A 时 runtime 未重建，流式内容连续。
4. 第 4 个会话发送被阻止并显示上限提示。
5. 任意后台会话完成后图标消失，席位释放。
6. 删除后台运行会话只影响目标会话。
7. 草稿晋升后再次新建不发生 runtime key 冲突。
8. 侧栏图标不与 rename/delete 重叠，标题栏无运行状态文案。
9. 开启减少动态效果后图标停止动画。

- [x] **Step 4: 更新文档与执行记录**

- 将本计划所有 checkbox 标记完成。
- 在实际验证结果处记录命令输出摘要。
- 将设计文档状态从“待评审”更新为“已实施”。
- 未执行的桌面专项检查明确记录“未验证”。

- [x] **Step 5: Commit**

```bash
git add docs/superpowers/plans/2026-12-11-multi-conversation-background-runtime.md docs/superpowers/specs/2026-12-11-multi-conversation-background-runtime-design.md
git commit -m "docs(chat): 记录多会话后台运行验证结果"
```

## 验证记录

- `pnpm --filter web test`：46 个测试文件、337 个测试全部通过。
- `pnpm --filter web typecheck`：通过。
- `pnpm --filter web lint`：0 errors；保留 `markdown-editor.tsx` 与 `virtual-message-list.tsx` 两条既有 warning。
- `pnpm --filter web build`：通过；保留既有大 chunk 提示。
- 旧引用检查：`registerRuntime`、`runtimeRef`、`assistantIdentity`、`ThreadSidebar`、`thread-sidebar` 均无匹配。
- 浏览器冒烟：chat 生成中切到知识库，侧栏运行图标持续存在；返回原会话后 runtime 未重建；生成结束后图标自动消失。
- 桌面端红绿灯与真实多会话并行生成的桌面专项检查：未验证。
- 独立评审修复：草稿创建按 runtimeKey 隔离；running 仅在状态变化时更新；删除取消超时则中止；会话选择使用原子 registry 查询；新增真实 provider/portal 集成测试。

## Final Review Checklist

- [x] `apps/web/src` 中不存在旧 `registerRuntime`、`runtimeRef` 或 `assistantIdentity` 生命周期代码。
- [x] 路由切换和会话切换均不会停止其他 runtime。
- [x] 最多 3 个会话同时生成，预留、running 和释放计数一致。
- [x] 草稿晋升保留 runtime，再次新建使用新 key。
- [x] 后台完成后 runtime 被回收，返回时加载最新历史。
- [x] 删除运行中会话只停止目标 runtime。
- [x] 侧栏标题左侧显示动态图标，对话区不展示运行状态。
- [x] 全量测试、typecheck、lint、build 的实际输出均已核对。
- [x] 手动验证项如实记录，未执行项明确标注。

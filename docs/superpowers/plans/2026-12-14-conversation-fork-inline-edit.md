# 会话 Fork 与最近消息原地编辑实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 实现助手消息 Fork、最近用户消息原地编辑、移除 BranchPicker 与重新生成，并按需重建 Observational Memory。

**架构：** 服务端使用 `cloneThread()` 创建独立 Fork 会话，使用 `saveMessages()` + `deleteMessages()` 原地替换最近用户消息尾部；OM 通过“判断尾部是否已观察，必要时清理并从保留原始消息重建”保持一致。前端通过 transport 编辑上下文和 runtime 线性化收敛历史，不再维护分支树。

**技术栈：** TypeScript、React 19、Assistant UI 0.15、AI SDK v7、Mastra Memory 1.42、LibSQL、Vitest、Testing Library。

**规格：** `docs/superpowers/specs/2026-12-14-conversation-fork-inline-edit-design.md`

## 全局约束

- 不使用 `branchThread()`，不升级 Mastra。
- 不提供 BranchPicker 或助手消息重新生成功能。
- 助手消息 Fork 使用 `cloneThread()`，历史包含分叉点消息本身。
- Fork 标题使用 `${源标题}（分支）`；源标题为空时使用“新会话（分支）”。
- 只有最近一条用户消息显示编辑入口。
- 编辑先持久化新用户消息，再删除旧尾部。
- 同一线程所有聊天写操作使用单实例 thread mutation guard；冲突返回 409，不排队。
- OM 尾部未进入观察则保留；已进入则清理并从 retained 原始消息重建。
- OM 重建使用移除 `data-om-observation-*` marker 的内存副本，不修改存储原消息。
- OM 重建失败时恢复原 record 快照；Fork 重建失败时删除新线程。
- 编辑和 Fork 的用户提示使用中文，协议错误码保持英文。
- 所有提交信息使用 Conventional Commits，中文 subject。
- 不为文案、尺寸或样式类名编写锁定测试；视觉与交互通过浏览器验收。

## 审查重点

- 编辑首条或唯一用户消息时 retained 为空，不能因 OM 重建失败而阻塞新消息保存。
- 旧标签页在新轮次出现后提交编辑，应返回 409，不能删除新轮次。
- stream 建立失败时，新用户消息必须已经落库，旧尾部不会恢复。
- OM 重建必须绕过旧 observation marker，否则早期内容会被错误跳过。
- Fork 必须排除分叉点后的消息和 OM 内容，同时保持源会话完全不变。

---

### Task 1：补充 Fork API 契约

**文件：**
- 修改：`packages/contracts/src/conversations.ts`

**接口：**
- 产出：
  - `export type ForkConversationRequest = { resourceId: string; messageId: string }`
  - `export type ForkConversationResponse = { conversation: ConversationDTO; messages: UIMessage[] }`

- [ ] **步骤 1：在 `conversations.ts` 增加 Fork 请求与响应类型**

将 `ForkConversationRequest` 和 `ForkConversationResponse` 放在 `ConversationMessagesPage` 附近，复用现有 `ConversationDTO` 与 `UIMessage`。

- [ ] **步骤 2：运行 contracts 类型检查**

运行：`pnpm --filter @mastra-demo/contracts typecheck`
预期：通过。

- [ ] **步骤 3：提交**

```bash
git add packages/contracts/src/conversations.ts
git commit -m "feat(contracts): 增加会话 Fork 请求与响应类型"
```

---

### Task 2：实现线程写操作 guard 与 stream 清理

**文件：**
- 创建：`apps/agent/src/server/thread-mutation-guard.ts`
- 测试：`apps/agent/src/server/thread-mutation-guard.test.ts`

**接口：**
- 产出：
  - `export class ThreadMutationConflictError extends Error`，`status = 409`
  - `export function acquireThreadMutation(threadId: string): () => void`
  - `export function withStreamFinally<T>(stream: ReadableStream<T>, onFinally: () => void): ReadableStream<T>`

- [ ] **步骤 1：编写失败测试**

覆盖以下行为：

```ts
const release = acquireThreadMutation('thread-a')
expect(() => acquireThreadMutation('thread-a')).toThrow(ThreadMutationConflictError)
expect(() => acquireThreadMutation('thread-b')).not.toThrow()
release()
release()
expect(() => acquireThreadMutation('thread-a')).not.toThrow()
```

`withStreamFinally` 测试分别覆盖正常结束、reader 抛错和 cancel，三种路径都只调用一次 `onFinally`。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/agent test src/server/thread-mutation-guard.test.ts`
预期：模块或导出不存在。

- [ ] **步骤 3：实现 guard**

使用模块级 `Map<string, symbol>` 保存 owner。`acquireThreadMutation` 在已占用时抛出 `ThreadMutationConflictError`，返回只释放自身 owner 的幂等函数。`withStreamFinally` 手动 pump `ReadableStream`，在 done、error、cancel 的 `finally` 中调用清理函数。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/agent test src/server/thread-mutation-guard.test.ts`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/server/thread-mutation-guard.ts apps/agent/src/server/thread-mutation-guard.test.ts
git commit -m "feat(agent): 增加线程写操作冲突保护"
```

---

### Task 3：实现 OM marker 净化与按需重建

**文件：**
- 创建：`apps/agent/src/server/observational-memory-maintenance.ts`
- 测试：`apps/agent/src/server/observational-memory-maintenance.test.ts`

**接口：**
- 使用：`MastraDBMessage`、`ObservationalMemoryRecord`、`Memory`。
- 产出：
  - `export function stripObservationalMemoryMarkers(messages: readonly MastraDBMessage[]): MastraDBMessage[]`
  - `export function deletedTailAffectsObservationalMemory(record: ObservationalMemoryRecord | null, deletedMessages: readonly MastraDBMessage[]): boolean`
  - `export function rebuildObservationalMemoryFromMessages(input: { memory: Pick<Memory, 'omEngine'>; threadId: string; resourceId: string; messages: readonly MastraDBMessage[] }): Promise<void>`
  - `export function prepareObservationalMemoryForTailMutation(input: { memory: Pick<Memory, 'omEngine'>; threadId: string; resourceId: string; retainedMessages: readonly MastraDBMessage[]; deletedMessages: readonly MastraDBMessage[] }): Promise<void>`
  - `export function rebuildClonedThreadObservationalMemory(input: { memory: Pick<Memory, 'omEngine'>; threadId: string; resourceId: string; messages: readonly MastraDBMessage[] }): Promise<void>`

- [ ] **步骤 1：编写失败测试**

使用 fake `omEngine` 覆盖：

```ts
expect(stripObservationalMemoryMarkers([
  dbMessage({ parts: [
    { type: 'text', text: 'keep' },
    { type: 'data-om-observation-start', data: {} },
    { type: 'data-om-observation-end', data: {} },
  ] }),
])[0].content.parts).toEqual([{ type: 'text', text: 'keep' }])
```

其他断言：

- `record = null` 或 deleted tail 未进入 record 时，不调用 `clear` / `observe`。
- deleted tail 命中 `observedMessageIds` 时，先 `clear`，再 `observe`，且传入净化后的 retained 副本。
- `observe` 抛错时，调用 `insertObservationalMemoryRecord(snapshot)` 恢复快照。
- cloned thread 始终 `clear` 后从净化 messages 重建。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/agent test src/server/observational-memory-maintenance.test.ts`
预期：模块或导出不存在。

- [ ] **步骤 3：实现 OM helper**

`deletedTailAffectsObservationalMemory` 依次检查 `observedMessageIds`、`bufferedMessageIds`、`bufferedObservationChunks[].messageIds`，再使用 `lastObservedAt` 与 `(createdAt, id)` 做兜底判断。`rebuildObservationalMemoryFromMessages` 只负责净化副本并调用 `observe({ force: true })`。`prepareObservationalMemoryForTailMutation` 负责快照、clear、重建与失败恢复。`rebuildClonedThreadObservationalMemory` 负责 clear 后重建。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/agent test src/server/observational-memory-maintenance.test.ts`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/server/observational-memory-maintenance.ts apps/agent/src/server/observational-memory-maintenance.test.ts
git commit -m "feat(agent): 增加 Observational Memory 按需重建"
```

---

### Task 4：实现 Fork 服务与路由

**文件：**
- 修改：`apps/agent/src/server/conversation-service.ts`
- 修改：`apps/agent/src/server/conversation-routes.ts`
- 修改：`apps/agent/src/server/conversation-service.test.ts`
- 修改：`apps/agent/src/server/conversation-routes.test.ts`
- 修改：`apps/agent/src/server/knowledge-doc-service.test.ts`
- 修改：`apps/agent/src/server/knowledge-doc-routes.test.ts`
- 修改：`apps/agent/src/mastra/workflows/knowledge-doc.test.ts`
- 测试：`apps/agent/src/server/conversation-service.integration.test.ts`

**接口：**
- 使用：任务 1 的 `ForkConversationRequest` / `ForkConversationResponse`；任务 3 的 `rebuildClonedThreadObservationalMemory`。
- `ConversationMemory` 新增：
  - `cloneThread(args: StorageCloneThreadInput): Promise<StorageCloneThreadOutput>`
  - `saveMessages(args: { messages: MastraDBMessage[] }): Promise<void>`
  - `deleteMessages(messageIds: string[]): Promise<void>`
  - `omEngine?: Promise<ObservationalMemory | null>`
- 产出：
  - `ConversationService.fork(resourceId: string, threadId: string, messageId: string): Promise<ForkConversationResponse>`
  - `POST /conversations/:threadId/forks`

- [ ] **步骤 1：编写失败测试**

在 route 测试中增加：

- 请求体为 `{ resourceId, messageId }`。
- 服务返回 `{ conversation, messages }`。
- 非 assistant 消息或不存在消息返回 404。
- 跨 resource 返回 404。

在 integration test 中使用真实 LibSQL：

- 创建 `U1 A1 U2 A2`。
- 从 `A1` Fork。
- 新会话消息 ID 全部变化，内容只包含 `U1 A1`。
- 源会话仍有 `U1 A1 U2 A2`。
- 新会话标题为 `源标题（分支）`；源标题为空时使用“新会话（分支）”。
- OM 重建失败时新线程被删除，源线程不受影响。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/agent test src/server/conversation-routes.test.ts src/server/conversation-service.integration.test.ts`
预期：`fork` 或路由不存在。

- [ ] **步骤 3：实现 Fork**

`ConversationService.fork`：

1. `ownedThread` 校验资源。
2. `recall({ threadId, perPage: false, orderBy: { field: 'createdAt', direction: 'ASC' } })`。
3. 找到 assistant 消息并截取包含它的 `messageIds`。
4. 调用 `cloneThread`，标题使用 `toDTO(source).title` 构造 `${sourceTitle}（分支）`，显式传 `runtimeConfig`、`titleSource`、`forkedFromMessageId` 和 `messageFilter.messageIds`。
5. 调用 `rebuildClonedThreadObservationalMemory`。
6. 失败时 `deleteThread` 清理新线程。
7. 返回 `toDTO(thread)` 与 `toAISdkMessages(clonedMessages, { version: 'v7' })`。

在 `conversation-routes.ts` 注册 `POST /conversations/:threadId/forks`，使用现有 `handle` 错误包装。

- [ ] **步骤 4：更新测试 fake 并运行测试**

为所有 `implements ConversationMemory` 的 fake 补充 `cloneThread`、`saveMessages`、`deleteMessages` 与可选 `omEngine` 的最小实现。

运行：`pnpm -C apps/agent test src/server/conversation-routes.test.ts src/server/conversation-service.integration.test.ts src/server/conversation-service.test.ts`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/server/conversation-service.ts apps/agent/src/server/conversation-routes.ts apps/agent/src/server/conversation-service.integration.test.ts apps/agent/src/server/conversation-service.test.ts apps/agent/src/server/conversation-routes.test.ts apps/agent/src/server/knowledge-doc-service.test.ts apps/agent/src/server/knowledge-doc-routes.test.ts apps/agent/src/mastra/workflows/knowledge-doc.test.ts
git commit -m "feat(agent): 增加会话 Fork 服务与路由"
```

---

### Task 5：实现最近用户消息原地编辑

**文件：**
- 创建：`apps/agent/src/server/latest-user-edit.ts`
- 测试：`apps/agent/src/server/latest-user-edit.test.ts`
- 修改：`apps/agent/src/mastra/chat-route.ts`
- 修改：`apps/agent/src/mastra/chat-route.test.ts`

**接口：**
- 使用：任务 2 的 guard；任务 3 的 OM helper；任务 4 扩展后的 `ConversationMemory`。
- 产出：
  - `export async function replaceLatestUserMessage(input: { memory: ConversationMemory; resourceId: string; threadId: string; replaceFromMessageId: string; newMessage: UIMessage }): Promise<{ thread: StorageThreadType; savedMessage: MastraDBMessage }>`
  - `POST /chat/:agentId` 请求体新增可选 `replaceFromMessageId`。

- [ ] **步骤 1：编写失败测试**

`latest-user-edit.test.ts` 覆盖：

- `U1 A1 U2 A2` 编辑 `U2` 时，retained 为 `U1 A1`，deleted 为 `U2 A2`。
- 新消息先 `saveMessages`，后 `deleteMessages`。
- `deleteMessages` 失败时删除刚保存的新消息并抛错。
- 目标不是最后一条 user 时抛出 409 `EDIT_TARGET_NOT_LATEST_USER`。
- retained 为空时正常工作。
- 过期目标不删除任何消息。

`chat-route.test.ts` 增加：

- 普通发送与编辑都获取 guard。
- guard 冲突返回 409 `THREAD_MUTATION_IN_PROGRESS`。
- stream 正常、失败、取消后释放 guard。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/agent test src/server/latest-user-edit.test.ts src/mastra/chat-route.test.ts`
预期：模块或字段不存在。

- [ ] **步骤 3：实现编辑 helper 与路由**

`replaceLatestUserMessage`：

1. `recall` 完整 ASC 历史。
2. 校验目标是最新 user，计算 retained / deleted。
3. 调用 `prepareObservationalMemoryForTailMutation`。
4. 使用 `MessageList({ threadId, resourceId }).add(newMessage, 'user')` 与 `get.input.db()` 转换为 `MastraDBMessage`；保留有效 `metadata.createdAt`。
5. `saveMessages({ messages: [savedMessage] })`。
6. `deleteMessages(deletedIds)`；失败时删除 savedMessage 后抛错。
7. 返回 thread 与 savedMessage。

`chat-route.ts`：

- schema 增加 `replaceFromMessageId`。
- 所有聊天写请求获取 guard。
- 编辑请求调用 helper，再把 savedMessage 传给 `handleChatStream`。
- 使用 `withStreamFinally` 在 stream settle 时释放 guard。
- 将 guard 冲突映射为 409。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/agent test src/server/latest-user-edit.test.ts src/mastra/chat-route.test.ts`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/server/latest-user-edit.ts apps/agent/src/server/latest-user-edit.test.ts apps/agent/src/mastra/chat-route.ts apps/agent/src/mastra/chat-route.test.ts
git commit -m "feat(agent): 支持最近用户消息原地替换"
```

---

### Task 6：增加前端 Fork API 与导航

**文件：**
- 修改：`apps/web/src/features/chat/api.ts`
- 测试：`apps/web/src/features/chat/api.test.ts`
- 修改：`apps/web/src/features/chat/conversations-provider.tsx`
- 测试：`apps/web/src/features/chat/conversations-provider.test.tsx`

**接口：**
- 使用：任务 1 的 `ForkConversationRequest` / `ForkConversationResponse`。
- 产出：
  - `export function forkConversation(resourceId: string, threadId: string, messageId: string, fetchImpl?: typeof fetch): Promise<ForkConversationResponse>`
  - `ConversationsContextValue.fork(threadId: string, messageId: string): Promise<boolean>`

- [ ] **步骤 1：编写失败测试**

API 测试断言：

```ts
await forkConversation('resource/a', 'thread/a', 'message-a', fetchImpl)
expect(fetchImpl.mock.calls[0]?.[0]).toBe(
  'http://localhost:4111/conversations/thread%2Fa/forks?resourceId=resource%2Fa',
)
expect(requestBody(fetchImpl)).toEqual({
  resourceId: 'resource/a',
  messageId: 'message-a',
})
```

Provider 测试断言成功后：

- 新 conversation 加入列表。
- `applyConversation` 使用返回消息。
- 导航到 `/chat/thread-b`。
- 失败时当前会话不变。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/web test src/features/chat/api.test.ts src/features/chat/conversations-provider.test.tsx`
预期：`forkConversation` 或 context 方法不存在。

- [ ] **步骤 3：实现 API 与 Provider**

`forkConversation` 使用 `request<ForkConversationResponse>` POST 到 `/conversations/:threadId/forks`。Provider 的 `fork` 调用 API，将返回 conversation 加入列表，使用返回 messages 构造 history page，调用 `applyConversation` 并导航；失败时设置现有 error 状态并返回 `false`。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/web test src/features/chat/api.test.ts src/features/chat/conversations-provider.test.tsx`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/api.ts apps/web/src/features/chat/api.test.ts apps/web/src/features/chat/conversations-provider.tsx apps/web/src/features/chat/conversations-provider.test.tsx
git commit -m "feat(web): 增加会话 Fork API 与导航"
```

---

### Task 7：接入编辑上下文与 runtime 线性化

**文件：**
- 创建：`apps/web/src/features/chat/chat-actions-context.tsx`
- 创建：`apps/web/src/features/chat/linear-thread.ts`
- 测试：`apps/web/src/features/chat/linear-thread.test.ts`
- 修改：`apps/web/src/features/chat/chat-transport.ts`
- 测试：`apps/web/src/features/chat/chat-transport.test.ts`
- 修改：`apps/web/src/features/chat/conversation-runtime-slot.tsx`
- 测试：`apps/web/src/features/chat/conversation-runtime-slot.test.tsx`

**接口：**
- 使用：任务 6 的 `ConversationsContextValue.fork`。
- 产出：
  - `ChatActionsProvider` 与 `useChatActions()`
  - `ChatActionsContextValue = { setReplaceFromMessageId(messageId: string): void; clearReplaceFromMessageId(): void; fork(messageId: string): Promise<boolean> }`
  - `export function collapseVisibleThreadPath(runtime: AssistantRuntime): void`
  - `createChatTransport` 新增可选 `getReplaceFromMessageId?: () => string | null`、`onEditStart?: () => void`

- [ ] **步骤 1：编写失败测试**

`linear-thread.test.ts`：

```ts
collapseVisibleThreadPath(runtime)
expect(runtime.thread.import).toHaveBeenCalledWith({
  headId: 'a2',
  messages: [
    { parentId: null, message: messages[0] },
    { parentId: 'u1', message: messages[1] },
    { parentId: 'a1', message: messages[2] },
  ],
})
```

`chat-transport.test.ts`：编辑请求体包含 `replaceFromMessageId`，普通请求不包含该字段，且调用 `onEditStart`。

`conversation-runtime-slot.test.tsx`：编辑 stream 成功、失败、取消都调用 `collapseVisibleThreadPath`，非编辑 stream 不调用。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/web test src/features/chat/linear-thread.test.ts src/features/chat/chat-transport.test.ts src/features/chat/conversation-runtime-slot.test.tsx`
预期：模块、字段或回调不存在。

- [ ] **步骤 3：实现上下文、transport 与线性化**

`chat-actions-context.tsx` 提供编辑 ref 操作与 Fork 动作。`linear-thread.ts` 从 runtime 可见消息重建 parentId 链并调用 `thread.import()`。`createChatTransport` 在编辑请求中读取并发送 `replaceFromMessageId`，调用 `onEditStart`。`ConversationRuntimeSlot` 创建编辑 ref 和 pending mutation ref，向 transport 注入回调，并在 `onFinish` / `onError` / running 结束时按需线性化；用 `ChatActionsProvider` 包裹 Assistant portal。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/web test src/features/chat/linear-thread.test.ts src/features/chat/chat-transport.test.ts src/features/chat/conversation-runtime-slot.test.tsx`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/chat-actions-context.tsx apps/web/src/features/chat/linear-thread.ts apps/web/src/features/chat/linear-thread.test.ts apps/web/src/features/chat/chat-transport.ts apps/web/src/features/chat/chat-transport.test.ts apps/web/src/features/chat/conversation-runtime-slot.tsx apps/web/src/features/chat/conversation-runtime-slot.test.tsx
git commit -m "feat(web): 接入编辑上下文与线程线性化"
```

---

### Task 8：调整消息操作栏

**文件：**
- 创建：`apps/web/src/features/chat/message-actions.ts`
- 测试：`apps/web/src/features/chat/message-actions.test.ts`
- 修改：`apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`

**接口：**
- 使用：任务 7 的 `useChatActions()`。
- 产出：
  - `export function isLatestMessageOfRole(messages: readonly { role: string }[], index: number, role: 'user' | 'assistant'): boolean`

- [ ] **步骤 1：编写失败测试**

```ts
const messages = [
  { role: 'user' },
  { role: 'assistant' },
  { role: 'user' },
  { role: 'assistant' },
]
expect(isLatestMessageOfRole(messages, 0, 'user')).toBe(false)
expect(isLatestMessageOfRole(messages, 2, 'user')).toBe(true)
expect(isLatestMessageOfRole(messages, 1, 'assistant')).toBe(false)
expect(isLatestMessageOfRole(messages, 3, 'assistant')).toBe(true)
```

同时覆盖空数组、index 越界和 role 不匹配。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/web test src/features/chat/message-actions.test.ts`
预期：模块或导出不存在。

- [ ] **步骤 3：实现选择器并修改 UI**

实现 `isLatestMessageOfRole`。在 `thread.aui.tsx`：

- 删除 `BranchPicker` 组件、渲染和不再使用的 imports。
- 删除 `ActionBarPrimitive.Reload` 按钮。
- `UserActionBar` 仅在 `isLatestMessageOfRole(..., 'user')` 时渲染 Edit。
- `EditComposer` 在 `ComposerPrimitive.Root.onSubmit` 和 `ComposerPrimitive.Send` 的 `onClick` 中调用 `setReplaceFromMessageId(messageId)`，兼容 Enter 提交和按钮发送。
- `AssistantActionBar` 增加 Fork 按钮，点击后调用 `useChatActions().fork(messageId)`，运行期间禁用并显示 loading。
- 保留其他复制、反馈、导出和现有 loading icon。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/web test src/features/chat/message-actions.test.ts`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/message-actions.ts apps/web/src/features/chat/message-actions.test.ts apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx
git commit -m "feat(web): 调整消息 Fork 与最近编辑入口"
```

---

### Task 9：完整验证与浏览器验收

**文件：**
- 修改：根据测试结果修复必要的实现文件与测试。

**接口：**
- 使用：前八个任务交付的全部接口。

- [ ] **步骤 1：运行完整测试**

运行：`pnpm test`
预期：agent、web、desktop 测试全部通过。

- [ ] **步骤 2：运行全量类型检查**

运行：`pnpm typecheck`
预期：contracts、agent、web、desktop 全部通过。

- [ ] **步骤 3：运行构建**

运行：`pnpm build`
预期：agent 与 web 构建成功。

- [ ] **步骤 4：启动开发服务器并进行浏览器验收**

运行：`pnpm dev`

验收：

1. 创建三轮会话。
2. Fork 第一轮助手消息，新会话只包含第一轮历史，侧边栏出现新会话。
3. 原会话编辑第三轮用户消息，前两轮不变，第三轮被替换。
4. 所有助手消息不显示重新生成 icon。
5. 所有消息不显示 BranchPicker。
6. 刷新后原会话与 Fork 会话都是线性历史。
7. 历史用户消息没有编辑入口。
8. 制造一次编辑 stream 失败，确认新用户消息保留且本地旧 sibling 消失。

- [ ] **步骤 5：提交验收修复**

```bash
git add apps/agent/src apps/web/src packages/contracts/src
git commit -m "test(chat): 完善 Fork 与原地编辑验收"
```

---

## 完成标准

- Fork 创建独立线程，历史截止到指定助手消息。
- 最近用户消息编辑在同一线程替换尾部。
- BranchPicker 与重新生成入口完全移除。
- OM 在必要时从 retained 原始消息重建，且不残留旧 marker。
- 并发编辑、过期请求、stream 失败均有明确行为。
- `pnpm test`、`pnpm typecheck`、`pnpm build` 全部通过。

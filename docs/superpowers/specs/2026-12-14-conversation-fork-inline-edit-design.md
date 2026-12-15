# 会话 Fork 与最近消息原地编辑设计

日期：2026-12-14

## 意图与原因

此前方案尝试用 Mastra `branchThread()` 持久化 Assistant UI 的 sibling branch，但会增加分支树适配、线程切换和版本升级成本。现在改为更直接的线性会话模型：

- 从任意助手消息 Fork 出一个独立的新会话，历史复制到该消息为止。
- 只有最近一条用户消息可以编辑，编辑直接替换原线程尾部，不创建 child thread。
- 移除 Assistant UI BranchPicker，会话历史始终保持线性。

Observational Memory（OM）不能简单清空：清空不会删除原始消息，但会丢失早期压缩上下文。本设计采用“尾部未观察则不动，已观察则清理并从保留的原始消息重建”的策略。

## 目标

- 助手消息提供 Fork 操作，使用 Mastra `cloneThread()` 创建独立新会话。
- Fork 历史包含分叉点消息本身，不包含之后的任何消息。
- Fork 后自动打开新会话，原会话保持不变。
- 只有最近一条用户消息显示编辑入口，编辑后原线程历史被替换。
- 移除 BranchPicker，编辑后本地消息仓库也收敛为线性历史。
- 保留原始消息和早期 OM 信息，避免分叉点之后或已删除内容继续影响模型。
- 不升级 Mastra；当前安装版本已具备所需 API。

## 非目标

- 不使用 `branchThread()`，不引入 child thread 分支树。
- 不支持编辑非最近用户消息；这类需求使用助手消息 Fork。
- 不提供助手消息重新生成功能。
- 不提供跨进程分布式编辑锁；单实例内使用轻量 thread mutation guard 防止并发编辑。
- 不保留 BranchPicker 或 sibling branch 浏览。
- 不为 Fork 增加分享、分支管理或独立分支路由。
- 不改变模型配置、上下文压缩、知识文档和普通会话列表的基本规则。
- 不保证 OM 重建后的摘要与重建前逐字一致。

## 反目标

- 不把 Fork 实现为共享历史分支。
- 不在原线程中覆盖或删除非尾部历史。
- 不因为移除 BranchPicker 而让本地消息仓库继续保留不可见的旧 sibling。
- 不无条件清空 OM，导致早期上下文无谓丢失。
- 不保留可能包含分叉点之后内容的 OM。
- 不引入 feature flag 或双写兼容层。

## 约束

### Mastra 能力

当前 `@mastra/memory@1.42.0` 已支持：

- `cloneThread({ sourceThreadId, options: { messageFilter: { messageIds } } })`
- `deleteMessages(messageIds)`
- `saveMessages({ messages })`
- `memory.omEngine.getRecord(...)`
- `memory.omEngine.clear(threadId, resourceId)`
- `memory.omEngine.observe({ threadId, resourceId, messages, force: true })`

`cloneThread()` 会复制消息并生成新消息 ID，同时复制当前 OM。OM 的自由文本可能包含分叉点之后的内容，因此 Fork 后必须重建 cloned thread 的 OM。

### Assistant UI 行为

- `ActionBarPrimitive.Edit` 会在本地生成 sibling branch。
- 仅修改服务端不能消除本地 sibling，因此编辑完成后必须把 runtime 收敛为当前可见路径。
- `ComposerPrimitive.Root` 的 `onSubmit` 可在默认发送前执行，适合把旧用户消息 ID 写入 transport 上下文。
- BranchPicker 不再需要，应从用户消息和助手消息 footer 中移除。

### OM 语义

- 原始消息与 OM 是分开的；`clear()` 只删除 OM 记录和历代压缩结果。
- 模型上下文由“观察摘要 + 未观察消息”组成，清空 OM 后，超出 `lastMessages` 的早期原始消息可能暂时不在上下文中。
- `getHistory()` 返回 reflection 产生的历代记录，不保证每轮观察都有快照，不能作为通用回退机制。
- `observe({ messages, force: true })` 可以使用显式保留的消息重建观察，避免重新读取已删除尾部。

## 方案

### 选定方案：独立 Fork + 线性原地编辑

- 助手消息 Fork：`cloneThread()` 复制指定前缀，新会话正常出现在侧边栏。
- 最近用户消息编辑：删除该消息及其尾部，在原线程写入新消息。
- OM 按尾部影响范围选择保留或重建。

### 未选方案：继续使用 branchThread

需要升级 Mastra、维护分支树和 BranchPicker 映射，复杂度高于独立 Fork，且不符合新的线性会话产品方向。

### 未选方案：Fork 时直接清空 OM 且不重建

实现简单，但会丢失早期压缩上下文，因此不选。

## 用户决定的实现方式

- 接受移除 BranchPicker。
- 接受不提供助手消息重新生成功能。
- 接受 OM 采用“尾部未观察则不动，已观察则清空并从保留的原始消息重建”。
- 接受必要时增加一次观察模型调用。

## 我的决定

以下实现层决定由我作出：

- Fork 标题使用 `${源标题}（分支）`；源标题为空时使用“新会话（分支）”。
- Fork 接口直接返回新会话和已复制消息，不额外 GET 历史。
- 编辑入口只出现在当前线程最后一条 user message 上。
- 编辑完成后，立即把 Assistant UI runtime 收敛为可见线性路径，不等待刷新。
- 编辑时先持久化新用户消息，再删除旧尾部，确保 stream 建立失败时新消息仍然存在。
- 单实例内按 thread 串行处理所有聊天写操作（普通发送、编辑、Fork 之外的 stream 写入），并在 stream 结束后释放 guard。
- OM 重建在删除尾部之前完成，避免重建失败时已经丢失原始历史。
- Fork 的 OM 重建失败时删除新线程并返回错误，不返回可能包含尾部信息的新会话。

## 详细设计

### 1. 用户界面规则

| 消息类型 | 操作 |
| --- | --- |
| 历史用户消息 | 复制，不显示编辑 |
| 最近用户消息 | 复制、编辑 |
| 历史助手消息 | 复制、反馈、Fork |
| 最近助手消息 | 复制、反馈、Fork |
| 所有消息 | 不显示 BranchPicker 或重新生成 |

Fork 使用独立按钮，不使用 Assistant UI 的 branch primitive。按钮在运行期间禁用，并显示简短 loading 状态。

### 2. Fork 流程

#### 前端

1. 用户点击某个助手消息的 Fork。
2. 调用 `forkConversation(resourceId, sourceThreadId, messageId)`。
3. 成功后关闭当前 loading，将新会话加入列表并导航到新线程。
4. 新会话直接使用接口返回的消息，不重新请求历史。

#### 服务端

新增 `POST /conversations/:threadId/forks`：

```ts
type ForkConversationRequest = {
  resourceId: string
  messageId: string
}
```

处理步骤：

1. 校验源线程属于当前 resource。
2. `recall()` 源线程完整消息路径，按 `createdAt`、`id` 排序。
3. 校验 `messageId` 存在且角色为 assistant。
4. 截取从线程开头到该 assistant 消息（含）的 `messageIds`。
5. 调用：

```ts
const { thread, clonedMessages } = await memory.cloneThread({
  sourceThreadId,
  title: `${sourceTitle}（分支）`,
  metadata: {
    runtimeConfig,
    titleSource: sourceThread.metadata?.titleSource ?? 'auto',
    forkedFromMessageId: messageId,
  },
  options: {
    messageFilter: { messageIds },
  },
})
```

6. 对 cloned thread 执行 OM 清理并从 `clonedMessages` 重建。
7. 转换为 AI SDK v7 消息并返回：

```ts
{
  conversation: toDTO(thread),
  messages: toAISdkMessages(clonedMessages, { version: 'v7' }),
}
```

8. 任一步骤失败时删除已创建的 cloned thread，避免侧边栏出现不完整会话。

### 3. 最近用户消息原地编辑

#### 前端

1. 用户只能对最后一条 user message 打开编辑。
2. `EditComposer` 在 `ComposerPrimitive.Root.onSubmit` 和 `ComposerPrimitive.Send` 的 `onClick` 中把当前旧消息 ID 写入 `editContextRef`，兼容 Enter 提交和按钮发送。
3. transport 读取该值，作为 `replaceFromMessageId` 随请求发送。
4. 发送后，Assistant UI 本地已经截断旧尾部；stream 成功、失败或取消时都执行线性化收敛。

#### 服务端

`POST /chat/:agentId` 增加可选字段：

```ts
replaceFromMessageId?: string
```

处理步骤：

1. 获取单实例 thread mutation guard；同一线程已有聊天 stream 未结束时返回 409 `THREAD_MUTATION_IN_PROGRESS`。普通发送同样需要获取该 guard。
2. 读取当前线程完整消息路径。
3. 校验 `replaceFromMessageId` 存在，且是最后一条 user message。
4. 以该消息为起点，得到 `deletedMessages` 和 `retainedMessages`。
5. 调用统一的 OM 尾部变更准备逻辑。
6. 将编辑后的新 user message 转换为 MastraDBMessage 并调用 `saveMessages()`，先持久化新消息。
7. `deleteMessages(deletedMessages.map(message => message.id))` 删除旧尾部；如果删除失败，尽力删除刚保存的新消息并返回错误。
8. 使用已持久化的新消息调用 `handleChatStream()`，thread ID 保持不变。
9. 不创建 child thread，不发送分支事件。
10. stream 完成、失败或请求取消时释放 mutation guard。

如果 stream 中断，旧尾部不会恢复，但编辑后的 user 消息已经落库，用户可再次编辑。极端进程崩溃可能发生在“新消息已保存、旧尾部未删除”之间；重试时会因目标不再是最近用户消息而返回冲突，需要刷新后人工处理，本版本不增加恢复任务。

### 4. OM 尾部变更处理

新增统一 helper，概念签名：

```ts
prepareOmForTailMutation({
  memory,
  threadId,
  resourceId,
  retainedMessages,
  deletedMessages,
}): Promise<void>
```

处理规则：

1. 获取当前 OM record；不存在则直接返回。
2. 判断 `deletedMessages` 是否已经进入 OM：
   - 消息 ID 出现在 `observedMessageIds`；
   - 消息 ID 出现在 `bufferedMessageIds` 或 `bufferedObservationChunks[].messageIds`；
   - 消息时间早于或等于 `lastObservedAt`，且无法通过 ID 排除。
3. 如果尾部未进入 OM：
   - 不清除 OM；
   - 保留当前记录，让正常观察流程继续。
4. 如果尾部已进入 OM：
   - 在 clear 前读取并保存当前 OM record 快照。
   - 调用 `om.clear(threadId, resourceId)`。
   - 对 retained 消息做内存副本，移除所有 `data-om-observation-*` marker part；不修改存储中的原消息。
   - 使用净化后的副本调用 `om.observe({ threadId, resourceId, messages: sanitizedRetainedMessages, force: true })`，避免旧 marker 让重建跳过已观察内容。
   - 确保重建覆盖 retained 消息，而不是只处理最新一页。
   - 如果重建失败，清除快照中的 transient 标志后，通过 `om.getStorage().insertObservationalMemoryRecord(snapshot)` 尽力恢复原 OM。
   - 只有重建成功后才允许删除尾部；恢复失败时记录严重日志，保留原始消息并中止本次编辑。

Fork 使用独立 helper：

1. cloned thread 的 OM 一定可能包含分叉点之后的信息。
2. 调用 `om.clear(clonedThreadId, resourceId)`。
3. 对 `clonedMessages` 做内存副本并移除 `data-om-observation-*` marker part。
4. 使用净化后的副本调用 `om.observe({ threadId: clonedThreadId, resourceId, messages: sanitizedClonedMessages, force: true })`。
5. 重建失败则删除 cloned thread。

### 5. Assistant UI 本地线性化

新增 `collapseVisibleThreadPath(runtime)`：

1. 读取 `runtime.thread.getState().messages` 当前可见消息。
2. 按可见顺序重建 `parentId` 链。
3. 以最后一条可见消息作为 `headId`。
4. 调用 `runtime.thread.import()` 写回线性 repository。

该逻辑在最近用户消息编辑 stream 完成、失败或取消时执行。

`ConversationRuntimeSlot` 维护编辑上下文 ref，transport 在识别到编辑时记录 `pendingMutationRef`。无论 stream 成功还是失败，只要本地已经进入编辑路径，就在运行结束或错误回调中收敛可见路径：

- 成功：保留新回复并移除旧 sibling。
- 失败/取消：保留当前编辑后的 user 消息，移除旧助手 sibling，显示错误并允许再次编辑。
- 如果请求实际上未到达服务端，刷新后会以服务端历史为准恢复。

这样不会在失败路径留下已经失效的旧分支，也不需要额外 GET 历史。

### 6. Transport 与 Runtime 改动

`createChatTransport`：

- 普通发送保持只发送最新用户消息。
- 编辑发送增加 `replaceFromMessageId`。
- 不再需要分支 thread 切换状态。

`ConversationRuntimeSlot`：

- 编辑上下文 ref 与 transport 共享。
- `onFinish` 和 `onError` 在编辑请求后执行线性化。
- 不需要 `unstable_onBranchChange`、branch repository 或 sessionStorage 分支状态。

### 7. 会话列表与导航

`ConversationsProvider` 增加：

```ts
fork: (threadId: string, messageId: string) => Promise<boolean>
```

行为：

1. 调用 fork API。
2. 将返回 conversation 加入列表。
3. 使用返回消息调用 `applyConversation`。
4. 导航到 `/chat/$threadId`。
5. 失败时显示现有错误提示，不改变当前会话。

Fork 是普通独立 thread，不出现在任何过滤逻辑中，也不需要隐藏。

### 8. 主要文件改动

- `apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`
  - 移除 BranchPicker。
  - 用户编辑入口改为仅最近用户消息。
  - 助手增加 Fork。
  - 移除助手消息的重新生成 icon 和 `ActionBarPrimitive.Reload`。
- `apps/web/src/features/chat/chat-transport.ts`
  - 增加编辑上下文。
- `apps/web/src/features/chat/conversation-runtime-slot.tsx`
  - 共享编辑上下文，stream 完成后线性化。
- `apps/web/src/features/chat/conversations-provider.tsx`
  - 增加 fork 状态和导航。
- `apps/web/src/features/chat/api.ts`
  - 增加 fork 请求。
- `apps/agent/src/server/conversation-service.ts`
  - 增加 fork、尾部删除和 OM helper。
- `apps/agent/src/server/conversation-routes.ts`
  - 增加 fork route。
- `apps/agent/src/mastra/chat-route.ts`
  - 增加原地编辑处理。
- `packages/contracts/src/conversations.ts`
  - 增加 fork 请求/响应类型。

### 9. 错误处理

- `FORK_MESSAGE_NOT_FOUND`：404，助手消息不存在或不属于源线程。
- `EDIT_TARGET_NOT_LATEST_USER`：409，目标不是最近用户消息。
- `THREAD_MUTATION_IN_PROGRESS`：409，同一线程已有聊天 stream 未结束；普通发送和编辑都返回该冲突，不排队。
- `OM_REBUILD_FAILED`：500，OM 重建失败；Fork 删除新线程，编辑恢复原 OM 快照并在删除尾部前中止。
- 所有 thread 操作继续校验 resource 归属。
- 用户提示使用中文，协议错误码保持英文。

## 验收与测试

### Fork

- 从历史助手消息 Fork，只复制到该消息为止。
- 新会话出现在侧边栏，可继续对话。
- 原会话消息和标题不变。
- 新会话消息使用新 ID。
- cloned OM 不包含分叉点之后的观察。
- OM 重建失败时新会话被删除。

### 最近用户消息编辑

- 只有最近用户消息显示编辑入口。
- 编辑后旧用户消息及其助手回复从原线程消失。
- 新消息和回复写入同一 thread。
- 不创建 child thread。
- 本地 BranchPicker 不再出现，旧 sibling 从 repository 移除。
- 首条用户消息作为唯一一轮时也可以编辑。
- stream 建立失败时，编辑后的 user 消息已经落库。
- 同一线程并发编辑返回 409，不产生重复新消息。
- 编辑 stream 未结束时普通发送返回 409，不删除或覆盖新轮次。
- 旧标签页的过期编辑请求返回 409，不删除新轮次。

### OM

- 删除尾部未进入 OM 时，当前 OM 记录保持不变。
- 删除尾部已进入 OM 时，先清空再从 retained 原始消息重建。
- 重建使用移除 `data-om-observation-*` marker 的内存副本，不修改存储原消息。
- 重建后的上下文不包含已删除尾部。
- OM 重建失败时恢复原 record 快照，原始消息保持不变。
- 早期原始消息仍然存在，并可被重新观察。
- Fork 后始终从 cloned 消息重建 OM。

### 浏览器验收

1. 创建三轮会话。
2. Fork 第一轮助手消息，新会话只包含第一轮历史。
3. 在原会话编辑第三轮用户消息，确认前两轮不变、第三轮被替换。
4. 确认所有助手消息都不显示重新生成 icon。
5. 确认所有消息都不再显示 BranchPicker。
6. 刷新后确认原会话和新 Fork 会话都是线性历史。
7. 确认历史用户消息没有编辑入口。

## 留给构建者的内容

- 按现有目录风格增加 OM helper，避免在 route 中散落观察细节。
- `observe({ force: true })` 必须等待完成；不要用 fire-and-forget 重建。
- 如果 retained 消息超过单次观察窗口，需要按游标继续处理，直到覆盖 retained 尾部。
- 线性化使用 Assistant UI 当前公开的 `thread.import()` 能力，不引入新的 history adapter。
- thread mutation guard 覆盖单实例内所有聊天写操作，并在 stream settle 时可靠释放；普通发送撞锁时返回 409，不排队。
- 测试只断言行为与契约，不锁定文案、尺寸或样式类名。

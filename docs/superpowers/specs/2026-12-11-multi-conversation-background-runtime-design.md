# 多会话后台运行设计

- 日期：2026-12-11
- 状态：已实施
- 范围：`apps/web` 聊天运行时与会话切换生命周期
- 类型：功能与架构调整

## 1. 背景与问题

当前 `ConversationsProvider` 挂在根路由，会话列表和 `loadedThreadId` 在页面切换时持续存在。但 `Assistant` 在 `ChatPage` 内调用 `useChatRuntime`，因此 runtime 的生命周期绑定在 chat 路由页面。

当用户从 chat 切换到知识库或设置时：

1. `Outlet` 卸载 `ChatPage`。
2. `Assistant` 随之卸载。
3. `useChatRuntime` 使用的 `useChatThread` 配置了 `stopOnClientDestroy: true`，宿主销毁时执行 `chat.stop()`。
4. 当前生成被中断。

会话切换还有第二个限制：`ConversationsProvider.select()` 在加载另一个会话前调用 `stopAndSettle()`，主动停止当前 runtime。因此当前架构既不能跨路由后台运行，也不能支持多个会话同时生成。

## 2. 目标

1. 从会话 A 切到知识库或设置后，A 继续生成。
2. 从会话 A 切到会话 B 后，A 继续生成，B 可以独立发送消息和生成。
3. 返回任一仍在运行的会话时，复用原 runtime，实时显示流式内容和运行状态。
4. 会话完成、失败或停止后，后台 runtime 可以被回收；返回时按需重拉历史。
5. 最多允许 3 个会话同时生成；达到上限时禁止新的生成并给出明确提示，已有后台会话不受影响。
6. 会话侧栏在标题文案左侧实时显示动态运行图标，标识所有正在生成或已预留生成席位的会话。
7. 保留新建、草稿晋升、删除、自动标题、历史分页和路由行为。
8. runtime 的拥有者从路由页面转移到应用级持久容器。

## 3. 非目标与反目标

- 不引入服务端任务队列或断线重连能力；后台运行指当前 Web 应用会话内的浏览器端 runtime。
- 不增加后台完成通知、全局任务面板或错误汇总 UI。
- 不在对话区标题栏、消息区域或全局导航中展示运行状态图标或提示文案。
- 不把知识文档面板本身改造成后台任务系统；本设计只保证聊天 runtime 不随路由卸载。
- 不修改 Agent API、chat transport 请求协议或服务端生成语义。
- 不保留所有历史会话的 runtime，避免内存和订阅数量无限增长。

## 4. 方案比较

### 方案 A：隐藏整个 ChatPage，切换路由时仅修改显示

在 `AppShell` 中持续挂载一个 `ChatPage`，知识库和设置页面通过覆盖层显示。

优点是改动较小，runtime 不会卸载。缺点是聊天页面状态、布局和路由生命周期仍然耦合，而且单个 `ChatPage` 只能呈现一个会话，无法满足 A、B 同时后台运行。本次不采用。

### 方案 B：每会话独立 runtime slot，活跃或运行中的 runtime 常驻

在应用级 `ChatRuntimeHost` 中为每个需要保留的会话挂载一个隐藏的 `ConversationRuntimeSlot`。每个 slot 独立调用 `useChatRuntime`，并向 `ConversationsProvider` 注册。可见的 `Assistant` 只消费 runtime，不再创建或销毁它。

优点是支持多个后台会话，运行时边界清晰，闲置 runtime 可以回收。代价是需要管理 runtime 注册表、草稿身份和按会话停止逻辑。本次采用。

### 方案 C：所有访问过的会话 runtime 永久保留

在方案 B 的基础上，不在会话停止后回收 runtime。

优点是返回任何会话都不需要重拉历史。缺点是内存、订阅和旧消息状态会随访问数量持续增长，且长期保留已经失效的 runtime。本次不采用。

## 5. 总体结构

```text
RootComponent
└── ConversationsProvider
    └── KnowledgeDocBridge
        └── ChatRuntimeViewProvider
            ├── ChatRuntimeHost          # 持久挂载，不随路由切换
            │   └── ConversationRuntimeSlot(s)
            │       ├── AssistantRuntimeProvider
            │       ├── useChatRuntime()
            │       └── RuntimeViewPortal
            └── AppShell
                ├── AppSidebar
                └── Outlet
                    ├── ChatPage
                    │   └── RuntimeViewTarget
                    ├── KnowledgePage
                    └── SettingsPage
```

依赖方向：

```text
ConversationsProvider
└── KnowledgeDocBridge
    └── ChatRuntimeViewProvider
        ├── ChatRuntimeHost
        │   └── ConversationRuntimeSlot
        │       ├── AssistantRuntimeProvider
        │       ├── useChatRuntime
        │       ├── createChatTransport
        │       └── RuntimeViewPortal
        └── AppShell / ChatPage
            └── RuntimeViewTarget

AssistantView（位于 portal 内）
├── HistoryPagingProvider
└── Thread
```

`ChatRuntimeHost` 与 `ConversationRuntimeSlot` 不直接渲染路由页面。`ConversationRuntimeSlot` 始终持有 `AssistantRuntimeProvider`，并通过 `RuntimeViewPortal` 把 `AssistantView` 渲染到 `ChatPage` 注册的 target 中。这样 runtime 的 RenderComponent 始终留在创建它的 slot 内，可见视图又能保留 `KnowledgeDocBridge` 等全局 Context。

## 6. Runtime 注册表

`ConversationsProvider` 将当前单个 `runtimeRef` 替换为按稳定 runtime key 索引的注册表。注册表是 runtime 归属和生命周期的事实来源，React state 保存用于渲染 `ChatRuntimeHost` 的快照。

每条记录包含：

- `runtimeKey`：runtime 的稳定身份。
- `threadId`：当前真实会话 ID；草稿晋升后更新。
- `runtime`：`AssistantRuntime` 实例。
- `isRunning`：运行状态快照。
- `initialMessages`：创建 runtime 时的消息快照。
- `initialPage`：历史分页元数据。

普通会话的 `runtimeKey === threadId`。每个草稿实例使用独立的稳定 key，例如 `draft:<draftInstanceId>`；路由 ID 仍为 `new`。草稿首次发送晋升为正式 ID 时保留原 key 和 runtime，仅更新记录中的 `threadId`，避免首条消息因重挂载丢失。再次点击“新建会话”时创建新的草稿实例和新的 runtime key，不覆盖已晋升会话的后台 runtime。

### 6.1 常驻规则

一个 runtime slot 满足以下任一条件时保持挂载：

- 如果它是当前选中的会话，即当前草稿实例或 `loadedThreadId` 对应的 runtime。
- 它正在运行，即 `isRunning === true`。

当后台 runtime 完成、失败或停止后，如果它已经不是当前选中会话，则从注册表移除并卸载 slot。返回该会话时重新加载历史并创建新的 runtime。

该规则将常驻数量限制为“当前选中会话 + 所有运行中的会话”，不需要额外并发配置。

### 6.2 状态订阅

slot 注册时读取一次 `runtime.thread.getState().isRunning`，随后订阅线程状态：

- 运行状态变化时更新注册表。
- 有消息活动时标记对应会话为 dirty，按线程记录，不再使用单个布尔值。
- 后台 runtime 变为非运行态且非当前会话时，触发回收。

注册、状态更新和回收都必须按 `runtimeKey` 隔离，不能覆盖其他会话的记录。running 仅在布尔值真正变化时提交注册表更新，避免流式 token 通知触发全局重渲染；会话选择通过 registry ref 原子查询，不能使用渲染快照中的陈旧记录。

### 6.3 并发运行上限

`MAX_CONCURRENT_RUNS = 3`，作用于当前应用会话内所有正在生成或已预留生成席位的会话。

- 计数包含“已开始生成”和“发送已受理、runtime 尚未进入 running”的预留席位，避免快速连续点击绕过上限。
- 达到 3 个时，禁止新的生成；已有后台会话继续运行，不被自动停止或排队。
- 当前会话完成、失败、被停止或卸载清理后释放席位。
- 同一会话重复发送不重复占用席位。
- 可见聊天输入区在达到上限时禁用发送，并提示：`已有 3 个会话正在生成，请先停止其中一个会话后再发送。`
- 除 UI 禁用外，runtime 的发送入口必须再次原子校验并预留席位；校验失败时不得发起网络请求。
- 草稿会话在发送前先检查席位，达到上限时不创建空会话。
- 该上限是浏览器端资源保护策略，不是安全边界；服务端并发限制需由 Agent 服务单独实施。

### 6.4 侧栏运行中状态

`ConversationsContext` 向侧栏暴露 `runningThreadIds`，来源是注册表中已预留或正在运行的会话，而不是当前路由。

- 会话 A 切到后台后，A 的动态图标继续显示。
- 当前选中会话与后台会话使用相同图标和动画。
- 图标位于会话标题文案左侧，固定占位约 16px，不依赖行 hover 或选中态，始终可见。
- 图标采用三根纵向呼吸条，循环周期约 1.25 秒，使用主题强调色；动画尊重 `prefers-reduced-motion`，减少动态效果时显示静态图标。
- 完成、失败、停止、删除或 runtime 回收后移除对应图标。
- 图标提供可访问文本“运行中”，仅作为状态指示，不新增点击操作。
- 运行状态只在侧栏展示；对话区标题栏、消息区域和其他全局区域不展示对应图标或提示文案。
- 尚未创建正式会话的草稿不在会话列表中显示图标；晋升为正式 ID 后继承运行状态。

## 7. 组件调整

### 7.1 `ChatRuntimeHost`

位置建议：`src/features/chat/chat-runtime-host.tsx`。

职责：

- 从 `ConversationsContext` 读取注册表。
- 为活跃或运行中的会话渲染 `ConversationRuntimeSlot`。
- 不依赖路由路径，也不渲染可见聊天 UI。

### 7.2 `ConversationRuntimeSlot`

位置建议：`src/features/chat/conversation-runtime-slot.tsx`。

职责：

- 接收 `runtimeKey`、初始 `threadId`、消息和分页快照。
- 创建 transport 和 `useChatRuntime`。
- 在发送入口调用 `tryReserveRun(runtimeKey)`，达到上限时阻止请求；在完成、失败或停止时释放席位。
- 处理草稿发送前的 `ensureDraftThread`。
- 将 runtime、运行状态和草稿晋升结果注册到 Provider。
- 在后台继续接收 `onFinish` 并执行自动标题逻辑。
- 卸载时注销自己的订阅和记录。

该组件返回 `AssistantRuntimeProvider`。当 `ChatPage` 注册了匹配的 `RuntimeViewTarget` 时，通过 portal 渲染 `AssistantView`；否则只保留 runtime，不渲染可见 UI。runtime 的创建和销毁不再由 `ChatPage` 控制。

### 7.3 `AssistantView`

现有 `Assistant` 改为纯可见视图，职责为：

- 从 slot 的 `AssistantRuntimeProvider` 获取 runtime Context，不自行创建 runtime。
- 从 Context 读取 `runningCount` 和 `canStartRun`，在达到上限时禁用发送并展示提示。
- 保留 `HistoryPagingProvider`、`Thread`、上下文用量和知识文档插槽。
- 不包裹新的 `AssistantRuntimeProvider`，不再处理 `onRuntimeReady`。

历史分页的 UI 状态仍随可见页面卸载而重置，与当前行为一致；runtime 中已经加载的消息不会丢失，历史接口继续按消息 ID 去重。

### 7.4 `ChatPage`

`ChatPage` 移除：

- `assistantIdentity` 状态及草稿 key 逻辑。
- `registerRuntime(null)` cleanup。
- 向 `Assistant` 传入 runtime 创建相关 props。

`ChatPage` 根据 `loadedThreadId` 从注册表获取 active runtime，并通过 `ChatRuntimeViewProvider` 注册 `RuntimeViewTarget`。页面布局、知识文档面板和侧栏折叠逻辑保持不变。

`KnowledgeDocBridge` 提升到全局，只有一个 `KnowledgeDocProvider` 同时服务 portal 内的聊天视图和页面中的知识文档面板；面板打开请求通过 bridge 传回 `ChatPage`。

### 7.5 `AppSidebar` 与 `ConversationList`

`AppShell` 从 `ConversationsContext` 读取 `runningThreadIds`，传入 `ConversationList`。`ConversationList` 在每个会话行的标题文案左侧渲染动态运行图标；图标占据固定宽度，避免出现时挤压标题，也不改变选择、重命名和删除按钮的位置与可访问名称。

图标只反映状态，不拦截行点击。长标题继续使用现有 truncate 行为，图标不参与会话按钮的 accessible name，避免破坏现有测试和读屏体验。对话区标题栏和消息区域不读取或展示该状态。

## 8. 会话流程

### 8.1 从 chat A 到知识库或设置

1. 路由切换，`ChatPage` 和 `AssistantView` 卸载。
2. `loadedThreadId` 仍为 A。
3. A 的 runtime slot 继续挂载并生成。
4. A 完成后，由于 A 仍是当前选中会话，slot 暂时保留；切到其他会话或应用退出时再清理。

### 8.2 从会话 A 切换到会话 B

- B 已有常驻 runtime：直接切换 `loadedThreadId` 和路由，不重拉历史，不停止 A。
- B 没有 runtime：加载 B 的历史并创建 slot；A 如果仍在运行，其 slot 保持挂载。
- 数据加载继续使用现有串行 transition 机制，但 transition 不再调用全局 `stopAndSettle()`。

`pending` 仅表示会话数据加载或删除等转换，不再表示“当前生成已停止”。

### 8.3 返回后台会话

1. `select(threadId)` 发现注册表中存在该 runtime。
2. 直接恢复 `loadedThreadId` 和路由。
3. `AssistantView` 绑定原 runtime，显示当前消息和运行状态。
4. 不重新创建 runtime，也不重拉覆盖 runtime 中的新消息。

### 8.4 后台完成

1. runtime 的 `onFinish` 继续执行自动标题。
2. 注册表将 `isRunning` 更新为 false。
3. 如果该会话不是当前选中会话，回收 runtime slot。
4. 标记该会话 dirty；下次进入时重拉最新历史。

### 8.5 新建会话

新建会话只创建或打开新的草稿实例，不停止其他正在运行的会话。每个草稿实例使用独立 runtime key；首次发送后创建正式会话，并将该 slot 关联到正式 ID，runtime 不重建。创建请求按 runtimeKey 复用 Promise，迟到的晋升只更新对应记录；只有该草稿仍是 active runtime 时才切换 `loadedThreadId` 和路由。已晋升会话继续运行时再次新建，不会复用或覆盖它的注册记录。

### 8.6 删除会话

删除目标从“当前 runtime”改为“目标线程的 runtime”：

1. 如果目标正在运行，先取消并等待该 runtime settle。
2. 调用删除 API 并更新列表。
3. 注销并卸载目标 runtime slot。
4. 其他后台会话不受影响。
5. 超时时显示明确错误并中止删除，不能在后端请求仍活跃时静默删除会话。

### 8.7 达到并发上限

1. 第 4 个会话尝试发送时，`runningCount` 已为 3。
2. UI 禁用发送并展示上限提示。
3. 即使发生并发点击，发送入口的原子校验也会拒绝新请求，不创建草稿、不占用网络资源。
4. 已有 3 个会话继续生成；其中任意一个结束后释放席位，其他会话恢复可发送状态。

### 8.8 应用退出

`ConversationsProvider` 卸载时取消并清理所有已注册 runtime。正常页面切换不会触发该清理。

## 9. 路由与数据一致性

- 非 chat 路由不改变 `loadedThreadId`，也不停止任何 runtime。
- 直接访问 `/chat/<id>` 时，如果该会话有 runtime 则直接复用，否则加载历史。
- 浏览器前进、后退和侧栏选择共用同一套 `select()` 逻辑。
- 当前 URL 表达“用户正在看哪个页面”，`loadedThreadId` 表达“当前选中会话”，注册表表达“哪些 runtime 仍存活”。
- dirty 状态按线程记录，避免后台 A 的活动导致 B 被错误重拉。

## 10. 文件影响

预计新增：

- `apps/web/src/features/chat/chat-runtime-host.tsx`
- `apps/web/src/features/chat/conversation-runtime-slot.tsx`
- `apps/web/src/features/chat/chat-runtime-view-context.tsx`
- `apps/web/src/features/chat/knowledge-doc-bridge.tsx`
- `apps/web/src/features/chat/running-indicator.tsx`
- 对应的 runtime 注册表与后台运行测试文件。

预计修改：

- `apps/web/src/features/chat/conversations-provider.tsx`
- `apps/web/src/features/chat/assistant.tsx`
- `apps/web/src/features/chat/chat-page.tsx`
- `apps/web/src/app/app-shell.tsx`
- `apps/web/src/features/chat/conversation-list.tsx`
- `apps/web/src/routes/__root.tsx`
- `apps/web/src/features/chat/conversations-provider.test.tsx`
- `apps/web/src/features/chat/conversation-list.test.tsx`
- `apps/web/src/app/app-shell.test.tsx`

不修改：

- chat API 与 transport 协议。
- `conversation-groups.ts`。
- 侧栏的既有选择、重命名和删除行为；本次仅在会话标题左侧新增动态运行图标。

## 11. 测试设计

### 11.1 Runtime 生命周期

1. chat A 切到知识库后，A 的 runtime 不卸载且继续接收状态更新。
2. A 运行中切到 B，A、B 两个 runtime 同时存在。
3. A 后台完成后，A 的 runtime 被回收。
4. 返回已完成会话时重拉最新历史。
5. 返回运行中的会话时复用 runtime，不重拉、不重建。
6. 非活跃会话停止后不会影响当前会话。

### 11.2 草稿

1. 草稿发送晋升正式 ID 时 runtime 保持稳定。
2. 草稿生成中切换路由不丢失首条消息。
3. 其他会话运行时新建草稿，不影响后台会话。
4. 草稿晋升后仍运行时再次新建，两个 runtime 使用不同 key，互不覆盖。

### 11.3 删除

1. 删除运行中的后台会话，只取消目标 runtime。
2. 删除非当前会话不把用户导航回 chat。
3. 删除当前运行会话时，先停止再删除。
4. 删除 A 不影响仍在运行的 B。

### 11.4 路由与集成

1. chat → 知识库 → 设置 → 原会话，侧栏和路由行为不变。
2. 直接访问有 runtime 的会话时复用 runtime。
3. 浏览器前进和后退不会意外取消后台运行。
4. 多个会话并行生成时，自动标题与侧栏列表更新互不串扰。

### 11.5 并发上限

1. 前 3 个会话可以同时生成。
2. 第 4 个会话发送被禁止，界面显示上限提示。
3. 快速连续点击不能绕过上限，未获得席位的请求不发送网络请求。
4. 达到上限时已有后台会话不被停止。
5. 任意运行完成后释放席位，其他会话恢复发送能力。
6. 失败、停止和删除都会正确释放席位，不出现计数泄漏。
7. 达到上限时新建草稿并发送，不创建空会话。

### 11.6 侧栏运行中图标

1. 当前会话开始生成后，侧栏对应行标题左侧显示动态图标。
2. 切到知识库后，后台会话图标仍然存在。
3. 多个会话并行生成时，每个运行中会话独立显示图标。
4. 非选中会话的图标不依赖 hover，始终可见。
5. 图标不会与右侧重命名、删除按钮重叠，也不会挤压按钮位置。
6. 完成、失败、停止和删除后图标消失。
7. 图标不改变会话按钮的 accessible name，也不影响选择、重命名和删除。
8. 草稿晋升正式会话后，图标关联到正式会话行。
9. 对话区标题栏和消息区域不展示运行图标或后台运行提示文案。
10. 开启减少动态效果时，呼吸条停止动画但保持可识别。

### 11.7 回归边界

现有“切换会话前停止当前 runtime”“新建前停止当前 runtime”的测试断言需要按新语义更新，而不是继续作为通过标准。历史分页、知识文档面板、侧栏折叠和布局持久化测试保持原有断言。

## 12. 风险与权衡

### 内存与订阅

只保留活跃和运行中的 runtime，完成后回收后台实例。同时运行的会话最多 3 个，运行席位在完成、失败、停止或删除时释放，避免计数泄漏。

### 完成与回收竞态

runtime 完成状态、当前选中会话和自动标题回调可能在同一帧交错。回收必须由 Provider 根据最新 `loadedThreadId` 和 `isRunning` 判断，不能仅依赖 slot 卸载时的闭包值。

### 草稿身份

草稿 runtime 的稳定 key 与真实 thread ID 必须分离。若晋升时重建 runtime，会重现首条消息丢失问题。

### 可见 UI 状态

隐藏 runtime 不等于保留完整聊天页面状态。输入框草稿、历史分页 UI 状态和知识文档面板仍按现有路由生命周期处理；本设计保证的是生成过程、消息 runtime 和运行状态不丢失。

### 浏览器关闭

关闭或刷新页面会终止浏览器 runtime。本设计不承诺页面关闭后的生成连续性。

## 13. 验收标准

1. 会话 A 运行中切到知识库，A 继续生成。
2. 会话 A 运行中切到会话 B，A 继续生成，B 可独立生成。
3. 返回 A 时看到原 runtime 的实时内容，不出现重挂载导致的清空或重复加载。
4. 后台完成的会话被回收，返回时展示服务端最新历史。
5. 草稿晋升不重建 runtime。
6. 删除运行中的会话只影响目标 runtime。
7. 非 chat 路由切换不取消任何 runtime。
8. 最多 3 个会话同时生成；第 4 个发送被禁止并显示提示，已有会话不受影响。
9. 运行席位在完成、失败、停止和删除时正确释放。
10. 侧栏在会话标题左侧实时显示所有运行中会话的动态图标，后台会话和当前会话一致，结束后自动消失。
11. 对话区标题栏和消息区域不展示运行状态图标或提示文案。
12. 以下命令全部通过：

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
```

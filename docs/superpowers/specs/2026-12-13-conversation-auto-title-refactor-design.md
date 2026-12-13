# 会话自动标题重构设计

- 日期：2026-12-13
- 状态：待评审
- 范围：`apps/agent`、`apps/web`、`packages/contracts`

## 意图与原因

当前自动标题是在首轮回答结束后，由前端把首条用户消息的前 30 个 Unicode 码点提交给后端，后端再截断并写入线程标题。该实现与 Mastra 内置的线程标题生成能力重复，并且存在手动改名与迟到自动标题之间的竞态。

本次重构改为使用 Mastra 内置标题生成，同时保证：

1. Observational Memory 在上下文压缩后产生的标题替换不能覆盖用户手动重命名。
2. 内置 `generateTitle` 在罕见迟到竞态下允许覆盖手动标题，用户可再次手动改名。
3. 自动标题生成前，先展示首条用户消息的前缀。
4. 旧自动标题链路及其失效代码全部移除。

## 目标

- 使用 Mastra `Memory.options.generateTitle` 生成线程标题。
- 新会话不在数据库中持久化 `新会话` 占位标题。
- 自动标题生成前，侧栏和页头展示用户消息前缀。
- 手动改名在 Observational Memory 压缩标题路径中获得保护。
- 前端直接消费 `data-thread-title` 的标题值，不新增标题 GET 请求。
- 旧链路产生的 `titleSource: 'auto'` 标题可被重新生成，历史手动标题和新生成的 `generated` 标题完整保留。
- 删除旧自动标题 API、前端触发逻辑和相关测试。

## 非目标

- 不改动手动重命名的交互和 1–80 字符校验规则。
- 不修改聊天消息存储、历史分页或知识文档生成逻辑。
- 不引入新的标题生成服务或独立标题 Agent。
- 不支持多进程共享同一 LibSQL 数据库的跨进程标题并发；当前桌面应用为单 Agent 进程。
- 不保证内置 `generateTitle` 与手动改名发生罕见迟到竞态时手动标题优先；接受自动标题覆盖后由用户再次改名。

## 当前实现与约束

### 当前链路

1. `ConversationService.create` 创建线程时写入 `title: '新会话'`，metadata 为 `{ titleSource: 'auto', runtimeConfig }`。
2. 前端首轮 `onFinish` 后调用 `POST /conversations/:threadId/title`。
3. 后端 `ensureAutoTitle` 将首条用户消息截断为 30 个 Unicode 码点并写回线程。
4. 手动改名写入 `titleSource: 'manual'`，但旧自动标题请求已经发出时仍可能覆盖手动标题。

### Mastra 实际行为

项目安装的是 `@mastra/core@1.87.0` 和 `@mastra/memory@1.42.0`。已核对安装包源码：

- `generateTitle` 支持 `model`、`instructions`、`minMessages` 和 `emitEvent`。
- 内置生成只在开始前检查 `!thread.title`。
- 模型返回后直接调用 `memory.updateThread({ id, title })`，写回前不会重新检查手动改名。
- `metadata.titlePinned` 的保护用于 Observational Memory 标题，不保护当前内置 `generateTitle` 写回路径。
- `emitEvent: true` 会让流式运行的 `finish` 等待标题生成和持久化，并在此之前发送临时的 `data-thread-title`。

因此，打开 `generateTitle` 后不需要为其增加手动改名拦截；但手动改名仍需设置 `metadata.titlePinned: true`，以保护 Observational Memory 压缩标题路径。

## 方案选择

### 标题覆盖方案

#### 内置标题生成：允许迟到覆盖（采用）

不为 `generateTitle` 增加线程锁或 manual 拦截。若模型标题在用户手动改名后才写回，则允许内置标题覆盖手动标题，并将线程状态重新标记为 generated。

理由：

- 该竞态发生概率低。
- 避免为了极小概率增加跨流式请求的锁和复杂状态。
- 用户重新手动改名即可恢复所需标题。

#### Observational Memory 压缩标题：继续拦截（采用）

手动改名写入 `titlePinned: true`。Mastra Observational Memory 在上下文压缩后尝试替换标题时会检查该标记，因此这条路径仍不能覆盖手动标题。

内置标题覆盖手动标题后，Memory 会把 `titlePinned` 置为 `false`，避免旧的 manual 保护状态继续生效。

### 标题前置展示方案

采用“后端持久化预览 + 前端乐观更新”：

- 后端在首次聊天请求前把首条用户消息前缀写入 `metadata.fallbackTitle`，保持 `thread.title` 为空。
- DTO 按 `真实标题 → fallbackTitle → 新会话` 计算展示标题。
- 前端在发送消息时同步更新本地会话标题，生成期间立即展示前缀。
- 首轮 `onFinish` 后重新获取服务端会话，以服务端结果为准。

前端直接消费 `data-thread-title` 中的 `{ threadId, title }`，把对应会话更新为 generated。不为标题生成额外发起 GET 请求；`onFinish` 只负责结束运行状态。

## 详细设计

### 1. 线程标题状态

metadata 中保留 `titleSource`，取值含义调整为：

- `auto`：尚未生成真实标题，包括新会话和迁移后的旧自动标题。
- `generated`：Mastra 内置能力已生成并持久化标题。
- `manual`：用户手动重命名。

手动改名同时写入 `titlePinned: true`，兼容 Mastra 对 Observational Memory 标题的保护。

`ConversationDTO` 增加 `titleKind`：

- `manual`：手动标题。
- `generated`：真实非手动标题，包括 Mastra 生成标题和无法识别来源但已保留的历史真实标题。
- `preview`：当前展示的是 `fallbackTitle`。
- `none`：既无真实标题，也无预览。

`title` 继续是展示用字符串，避免现有 UI 大范围改为处理空值。

### 2. 启用 Mastra 内置标题

在 `createAgentMemory` 中配置：

- `generateTitle.model`：复用当前运行时模型解析函数。
- `generateTitle.instructions`：生成简短、准确的中文标题，不加引号和句号。
- `generateTitle.minMessages: 2`：首轮用户消息与助手消息完成后生成。
- `generateTitle.emitEvent: true`：通过 `data-thread-title` 把标题值推送给前端。

### 3. Memory 标题状态标记

`AgentMemory` 重写 `updateThread`，但不增加线程锁，也不拦截内置标题覆盖手动标题。

仅提供 `title` 的更新规则：

1. 读取当前线程 metadata。
2. 允许执行标题更新，即使当前为 `titleSource: 'manual'`。
3. 合并 metadata，写入 `titleSource: 'generated'`。
4. 将 `titlePinned` 置为 `false`，清除此前 manual 标题的保护状态。
5. 删除 `fallbackTitle`。

携带 metadata 的手动改名和迁移更新按原语义执行。

竞态行为：

- 手动改名先完成，内置标题后到达：内置标题覆盖手动标题，线程转为 generated/unpinned。
- 内置标题先完成，手动改名后到达：手动标题生效，并重新写为 manual/pinned。
- Observational Memory 压缩标题在手动标题存在时：由 `titlePinned: true` 拦截。

### 4. 新会话创建

`ConversationService.create` 不再写入 `title`，只写入：

- `titleSource: 'auto'`
- `runtimeConfig`

DTO 在尚无标题和预览时展示 `新会话`，`titleKind` 为 `none`。

### 5. 用户消息前缀

在 contracts 中增加共享常量：

- `CONVERSATION_TITLE_PREVIEW_LENGTH = 30`

前缀计算规则：

- 提取首条非空 user 文本。
- trim 后将连续空白合并为单空格。
- 按 Unicode 码点截取前 30 个字符。
- 如果没有文本，不生成预览。

后端首次聊天请求处理：

- 先完成 runtime config 与 API key 校验，再持久化预览，避免 409 请求留下未发送消息的前缀。
- 如果线程没有真实标题、没有 `fallbackTitle`，且不是 manual，则把预览写入 `metadata.fallbackTitle`。
- 不写 `thread.title`，确保 Mastra 仍判定为“无标题”。
- 已有 `fallbackTitle` 时不使用后续消息覆盖，始终保留首条用户消息前缀。

前端发送消息：

- `createChatTransport` 在 `beforeSend` 解析出正式 thread ID 后，把首条 user 消息交给 Provider。
- Provider 仅在 `titleKind === 'none'` 时把本地 DTO 更新为 `titleKind: 'preview'`。
- `manual` 和 `generated` 标题不被预览覆盖。
- 聊天请求失败时不发起标题 GET；乐观预览保留到下次会话列表加载，再由服务端数据纠正。

### 6. 前端消费标题事件

`ConversationRuntimeSlot` 使用 `useChatRuntime.onData` 消费 `data-thread-title`：

- 校验数据包含字符串 `threadId` 和 `title`。
- 仅接受与当前 runtime 已解析 thread ID 一致的事件；草稿使用同步 ref 记录正式 thread ID。
- 调用 Provider 的 `applyGeneratedTitle(threadId, title)`。
- Provider 只更新匹配 thread ID 的会话，设置为 `{ title, titleKind: 'generated' }`。
- Provider 为每个线程维护标题修订号；手动改名请求发出时记录修订号，若返回前已有更新的标题事件，则忽略陈旧 PATCH 响应。
- 即使本地当前是 manual，也应用匹配的生成标题事件，符合“罕见迟到自动标题允许覆盖手动标题”的决定。
- `onFinish` 只调用 `releaseRun`，不再获取标题。
- `onError` 只调用 `releaseRun`，不新增标题请求。

### 7. 手动改名

`ConversationService.rename` 保持现有校验和归属检查，写入：

- 用户输入的标题。
- `titleSource: 'manual'`。
- `titlePinned: true`。
- 删除 `fallbackTitle`。

前端继续使用 PATCH 返回值更新列表，不增加额外客户端标记。

### 8. 历史数据迁移

增加 `runConversationTitleMigration`，在 Agent 首次提供 Memory 时执行一次。

迁移规则：

- `titleSource: 'manual'`：跳过。
- `titleSource: 'generated'`：跳过。
- `titleSource: 'auto'` 且存在真实标题：
  - 清空 `thread.title` 为 `''`。
  - 如果旧标题不是 `新会话`，转入 `metadata.fallbackTitle`。
  - 保持 `titleSource: 'auto'`。
- 没有 `titleSource` 且标题为 `新会话`：清空占位标题并标记为 `auto`。
- 其他无标记历史标题：保留，避免误删无法证明归属的标题；DTO 将其映射为 `generated`，因为它是已有真实非手动标题，不允许预览覆盖。

迁移通过 `saveThread` 执行，保留原 `createdAt` 和 `updatedAt`，避免首次迁移改变会话排序。

### 9. 删除旧逻辑

删除以下内容：

- `ConversationService.ensureAutoTitle` 和 `AUTO_TITLE_CHARACTERS`。
- `titleBodySchema` 与 `POST /conversations/:threadId/title`。
- Web `ensureAutoTitle` API。
- Provider 的 `autoTitle`、`titleRequestedRef`、`manualTitleRef`。
- `ConversationRuntimeSlot.onFinish` 中的旧自动标题调用。
- 对应单元测试、集成测试、mock 和路由存在性断言。

保留：

- 手动重命名完整链路。
- `runtimeConfig` metadata。
- 知识文档工作流对标题的读取与回退。
- 会话列表、页头和分组逻辑。

## 数据示例

### 新会话创建后

```json
{
  "title": "新会话",
  "titleKind": "none"
}
```

metadata：

```json
{
  "titleSource": "auto",
  "runtimeConfig": {}
}
```

### 首条消息发送后

```json
{
  "title": "帮我分析这段代码的性能问题",
  "titleKind": "preview"
}
```

metadata：

```json
{
  "titleSource": "auto",
  "runtimeConfig": {},
  "fallbackTitle": "帮我分析这段代码的性能问题"
}
```

`thread.title` 仍为空。

### Mastra 生成标题后

```json
{
  "title": "代码性能分析",
  "titleKind": "generated"
}
```

metadata：

```json
{
  "titleSource": "generated",
  "runtimeConfig": {}
}
```

### 用户手动改名后

```json
{
  "title": "我的自定义标题",
  "titleKind": "manual"
}
```

metadata：

```json
{
  "titleSource": "manual",
  "titlePinned": true,
  "runtimeConfig": {}
}
```

## 错误与降级

- 标题生成失败不阻塞聊天回复，Mastra 会继续完成流。
- 标题事件无效时忽略该事件，不修改会话标题。
- 迁移失败时阻止 Agent 提供 Memory，避免旧占位标题继续阻止内置生成。
- 预览仅用于展示，不写入 `thread.title`。

## 测试与验收

### Agent 测试

- 新会话创建时 `thread.title` 为空。
- DTO 正确区分 `none`、`preview`、`generated`、`manual`。
- 首次聊天请求写入 `fallbackTitle`，后续消息不覆盖首个预览。
- runtime config 或 API key 校验失败时不写预览。
- 自动标题更新被标记为 `generated`、`titlePinned: false`，并删除预览。
- 手动改名写入 `manual` 和 `titlePinned: true`。
- 手动改名先、内置自动标题后，自动标题允许覆盖并转为 generated/unpinned。
- Observational Memory 压缩标题不能覆盖 manual/pinned 标题。
- 迁移保留 manual/generated，仅清理旧 auto，并保留旧前缀为 preview。
- 迁移保持线程 `updatedAt` 和会话排序。
- 无标记历史真实标题保留并映射为 `generated`。

### Web 测试

- 发送首条消息时立即展示预览。
- 消费 `data-thread-title` 后直接更新对应会话标题。
- 忽略 thread ID 不匹配或 payload 非法的事件。
- 生成标题事件到达后，陈旧的改名 PATCH 响应不能覆盖新标题。
- 内置标题事件允许覆盖本地 manual 标题。
- 无效事件或 thread ID 不匹配时不修改标题。
- 不发起标题 GET 请求。
- 旧自动标题 API 不再被调用。

### 手工验收

1. 新建会话并发送消息，确认先显示消息前缀，再显示 Mastra 生成标题。
2. 在标题生成期间手动改名，若内置标题随后到达，允许自动标题覆盖；用户可再次改名。
3. 手动改名后执行上下文压缩，确认 OM 标题替换被 `titlePinned` 拦截。
4. 刷新页面，确认当前标题与数据库一致。
5. 使用历史自动标题会话再次发言，确认 Mastra 能生成新标题。
6. 确认旧 `/conversations/:threadId/title` 接口不存在。

## 主要改动文件

- `apps/agent/src/mastra/memory.ts`
- `apps/agent/src/mastra/index.ts`
- `apps/agent/src/mastra/chat-route.ts`
- `apps/agent/src/server/conversation-service.ts`
- `apps/agent/src/server/conversation-routes.ts`
- `apps/agent/src/server/conversation-title-migration.ts`（新增）
- `packages/contracts/src/conversations.ts`
- `apps/web/src/features/chat/api.ts`
- `apps/web/src/features/chat/chat-transport.ts`
- `apps/web/src/features/chat/conversation-runtime-slot.tsx`
- `apps/web/src/features/chat/conversations-provider.tsx`

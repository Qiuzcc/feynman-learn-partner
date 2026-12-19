# 官方 Usage 驱动的上下文用量组件实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 用助手回复 metadata 中的官方 usage 替换 GET 轮询和自定义 `contextUsage`，展示简单的上下文总量，并通过安全阈值与主动压缩降低超窗概率。

**架构：** 后端在 Mastra v7 finish metadata 中附带官方 `usage` 和按 step 记录的 `steps`，并在 finish 时根据最新一步 usage 决定是否主动压缩。前端从 assistant-ui runtime 读取最新助手消息的最后一步 usage，计算 `input + output`；阈值来自会话运行配置。UI 只保留百分比、缩写总量、整体进度条和压缩按钮。

**技术栈：** React 19、assistant-ui 0.15.38、@assistant-ui/ai-sdk 0.0.20、AI SDK 7、Mastra 1.87、Hono、Vitest、Testing Library。

**规格：** `docs/superpowers/specs/2026-12-13-metadata-context-breakdown-design.md`；关联原型 `docs/superpowers/prototypes/context-usage-redesign.html`。

## 全局约束

- 不升级 `@assistant-ui/react`、`@assistant-ui/ai-sdk`、AI SDK 或 Mastra。
- 不引入自定义 `contextUsage` metadata。
- 展示只使用最新一步官方 `inputTokens + outputTokens`，不跨 step 或消息累加。
- 不展示系统提示词、工具、对话等分项，也不使用本地估算冒充官方 usage。
- 删除 `/context/usage` 服务端路由、前端 API 和相关测试。
- 新会话或没有有效 metadata 时展示 `0%`、`0 / 0`。
- 保留 `/context/compact` 和手动压缩按钮。
- 不为文案、尺寸、颜色、className 编写单元测试；UI 通过浏览器视觉验收。
- 所有新增行为遵循 TDD；呈现改动通过浏览器验证。
- 在当前 worktree `feat/context-usage-display` 内实施，不创建新 worktree。

## 审查重点

- 新会话没有 metadata 时应展示全 0 组件，不能回退到 GET。
- 多 step 回复必须取最后一步，不能使用 finish 的累计 `totalUsage` 作为当前上下文。
- metadata 损坏、usage 字段非法或阈值为 0 时不能产生 NaN、负数或错误压缩。
- 主动压缩每条回复最多触发一次；已在压缩或不可压缩时跳过，失败不能破坏聊天流。
- 手动压缩后官方用量数字应保持到下一轮模型回复，不能用观察记忆估算值覆盖。

---

### Task 1：为 Mastra 观察阈值增加安全余量

**文件：**
- 修改：`packages/contracts/src/context.ts`
- 修改：`apps/agent/src/mastra/model-registry.ts`
- 测试：`apps/agent/src/mastra/model-registry.test.ts`

**接口：**
- 使用：现有 `toMemoryOptions(config)`。
- 产出：`DEFAULT_CONTEXT_USAGE_LIMIT = 128_000`；配置非空时 `messageTokens = floor(contextUsageLimit * 0.8)`。

- [ ] **步骤 1：编写失败测试**
  - `contextUsageLimit: 200_000` 映射为 `observationalMemory.messageTokens: 160_000`。
  - `contextUsageLimit: null` 不返回覆盖，保持观察记忆默认值。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test model-registry`
预期：当前实现直接返回 `200_000`，测试失败。

- [ ] **步骤 3：实现安全阈值**
  - 在 contracts 增加默认上限常量 `128_000`。
  - `model-registry` 复用该常量，非空配置按 80% 向下取整。
  - `null` 保持现有行为。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter agent test model-registry`
预期：安全阈值测试通过。

### Task 2：在聊天 metadata 中附带官方 usage 与 steps

**文件：**
- 修改：`apps/agent/src/mastra/chat-route.ts`
- 测试：`apps/agent/src/mastra/chat-route.test.ts`

**接口：**
- 使用：`handleChatStream({ messageMetadata })`。
- 产出：finish metadata 包含官方 `usage` 和有序 `steps`，每步包含 `usage` 与可选 `modelId`。

- [ ] **步骤 1：编写失败测试**
  - 模拟两个 `finish-step` 和一个 `finish`。
  - 断言 `messageMetadata.steps` 按顺序包含两步 usage。
  - 断言 finish 顶层 `usage` 来自 `part.totalUsage`。
  - 断言不出现 `contextUsage` 字段。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test chat-route`
预期：finish frame 缺少 `steps` 或官方 usage metadata。

- [ ] **步骤 3：实现 metadata**
  - 在 `messageMetadata` 回调中累积 `finish-step` usage。
  - finish 返回 `{ usage: part.totalUsage, steps }`。
  - 不读取或附带 `ContextService.usage`。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter agent test chat-route`
预期：官方 usage metadata 测试通过。

### Task 3：增加基于官方 usage 的主动压缩兜底

**文件：**
- 创建：`apps/agent/src/mastra/context-usage-fallback.ts`
- 测试：`apps/agent/src/mastra/context-usage-fallback.test.ts`
- 修改：`apps/agent/src/mastra/chat-route.ts`
- 测试：`apps/agent/src/mastra/chat-route.test.ts`

**接口：**
- 使用：`ReadableStream<UIMessageChunk>`、`ContextService`。
- 产出：`withProactiveCompaction(stream, options)`，在 finish 后按最新一步 usage 判断是否压缩。

- [ ] **步骤 1：编写失败测试**
  - 最新一步 `input + output >= threshold` 且 `shouldCompact()` 为 true 时调用一次 `compact()`。
  - 低于阈值、阈值为 0 或 `shouldCompact()` 为 false 时不调用。
  - `compact()` 拒绝时 stream 仍正常结束。
  - 同一条 finish 只触发一次。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test context-usage-fallback`
预期：模块或函数不存在导致失败。

- [ ] **步骤 3：实现 fallback helper**
  - 只拦截 `type: 'finish'`。
  - 从 `messageMetadata.steps` 最后一项计算 `input + output`。
  - 满足条件时先 `shouldCompact()`，再 `compact()`。
  - 所有压缩错误吞掉，不影响已 enqueue 的 finish chunk。

- [ ] **步骤 4：接入聊天路由**
  - 阈值使用 `runtimeConfig.contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT`。
  - `shouldCompact` 通过 `ContextService.usage` 检查 `!isCompacting && canCompact`。
  - `compact` 调用 `ContextService.compact`。
  - 不在 metadata 中返回压缩结果。

- [ ] **步骤 5：运行测试，确认通过**

运行：`pnpm --filter agent test context-usage-fallback && pnpm --filter agent test chat-route`
预期：fallback 与路由测试通过。

### Task 4：把会话阈值提供给前端

**文件：**
- 修改：`packages/contracts/src/conversations.ts`
- 修改：`apps/agent/src/server/conversation-service.ts`
- 测试：`apps/agent/src/server/conversation-service.test.ts`
- 修改：`apps/web/src/features/chat/conversation-runtime-slot.tsx`
- 修改：`apps/web/src/features/chat/assistant.tsx`
- 测试：`apps/web/src/features/chat/conversation-runtime-slot.test.tsx`

**接口：**
- 使用：`DEFAULT_CONTEXT_USAGE_LIMIT`。
- 产出：`ConversationDTO.contextUsageLimit: number`；`Assistant` 接收可选 `contextUsageLimit`。

- [ ] **步骤 1：编写失败测试**
  - `ConversationDTO` 返回运行配置中的上限。
  - `contextUsageLimit: null` 返回 `128_000`。
  - 草稿或未解析会话向前端传递 `undefined`，由指示器展示全 0。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test conversation-service && pnpm --filter web test conversation-runtime-slot`
预期：DTO 或 props 缺少阈值。

- [ ] **步骤 3：实现阈值传递**
  - `toDTO` 从 `thread.metadata.runtimeConfig.contextUsageLimit` 读取并解析默认值。
  - `ConversationRuntimeSlot` 按 `resolvedThreadId` 查找 conversation，传给 `Assistant`。
  - `Assistant` 将阈值传给 `ContextUsageIndicator`。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter agent test conversation-service && pnpm --filter web test conversation-runtime-slot`
预期：阈值传递测试通过。

### Task 5：从 runtime 读取最新一步官方 usage

**文件：**
- 创建：`apps/web/src/features/chat/assistant-ui/elements/use-context-usage.ts`
- 测试：`apps/web/src/features/chat/assistant-ui/elements/use-context-usage.test.tsx`

**接口：**
- 使用：`useAuiState`。
- 产出：`useContextUsage(): { used: number; messageId: string }`。

- [ ] **步骤 1：编写失败测试**
  - 从最新助手消息的 `metadata.steps` 最后一项读取 usage。
  - `used = inputTokens + outputTokens`。
  - 多 step 不累加，忽略更早消息和用户消息。
  - metadata 缺失、字段非法或没有 steps 时返回 `{ used: 0, messageId: '' }`。
  - 不读取 `metadata.custom.contextUsage`。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter web test use-context-usage`
预期：hook 不存在导致失败。

- [ ] **步骤 3：实现 hook**
  - 订阅 `state.thread.messages`。
  - 从后向前查找最新助手消息。
  - 校验 steps 和 usage 字段，计算最新一步总量。
  - 无有效数据时返回全 0。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter web test use-context-usage`
预期：hook 测试通过。

### Task 6：实现简化版 ContextBreakdown 组件

**文件：**
- 创建：`apps/web/src/features/chat/assistant-ui/elements/context-breakdown.aui.tsx`
- 测试：`apps/web/src/features/chat/assistant-ui/elements/context-breakdown.test.tsx`

**接口：**
- 使用：官方 `ContextBreakdown` 的展示思路。
- 产出：`ContextBreakdown({ used, limit })`、`formatTokenCount(value)`。

- [ ] **步骤 1：编写失败测试**
  - `used / limit` 渲染为可访问 meter，百分比四舍五入。
  - `limit = 0` 时百分比为 0，不产生 NaN。
  - `formatTokenCount` 对千位和百万位输出缩写单位。
  - 不渲染分项列表或 headroom。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter web test context-breakdown`
预期：组件或格式化函数不存在导致失败。

- [ ] **步骤 3：实现组件**
  - 按原型实现标题、辅助说明、百分比、缩写总量和单一进度条。
  - 80% 以上警告色，100% 危险色。
  - 不接收 segments，不渲染分项。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter web test context-breakdown`
预期：组件行为测试通过。

### Task 7：改造 ContextUsageIndicator 的数据链与 UI

**文件：**
- 修改：`apps/web/src/features/chat/assistant-ui/elements/context-usage.aui.tsx`
- 修改：`apps/web/src/features/chat/assistant.tsx`
- 测试：`apps/web/src/features/chat/assistant-ui/elements/context-usage.test.tsx`

**接口：**
- 使用：任务 5 的 `useContextUsage`、任务 6 的 `ContextBreakdown`、现有 `compactContext`。
- 产出：无 GET、无自定义 usage 快照、带压缩按钮的原型 UI。

- [ ] **步骤 1：编写失败测试**
  - 有官方 metadata 时展示对应总量，且不调用 usage GET。
  - 没有 metadata 时展示 `0%`、`0 / 0`，压缩按钮禁用。
  - 手动压缩期间按钮禁用，成功后数字保持到下一轮 metadata。
  - 压缩失败保留当前数字并展示错误。
  - 不渲染“尚未压缩”和分项列表。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter web test context-usage`
预期：旧实现仍调用 GET 或新 UI 行为缺失。

- [ ] **步骤 3：实现 indicator**
  - 删除 usage GET effect、`isRunning` 参数和本地 usage 覆盖。
  - 使用 `useContextUsage` 和会话阈值。
  - 没有 messageId 时强制 `limit = 0`，保证新会话全 0。
  - 有 messageId 但阈值缺失时回退到 `DEFAULT_CONTEXT_USAGE_LIMIT`，避免除零。
  - 使用简化 `ContextBreakdown`。
  - 保留 Popover、环形触发器和“整理上下文”按钮。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter web test context-usage`
预期：indicator 测试通过。

### Task 8：移除 usage GET 路由与客户端并做整体验证

**文件：**
- 修改：`apps/agent/src/server/context-routes.ts`
- 修改：`apps/agent/src/server/context-routes.test.ts`
- 修改：`apps/agent/src/mastra/index.test.ts`
- 修改：`apps/web/src/features/chat/api.ts`
- 修改：`apps/web/src/features/chat/api.test.ts`
- 修改：`apps/web/src/app/app-shell.test.tsx`
- 修改：`apps/web/src/features/settings/settings-layout.test.tsx`
- 修改：`apps/web/src/features/chat/assistant.slash.test.tsx`
- 修改：`apps/web/src/features/chat/chat-runtime-integration.test.tsx`

**接口：**
- 使用：现有 `/context/compact`。
- 产出：`/context/usage` 不再注册，前端不再暴露 `getContextUsage`。

- [ ] **步骤 1：修改路由与 API 测试**
  - 删除 `/context/usage` 路由测试，保留 compact 测试。
  - 更新 Mastra 路由注册断言。
  - 删除 `getContextUsage` 导入与 GET 测试。
  - 清理各测试中不再需要的 usage GET mock 与响应桩。

- [ ] **步骤 2：运行测试，确认旧引用失败**

运行：`pnpm --filter agent test context-routes && pnpm --filter web test api`
预期：旧路由或导入引用失败。

- [ ] **步骤 3：删除 usage GET 路由与 API 函数**
  - `createContextRoutes` 只保留 `/context/compact`。
  - 删除前端 `getContextUsage`。

- [ ] **步骤 4：运行完整验证**
  - `pnpm test`
  - `pnpm typecheck`
  - `pnpm --filter web build`
  - 启动 web dev server，在浏览器验证：新会话全 0、首次回复后显示官方 input + output、多 step 取最后一步、不再产生 `/context/usage` 请求、弹层符合原型、手动压缩和主动压缩兜底正常、深浅色与高低用量状态正常。

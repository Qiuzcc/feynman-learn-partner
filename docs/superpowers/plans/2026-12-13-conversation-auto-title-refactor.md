# 会话自动标题重构实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 用 Mastra 内置线程标题生成替换旧自动标题接口，在生成前展示用户消息前缀，并保留 OM 压缩标题对手动改名的保护。

**架构：** 后端启用 `Memory.options.generateTitle`，仅在自动标题写回时标记 generated/unpinned，不拦截其覆盖手动标题；手动改名继续写入 `titlePinned: true`，用于拦截 Observational Memory 压缩标题。前端发送时乐观展示预览，并直接消费 `data-thread-title` 更新标题，不发起标题 GET 请求。

**技术栈：** TypeScript、Mastra Memory 1.42、Mastra Core 1.87、LibSQL、React、assistant-ui、AI SDK 7、Vitest

**规格：** `docs/superpowers/specs/2026-12-13-conversation-auto-title-refactor-design.md`

## 全局约束

- 自动标题使用 Mastra `Memory.options.generateTitle`，`minMessages` 固定为 `2`，`emitEvent` 固定为 `true`。
- 用户消息预览长度固定为 `30` 个 Unicode 码点，连续空白合并为单空格。
- 新会话不得持久化 `title: '新会话'`。
- metadata `titleSource` 取值为 `auto`、`generated`、`manual`。
- 手动改名必须写入 `titleSource: 'manual'` 和 `titlePinned: true`，标题长度保持 1–80 个 Unicode 码点。
- 内置自动标题写回不拦截 manual，允许罕见迟到覆盖，并标记为 `generated`、`titlePinned: false`。
- 手动改名的 `titlePinned: true` 用于拦截 Observational Memory 压缩标题替换。
- 历史迁移只清理旧 `auto` 标题，保留 `manual`、`generated` 和无标记真实标题。
- 前端直接消费 `data-thread-title` 的 `{ threadId, title }`，不发起标题 GET 请求。
- 旧 `POST /conversations/:threadId/title` 必须删除。
- 所有 commit message 使用 Conventional Commits，优先中文。

## 审查重点

- 内置标题在手动改名后迟到：允许覆盖手动标题，并转为 generated/unpinned。
- 手动标题存在时执行 OM 压缩：`titlePinned: true` 必须阻止 OM 标题替换。
- `data-thread-title` 的 thread ID 不匹配或 payload 非法：忽略事件，不修改其他会话。
- 首条消息只有附件或空文本：不生成预览，展示 `新会话`，不能写入空 `fallbackTitle`。
- 迁移重复执行：不能再次清空 `generated` 或 `manual` 标题，也不能改变已有 preview。

## 文件结构

- `packages/contracts/src/conversations.ts`：定义标题状态、预览长度和前缀计算工具。
- `apps/agent/src/mastra/memory.ts`：启用内置标题生成并标记自动标题状态，不拦截 manual。
- `apps/agent/src/server/conversation-service.ts`：创建空标题线程、转换标题 DTO、手动改名写入 OM 保护标记。
- `apps/agent/src/server/conversation-title-migration.ts`：迁移旧自动标题。
- `apps/agent/src/mastra/index.ts`：首次提供 Memory 前执行迁移。
- `apps/agent/src/mastra/chat-route.ts`：首次聊天请求持久化用户消息预览。
- `apps/agent/src/server/conversation-routes.ts`：删除旧自动标题路由。
- `apps/web/src/features/chat/conversations-provider.tsx`：乐观预览、应用流式标题、删除旧自动标题状态。
- `apps/web/src/features/chat/chat-transport.ts`：发送前把首条用户消息交给 Provider。
- `apps/web/src/features/chat/conversation-runtime-slot.tsx`：消费 `data-thread-title`。
- `apps/web/src/features/chat/api.ts`：删除旧自动标题 API。

---

### Task 1：标题契约与预览工具

**文件：**
- 修改：`packages/contracts/src/conversations.ts`
- 修改：`packages/contracts/package.json`
- 创建：`apps/agent/src/server/conversation-title-preview.test.ts`
- 提交设计文档：`docs/superpowers/specs/2026-12-13-conversation-auto-title-refactor-design.md`

**接口：**
- 产出：
  - `export type ConversationTitleKind = 'manual' | 'generated' | 'preview' | 'none'`
  - `export const CONVERSATION_TITLE_PREVIEW_LENGTH = 30`
  - `export function getConversationTitlePreview(text: string): string`

- [ ] **步骤 1：编写预览工具失败测试**

在 `conversation-title-preview.test.ts` 中断言：

```ts
expect(getConversationTitlePreview('  hello\n   world  ')).toBe('hello world')
expect(getConversationTitlePreview('   ')).toBe('')
const preview = getConversationTitlePreview('😀'.repeat(35))
expect(Array.from(preview)).toHaveLength(CONVERSATION_TITLE_PREVIEW_LENGTH)
```

运行：`pnpm --filter agent test -- src/server/conversation-title-preview.test.ts`
预期：失败，导出尚不存在。

- [ ] **步骤 2：实现契约与预览工具**

在 `packages/contracts/src/conversations.ts`：

- 增加 `ConversationTitleKind` 和 `CONVERSATION_TITLE_PREVIEW_LENGTH = 30`。
- 实现 `getConversationTitlePreview(text: string): string`：`trim`、合并连续空白、按 `Array.from` 截取前 30 个码点。
- 在 `packages/contracts/package.json` 的 `exports["."]` 中增加 `"default": "./src/index.ts"`，允许运行时导入。
- `ConversationDTO.titleKind` 在 Task 3 服务端转换落地时增加，避免中间任务出现类型不一致。

运行：`pnpm --filter agent test -- src/server/conversation-title-preview.test.ts`
预期：通过。

- [ ] **步骤 3：运行契约类型检查**

运行：`pnpm --filter @mastra-demo/contracts typecheck`
预期：通过。

- [ ] **步骤 4：提交**

```bash
git add packages/contracts/src/conversations.ts packages/contracts/package.json apps/agent/src/server/conversation-title-preview.test.ts docs/superpowers/specs/2026-12-13-conversation-auto-title-refactor-design.md
git commit -m "feat(contracts): 增加会话标题状态与预览契约"
```

---

### Task 2：启用 Mastra 标题生成并标记标题状态

**文件：**
- 修改：`apps/agent/src/mastra/memory.ts`
- 修改：`apps/agent/src/mastra/memory.test.ts`

**接口：**
- 使用：`Memory.updateThread`、`Memory.getThreadById`。
- 产出：`createAgentMemory(storage, model)` 返回的 Memory 配置包含 `generateTitle`。
- 自动标题仅传 `title` 的更新写回后，metadata 为 `titleSource: 'generated'`、`titlePinned: false`，并删除 `fallbackTitle`。
- 内置自动标题允许覆盖 manual，不增加线程锁或 manual 拦截。

- [ ] **步骤 1：编写标题生成配置失败测试**

在 `memory.test.ts` 的 `memory configuration` 中断言：

```ts
expect(config.generateTitle).toMatchObject({
  model: resolveRuntimeModel,
  minMessages: 2,
  emitEvent: true,
  instructions: expect.any(String),
})
```

运行：`pnpm --filter agent test -- src/mastra/memory.test.ts`
预期：失败，`generateTitle` 未配置。

- [ ] **步骤 2：编写 Memory 标题状态标记失败测试**

使用真实 `:memory:` LibSQL 增加以下用例：

- auto 线程执行 `updateThread({ id, title: 'Generated title' })` 后，标题更新，metadata 为 `generated`、`titlePinned: false`，`fallbackTitle` 被删除。
- manual/pinned 线程执行仅传 `title` 的更新后，自动标题允许覆盖，metadata 转为 generated/unpinned。
- 携带 `titleSource: 'manual'`、`titlePinned: true` 的更新仍写入手动标题和保护标记。

运行：`pnpm --filter agent test -- src/mastra/memory.test.ts`
预期：失败，当前实现缺少 generated/unpinned 标记。

- [ ] **步骤 3：实现 Memory 配置与标题状态标记**

在 `memory.ts`：

- 在 `options.generateTitle` 中设置当前 `model`、中文标题指令、`minMessages: 2`、`emitEvent: true`。
- 重写 `updateThread`；仅传 `title` 时读取当前 metadata，合并 `titleSource: 'generated'`、`titlePinned: false`，并删除 `fallbackTitle`。
- 不增加线程锁，不因当前 manual 而拒绝标题更新。
- 携带 metadata 的手动改名和迁移更新按原语义执行。

运行：`pnpm --filter agent test -- src/mastra/memory.test.ts`
预期：通过。

- [ ] **步骤 4：运行后端类型检查**

运行：`pnpm --filter agent typecheck`
预期：通过。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/mastra/memory.ts apps/agent/src/mastra/memory.test.ts
git commit -m "feat(agent): 启用内置标题生成并标记标题状态"
```

---

### Task 3：会话 DTO 与手动改名状态

**文件：**
- 修改：`packages/contracts/src/conversations.ts`
- 修改：`apps/agent/src/server/conversation-service.ts`
- 修改：`apps/agent/src/server/conversation-service.test.ts`
- 修改：`apps/agent/src/server/conversation-service.integration.test.ts`

**接口：**
- 使用：`ConversationTitleKind`、`getConversationTitlePreview`。
- 产出：
  - `ConversationService.create` 不传 `title`，metadata 包含 `titleSource: 'auto'`。
  - DTO `title` 按 `thread.title → metadata.fallbackTitle → 新会话` 计算。
  - DTO `titleKind` 为 `manual`、`generated`、`preview`、`none`。
  - `rename` 写 `titleSource: 'manual'`、`titlePinned: true`，并删除 `fallbackTitle`。

- [ ] **步骤 1：编写创建与 DTO 失败测试**

在 `conversation-service.test.ts` 中增加或调整：

- 创建线程时 `createThread` 参数不包含 `title`，metadata 为 `auto`。
- 空标题且无预览时 DTO 为 `{ title: '新会话', titleKind: 'none' }`。
- 空标题且有 `fallbackTitle` 时 DTO 为 preview。
- 有真实标题且 metadata 为 generated 时 DTO 为 generated。
- manual 标题即使等于 `新会话` 仍为 manual。
- 无 `titleSource` 的真实历史标题映射为 generated。

运行：`pnpm --filter agent test -- src/server/conversation-service.test.ts`
预期：失败，DTO 尚无 `titleKind`，创建仍写占位标题。

- [ ] **步骤 2：实现空标题创建与 DTO 转换**

在 `conversation-service.ts`：

- `create` 移除 `title: NEW_CONVERSATION_TITLE`。
- 将 DTO 转换集中为标题状态解析：manual 优先，其次真实标题，其次 fallback，最后 none。
- 无标记真实标题按 generated 处理。

运行：`pnpm --filter agent test -- src/server/conversation-service.test.ts`
预期：通过。

- [ ] **步骤 3：调整手动改名测试并实现保护 metadata**

断言 `rename` 调用 `updateThread` 时包含：

- 规范化后的标题。
- `titleSource: 'manual'`。
- `titlePinned: true`。
- 不包含 `fallbackTitle`。

运行：`pnpm --filter agent test -- src/server/conversation-service.test.ts src/server/conversation-service.integration.test.ts`
预期：通过。

- [ ] **步骤 4：提交**

```bash
git add packages/contracts/src/conversations.ts apps/agent/src/server/conversation-service.ts apps/agent/src/server/conversation-service.test.ts apps/agent/src/server/conversation-service.integration.test.ts
git commit -m "refactor(agent): 调整会话标题状态与手动保护"
```

---

### Task 4：历史自动标题迁移

**文件：**
- 创建：`apps/agent/src/server/conversation-title-migration.ts`
- 创建：`apps/agent/src/server/conversation-title-migration.test.ts`
- 修改：`apps/agent/src/mastra/index.ts`

**接口：**
- 产出：
  - `export type ConversationTitleMigrationMemory = Pick<Memory, 'listThreads' | 'saveThread'>`
  - `export async function runConversationTitleMigration(memory: ConversationTitleMigrationMemory): Promise<void>`
- `index.ts` 首次 `getMemory` 时通过模块级 Promise 执行一次迁移。

- [ ] **步骤 1：编写迁移失败测试**

使用 fake memory 覆盖：

- `manual` 标题不更新。
- `generated` 标题不更新。
- `auto` 真实前缀标题被清空，并转入 `fallbackTitle`。
- `auto` 的 `新会话` 被清空，不生成 preview。
- 无标记的 `新会话` 被清空并标记 auto。
- 无标记真实标题保留。
- 重复执行不改变 manual/generated/preview。

运行：`pnpm --filter agent test -- src/server/conversation-title-migration.test.ts`
预期：失败，模块不存在。

- [ ] **步骤 2：实现迁移函数**

在 `conversation-title-migration.ts`：

- 调用 `listThreads({ perPage: false })`。
- 仅更新旧 auto 和无标记 `新会话`。
- 旧 auto 非占位标题写入 `fallbackTitle`，真实标题置为 `''`。
- 使用 `saveThread` 保留原 `createdAt`/`updatedAt`，避免迁移改变会话排序。
- 保留其他 metadata，特别是 `runtimeConfig`。

运行：`pnpm --filter agent test -- src/server/conversation-title-migration.test.ts`
预期：通过。

- [ ] **步骤 3：注册一次性迁移**

在 `index.ts`：

- 增加模块级 `memoryReady: Promise<void> | null`。
- `getMemory` 首次调用时执行 `runConversationTitleMigration(agentMemory)`，后续调用复用同一 Promise。
- 迁移完成后返回现有 `personalAssistant.getMemory()` 结果。

运行：`pnpm --filter agent typecheck`
预期：通过。

- [ ] **步骤 4：提交**

```bash
git add apps/agent/src/server/conversation-title-migration.ts apps/agent/src/server/conversation-title-migration.test.ts apps/agent/src/mastra/index.ts
git commit -m "feat(agent): 迁移历史自动标题"
```

---

### Task 5：首次聊天请求持久化标题预览

**文件：**
- 修改：`apps/agent/src/mastra/chat-route.ts`
- 修改：`apps/agent/src/mastra/chat-route.test.ts`

**接口：**
- 使用：`getConversationTitlePreview`。
- 产出：无真实标题且无 preview 的线程，在首次 user 文本请求后 metadata 包含 `fallbackTitle`，`thread.title` 仍为空。

- [ ] **步骤 1：编写预览持久化失败测试**

在 `chat-route.test.ts` 中增加：

- 首条 user 文本请求调用 `updateThread`，写入规范化后的 30 码点 preview。
- 已有 `fallbackTitle` 时不被后续消息覆盖。
- manual 线程不写 preview。
- 空文本或非文本消息不调用 `updateThread`。
- 写入 preview 时保留 `runtimeConfig` 和其他 metadata。
- 现有 SSE 流测试的 fake memory 补上 `updateThread`。

运行：`pnpm --filter agent test -- src/mastra/chat-route.test.ts`
预期：失败，当前路由不写 preview。

- [ ] **步骤 2：实现首次消息预览**

在 `chat-route.ts`：

- 从请求 messages 中提取首条非空 user 文本。
- 在 runtime config 与 API key 校验通过后，仅当 `!thread.title`、非 manual 且无 `fallbackTitle` 时更新 metadata。
- 使用 `getConversationTitlePreview` 计算预览。
- 更新后使用返回的 thread 继续读取 runtime config。

运行：`pnpm --filter agent test -- src/mastra/chat-route.test.ts`
预期：通过。

- [ ] **步骤 3：提交**

```bash
git add apps/agent/src/mastra/chat-route.ts apps/agent/src/mastra/chat-route.test.ts
git commit -m "feat(agent): 持久化会话标题消息预览"
```

---

### Task 6：删除旧后端自动标题链路

**文件：**
- 修改：`apps/agent/src/server/conversation-service.ts`
- 修改：`apps/agent/src/server/conversation-routes.ts`
- 修改：`apps/agent/src/server/conversation-service.test.ts`
- 修改：`apps/agent/src/server/conversation-routes.test.ts`
- 修改：`apps/agent/src/mastra/index.test.ts`

**接口：**
- 删除：`ConversationService.ensureAutoTitle`、`AUTO_TITLE_CHARACTERS`、`titleBodySchema`、`POST /conversations/:threadId/title`。

- [ ] **步骤 1：删除旧实现与测试**

- 从 `conversation-service.ts` 删除 `AUTO_TITLE_CHARACTERS` 和 `ensureAutoTitle`。
- 从 `conversation-routes.ts` 删除 `titleBodySchema` 和标题路由。
- 从 service/routes 测试删除旧自动标题用例。
- 从 `index.test.ts` 删除旧路由存在性断言。

运行：`pnpm --filter agent test -- src/server/conversation-service.test.ts src/server/conversation-routes.test.ts src/mastra/index.test.ts`
预期：通过。

- [ ] **步骤 2：确认旧接口不可用**

在 routes 测试中增加断言：`POST /conversations/:threadId/title` 返回 404。

运行：`pnpm --filter agent test -- src/server/conversation-routes.test.ts`
预期：通过。

- [ ] **步骤 3：提交**

```bash
git add apps/agent/src/server/conversation-service.ts apps/agent/src/server/conversation-routes.ts apps/agent/src/server/conversation-service.test.ts apps/agent/src/server/conversation-routes.test.ts apps/agent/src/mastra/index.test.ts
git commit -m "refactor(agent): 删除旧会话自动标题接口"
```

---

### Task 7：Web 标题预览、流式标题应用与旧 API 清理

**文件：**
- 修改：`apps/web/src/features/chat/api.ts`
- 修改：`apps/web/src/features/chat/api.test.ts`
- 修改：`apps/web/src/features/chat/chat-transport.ts`
- 修改：`apps/web/src/features/chat/chat-transport.test.ts`
- 修改：`apps/web/src/features/chat/conversations-provider.tsx`
- 修改：`apps/web/src/features/chat/conversations-provider.test.tsx`

**接口：**
- 使用：`getConversationTitlePreview`。
- 产出：
  - `createChatTransport` 新增 `onUserMessage?: (threadId: string, message: UIMessage) => void`。
  - `ConversationsContextValue` 删除 `autoTitle`，新增 `previewTitle(threadId: string, message: UIMessage): void` 和 `applyGeneratedTitle(threadId: string, title: string): void`。
  - 删除 web `ensureAutoTitle` API，不新增标题 GET 请求。

- [ ] **步骤 1：编写传输层失败测试**

在 `chat-transport.test.ts` 中断言：

- 草稿 `beforeSend` 返回正式 thread ID 后，`onUserMessage` 收到该 ID 和首条 user 消息。
- 已有 thread 时收到当前 thread ID。
- 请求体仍只发送最新消息。

运行：`pnpm --filter web test -- src/features/chat/chat-transport.test.ts`
预期：失败，尚无 `onUserMessage`。

- [ ] **步骤 2：实现传输层回调**

在 `chat-transport.ts`：

- 增加 `onUserMessage` 选项。
- 在 `beforeSend` 解析 thread ID 后、返回请求体前调用回调。

运行：`pnpm --filter web test -- src/features/chat/chat-transport.test.ts`
预期：通过。

- [ ] **步骤 3：编写 Provider 失败测试**

在 `conversations-provider.test.tsx` 中增加：

- `previewTitle` 仅把 `none` 会话更新为 preview。
- preview 不被后续消息覆盖。
- manual/generated 不被预览覆盖。
- `applyGeneratedTitle` 只更新匹配 thread ID 的会话，并设置为 generated。
- `applyGeneratedTitle` 允许覆盖本地 manual。
- 每线程标题修订号阻止陈旧 rename PATCH 响应覆盖更新的 generated 标题。
- 不再存在 `autoTitle`、`titleRequestedRef`、`manualTitleRef`、`refreshTitle` 行为。

运行：`pnpm --filter web test -- src/features/chat/conversations-provider.test.tsx`
预期：失败，旧 Provider 仍暴露 `autoTitle`。

- [ ] **步骤 4：实现 Provider 并删除旧 API**

在 `conversations-provider.tsx`：

- 保留首条 user 文本提取逻辑，供 `previewTitle` 使用。
- 实现 `previewTitle`，仅更新 `titleKind === 'none'`。
- 实现 `applyGeneratedTitle`，直接更新匹配会话为 `{ title, titleKind: 'generated' }`，不拦截 manual。
- 增加每线程标题修订号；rename 请求发出时记录修订号，响应返回时若已过期则忽略。
- 删除 `autoTitle`、`titleRequestedRef`、`manualTitleRef` 和 context 暴露。
- 更新测试夹具的 `titleKind`。

在 `api.ts` 和 `api.test.ts` 中删除 `ensureAutoTitle` 及旧接口契约测试。

运行：`pnpm --filter web test -- src/features/chat/conversations-provider.test.tsx src/features/chat/api.test.ts`
预期：通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/api.ts apps/web/src/features/chat/api.test.ts apps/web/src/features/chat/chat-transport.ts apps/web/src/features/chat/chat-transport.test.ts apps/web/src/features/chat/conversations-provider.tsx apps/web/src/features/chat/conversations-provider.test.tsx
git commit -m "refactor(web): 接入标题预览与流式标题事件"
```

---

### Task 8：Runtime 消费标题事件与集成清理

**文件：**
- 修改：`apps/agent/src/mastra/chat-route-settings.test.ts`
- 修改：`apps/web/src/features/chat/conversation-runtime-slot.tsx`
- 修改：`apps/web/src/features/chat/conversation-runtime-slot.test.tsx`
- 修改：`apps/web/src/app/app-shell.test.tsx`
- 修改：`apps/web/src/app/app-storage-failure.test.tsx`
- 修改：`apps/web/src/features/chat/chat-page.test.tsx`
- 修改：`apps/web/src/features/chat/chat-runtime-host.test.tsx`
- 修改：`apps/web/src/features/chat/chat-runtime-integration.test.tsx`
- 修改：`apps/web/src/features/chat/conversation-groups.test.ts`
- 修改：`apps/web/src/features/chat/conversation-list.test.tsx`

**接口：**
- 使用：任务 7 的 `previewTitle`、`applyGeneratedTitle`。
- 产出：发送时展示 preview，`onData` 收到 `data-thread-title` 后直接应用标题；`onFinish`/`onError` 只结束运行状态。

- [ ] **步骤 1：编写 Runtime 失败测试**

在 `conversation-runtime-slot.test.tsx` 中调整：

- transport 创建时传入 `onUserMessage`，调用 Provider `previewTitle`。
- `onData` 收到 `{ type: 'data-thread-title', data: { threadId, title } }` 时调用 `applyGeneratedTitle`。
- thread ID 与当前 runtime 已解析 ID 不一致时忽略事件。
- 非法 payload 或其他 data part 被忽略。
- `onFinish` 只调用 `releaseRun`。
- `onError` 只调用 `releaseRun`。
- 不再调用或 mock `autoTitle`、`refreshTitle`，不触发标题 GET。

运行：`pnpm --filter web test -- src/features/chat/conversation-runtime-slot.test.tsx`
预期：失败，Runtime 仍调用旧 `autoTitle`。

- [ ] **步骤 2：实现 Runtime 标题事件消费**

在 `conversation-runtime-slot.tsx`：

- 从 context 获取 `previewTitle`、`applyGeneratedTitle`，删除 `autoTitle`。
- 将 `previewTitle` 传入 `createChatTransport` 的 `onUserMessage`。
- 增加 `onData`，仅处理 `data-thread-title`，校验 `threadId` 和 `title` 均为字符串、且 threadId 与同步 ref 中的已解析 ID 一致后调用 `applyGeneratedTitle`。
- `onFinish` 和 `onError` 仅调用 `releaseRun`。

运行：`pnpm --filter web test -- src/features/chat/conversation-runtime-slot.test.tsx`
预期：通过。

- [ ] **步骤 3：清理集成测试中的旧自动标题用例**

在 `app-shell.test.tsx`、`chat-page.test.tsx`、`conversation-list.test.tsx` 中：

- 删除首轮完成后调用旧自动标题 API 的断言。
- 增加或调整为：首条消息后展示 preview，收到标题事件后显示生成标题。
- 手动改名后收到内置标题事件时，允许生成标题覆盖 manual。
- 断言不出现标题 GET 请求。
- 为所有 `ConversationDTO` 夹具补充合适的 `titleKind`。

运行：`pnpm --filter web test -- src/app/app-shell.test.tsx src/features/chat/chat-page.test.tsx src/features/chat/conversation-list.test.tsx`
预期：通过。

- [ ] **步骤 4：运行完整验证**

运行：

```bash
pnpm --filter @mastra-demo/contracts typecheck
pnpm --filter agent typecheck
pnpm --filter web typecheck
pnpm --filter agent test
pnpm --filter web test
```

预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/mastra/chat-route-settings.test.ts apps/web/src/features/chat/conversation-runtime-slot.tsx apps/web/src/features/chat/conversation-runtime-slot.test.tsx apps/web/src/app/app-shell.test.tsx apps/web/src/app/app-storage-failure.test.tsx apps/web/src/features/chat/chat-page.test.tsx apps/web/src/features/chat/chat-runtime-host.test.tsx apps/web/src/features/chat/chat-runtime-integration.test.tsx apps/web/src/features/chat/conversation-groups.test.ts apps/web/src/features/chat/conversation-list.test.tsx
git commit -m "feat(web): 消费流式会话标题事件"
```

---

### Task 9：全量回归与旧逻辑扫描

**文件：**
- 无新增文件；按验证结果修正前述文件。

**接口：**
- 使用：全部任务产出。

- [ ] **步骤 1：扫描旧自动标题残留**

搜索：

```text
ensureAutoTitle
/conversations/:threadId/title
titleRequestedRef
manualTitleRef
AUTO_TITLE_CHARACTERS
```

预期：仅可能出现在历史设计/计划文档中，源代码和测试中无残留。

- [ ] **步骤 2：运行仓库级验证**

运行：

```bash
pnpm test
pnpm typecheck
pnpm format:check
```

预期：测试、类型检查和格式检查全部通过。

- [ ] **步骤 3：手工功能验收**

启动开发环境，验证：

1. 新会话发送消息后先显示前缀，再显示 Mastra 生成标题。
2. 标题生成期间手动改名，若内置标题随后到达，允许自动标题覆盖，用户可再次改名。
3. 手动改名后执行 OM 压缩，确认 OM 标题替换被 `titlePinned` 拦截。
4. 历史 auto 标题会话再次发言可生成新标题。
5. 旧标题接口返回 404。
6. 网络面板中不出现标题 GET 请求。

- [ ] **步骤 4：提交修正（如有）**

若全量验证产生修正，使用 Conventional Commits 创建新提交；若无修正，不创建空提交。

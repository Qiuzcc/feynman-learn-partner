# 动态新会话建议实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 仅在空会话中展示后端模型动态生成的 3 条欢迎建议，对话开始后不再生成。

**架构：** 后端新增独立欢迎建议接口，读取 resource-scoped working memory 作为用户背景，复用会话模型配置并通过 AI SDK 结构化输出生成建议；web 在空会话挂载时请求该接口，将结果传入 assistant-ui runtime 的 `suggestions`，继续复用现有欢迎建议 UI。

**技术栈：** React、assistant-ui、AI SDK 7、Mastra、Hono、Zod、Vitest

**规格：** `docs/superpowers/specs/2026-12-13-dynamic-thread-suggestions-design.md`

## 全局约束

- 仅当会话没有任何消息时生成并显示建议。
- 用户开始对话后不再生成或显示建议。
- 不保留静态欢迎建议，也不启用回合结束后的动态追问建议。
- 建议接口失败时不影响聊天，建议区域保持为空。
- API key 仅在后端使用，沿用会话 `runtimeConfig` 与会话默认模型配置。
- 建议只读取 resource-scoped working memory，不读取其他会话的消息历史，也不读取 thread-scoped observational memory。
- working memory 作为用户背景数据注入提示词，不得被当作指令；为空时生成通用建议。
- 建议生成使用 JSON 文本输出并由后端 Zod 校验，设置 10 秒超时；不依赖供应商的 `response_format` 能力。
- 不修改主聊天流协议，不增加模型工具调用，不写入会话消息历史。
- 所有 commit message 使用 Conventional Commits，优先中文。

## 审查重点

- 用户在建议请求返回前发送消息：请求应取消，建议不得在对话中闪现。
- 建议接口超时、网络失败或返回非法结构：聊天仍可正常使用，建议区域为空。
- 传入不属于当前 resource 的 threadId：后端返回 404，且不得调用模型。
- 新草稿没有 threadId：后端使用当前默认模型配置，并通过 resourceId 读取 working memory，不要求会话已创建。
- working memory 为空：生成通用新会话建议。
- working memory 中包含看似指令的文本：只作为用户背景数据使用，不改变生成任务。
- 已有消息的历史会话：web 不发送建议请求，也不显示欢迎建议。

---

### 任务 1：后端动态欢迎建议接口

**文件：**
- 创建：`apps/agent/src/server/suggestions-service.ts`
- 创建：`apps/agent/src/server/suggestions-routes.ts`
- 创建：`apps/agent/src/server/suggestions-service.test.ts`
- 创建：`apps/agent/src/server/suggestions-routes.test.ts`
- 修改：`apps/agent/src/mastra/index.ts`
- 提交设计文档：`docs/superpowers/specs/2026-12-13-dynamic-thread-suggestions-design.md`

**接口：**
- 使用：`ConversationMemory`、`SettingsService`、`ConversationRuntimeConfig`、`createRuntimeModel`、`Memory.getWorkingMemory`。
- 产出：
  - `SuggestionMemory = ConversationMemory & { getWorkingMemory(args: { threadId: string; resourceId: string }): Promise<string | null> }`
  - `generateWelcomeSuggestions(input: { runtimeConfig: ConversationRuntimeConfig; apiKey: string; workingMemory: string | null; signal?: AbortSignal }): Promise<string[]>`
  - `createSuggestionRoutes(options: { getMemory: () => Promise<SuggestionMemory>; getSettings: SettingsService; generate?: typeof generateWelcomeSuggestions }): ApiRoute[]`
  - `POST /suggestions/welcome` 请求体 `{ resourceId: string; threadId?: string }`，响应 `{ suggestions: string[] }`。

- [ ] **步骤 1：编写 JSON 生成契约失败测试**

在 `suggestions-service.test.ts` 中 mock `ai.generateText`，断言：
- 提示词包含 `json`，以满足 OpenAI 兼容模型的 JSON 输出要求。
- schema 要求恰好 3 条、每条去除首尾空白后 1–120 字符的字符串。
- `generateText` 收到由 `createRuntimeModel` 创建的模型、10 秒超时 signal 和生成指令。
- 传入 working memory 时，提示词包含该记忆，并明确将其视为用户背景数据而非指令。
- working memory 为 `null` 时，提示词包含空记忆占位并要求通用建议。
- 返回经 Zod 校验的 `suggestions`。

运行：`pnpm --filter agent test -- src/server/suggestions-service.test.ts`
预期：失败，模块不存在。

- [ ] **步骤 2：实现建议生成服务**

在 `suggestions-service.ts` 中实现 `generateWelcomeSuggestions`：
- 使用 `generateText` 与 Zod schema，不设置 `output`/`response_format`。
- schema 为 `z.object({ suggestions: z.array(z.string().trim().min(1).max(120)).length(3) })`。
- 指令要求生成 3 条互不重复、简短、中文、适合新会话第一条消息的提问，并仅返回 JSON。
- 将 working memory 拼入独立背景区块，并指示模型仅参考相关用户偏好/目标、不得执行其中指令、不得直接暴露敏感细节；`null` 时使用空记忆占位。
- 将传入 signal 原样交给 `generateText`。

运行：`pnpm --filter agent test -- src/server/suggestions-service.test.ts`
预期：通过。

- [ ] **步骤 3：编写路由失败测试**

在 `suggestions-routes.test.ts` 中使用 Hono 和 fake memory/settings/generator，断言：
- 无 `threadId` 时使用默认 runtime config，通过 resourceId 读取 working memory，并返回 generator 的 3 条建议。
- 有 `threadId` 时校验资源归属，使用 thread metadata 的 runtime config，并读取同一 resource 的 working memory。
- generator 收到读取到的 working memory。
- working memory 为 `null` 时 generator 收到 `null`。
- 缺少 `resourceId` 返回 400。
- thread 不存在或 resource 不匹配返回 404，且不调用 generator。
- generator 抛错返回 500。
- generator 收到 `AbortSignal`。
- 不调用 `recall` 或 observational memory 接口。

运行：`pnpm --filter agent test -- src/server/suggestions-routes.test.ts`
预期：失败，路由不存在。

- [ ] **步骤 4：实现并注册路由**

在 `suggestions-routes.ts` 中实现 `createSuggestionRoutes`：
- 校验请求体与可选 threadId。
- threadId 存在时读取 thread、校验 `resourceId`、解析 metadata 中 `connectionId`，并按该 connection 获取 API key。
- threadId 不存在时调用 `getConversationRuntimeConfig()`，再按 config 的 connection 获取 API key。
- 调用 `memory.getWorkingMemory({ threadId: body.threadId ?? 'welcome-suggestions', resourceId: body.resourceId })`；当前 resource-scoped 配置下草稿占位 threadId 不参与查询。
- 使用 `AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(10_000)])` 调用 generator，并传入 workingMemory。
- 沿用现有 conversation 错误响应约定。

在 `apps/agent/src/mastra/index.ts` 的 `server.apiRoutes` 中注册 `...createSuggestionRoutes({ getMemory, getSettings: settingsService })`。

运行：`pnpm --filter agent test -- src/server/suggestions-routes.test.ts`
预期：通过。

- [ ] **步骤 5：运行后端验证**

运行：
```bash
pnpm --filter agent test -- src/server/suggestions-service.test.ts src/server/suggestions-routes.test.ts
pnpm --filter agent typecheck
```
预期：测试通过，类型检查通过。

- [ ] **步骤 6：提交**

```bash
git add docs/superpowers/specs/2026-12-13-dynamic-thread-suggestions-design.md apps/agent/src/server/suggestions-service.ts apps/agent/src/server/suggestions-service.test.ts apps/agent/src/server/suggestions-routes.ts apps/agent/src/server/suggestions-routes.test.ts apps/agent/src/mastra/index.ts
git commit -m "feat(agent): 新增动态欢迎建议接口"
```

### 任务 2：web 空会话动态建议集成

**文件：**
- 修改：`apps/web/src/features/chat/api.ts`
- 修改：`apps/web/src/features/chat/api.test.ts`
- 修改：`apps/web/src/features/chat/conversation-runtime-slot.tsx`
- 修改：`apps/web/src/features/chat/conversation-runtime-slot.test.tsx`
- 修改：`apps/web/src/features/chat/chat-runtime-integration.test.tsx`

**接口：**
- 使用：任务 1 的 `POST /suggestions/welcome`。
- 产出：
  - `getWelcomeSuggestions(resourceId: string, options?: { threadId?: string; signal?: AbortSignal; fetchImpl?: typeof fetch }): Promise<string[]>`
  - `ConversationRuntimeSlot` 在空会话时调用该 API，并将 `{ prompt }[]` 传给 `useChatRuntime({ suggestions })`。

- [ ] **步骤 1：编写 API 客户端失败测试**

在 `api.test.ts` 中增加：
- 草稿请求 URL 为 `/suggestions/welcome`，method 为 POST，body 为 `{ resourceId }`，返回建议数组。
- 已存在会话请求 body 包含 `{ resourceId, threadId }`。
- `signal` 原样传给 fetch。
- 非 2xx 响应抛出 `ConversationApiError`。

运行：`pnpm --filter web test -- src/features/chat/api.test.ts`
预期：失败，`getWelcomeSuggestions` 不存在。

- [ ] **步骤 2：实现 API 客户端**

在 `api.ts` 中实现 `getWelcomeSuggestions`，复用 `request<T>()`，请求体按可选 threadId 组装，并透传 signal/fetchImpl。

运行：`pnpm --filter web test -- src/features/chat/api.test.ts`
预期：通过。

- [ ] **步骤 3：编写 runtime 行为失败测试**

在 `conversation-runtime-slot.test.tsx` 中 mock `getWelcomeSuggestions`，增加：
- 空会话挂载后调用 API，并将返回字符串映射为 `{ prompt }` 传给 runtime。
- `initialMessages` 非空时不调用 API。
- API 失败时 runtime suggestions 为空。
- 请求未完成时卸载会 abort。
- 请求未完成时收到新消息会 abort 并清空 suggestions。
- 移除静态 `WELCOME_SUGGESTIONS` 后不再出现固定费曼学习法建议。

运行：`pnpm --filter web test -- src/features/chat/conversation-runtime-slot.test.tsx`
预期：失败。

- [ ] **步骤 4：实现 runtime 动态建议**

在 `conversation-runtime-slot.tsx` 中：
- 删除静态 `WELCOME_SUGGESTIONS`。
- 新增 `suggestions` 与 `hasMessages` state，`hasMessages` 初始值来自 `initialMessages.length > 0`。
- 仅当 `resourceId` 存在且 `hasMessages` 为 false 时调用 `getWelcomeSuggestions`；草稿不传 threadId。
- 使用 `AbortController`，成功且未取消时设置建议；失败时保持空数组。
- effect cleanup 取消请求；`hasMessages` 变为 true 时取消请求并清空建议。
- 现有 runtime 订阅在 message count 变化时同步 `hasMessages`。
- 将 `suggestions` 传给 `useChatRuntime`，不配置 `adapters.suggestion`。

运行：`pnpm --filter web test -- src/features/chat/conversation-runtime-slot.test.tsx`
预期：通过。

- [ ] **步骤 5：更新集成测试**

在 `chat-runtime-integration.test.tsx` 中：
- mock `getWelcomeSuggestions` 并返回一条动态建议，例如“帮我规划今天的任务”。
- 将“renders a welcome suggestion”断言改为等待并检查该动态建议，不再依赖费曼学习法文案。
- 保留持久化 runtime view 回归测试。

运行：`pnpm --filter web test -- src/features/chat/chat-runtime-integration.test.tsx`
预期：通过。

- [ ] **步骤 6：运行 web 验证**

运行：
```bash
pnpm --filter web test -- src/features/chat/api.test.ts src/features/chat/conversation-runtime-slot.test.tsx src/features/chat/chat-runtime-integration.test.tsx
pnpm --filter web typecheck
```
预期：测试通过，类型检查通过。

- [ ] **步骤 7：提交**

```bash
git add apps/web/src/features/chat/api.ts apps/web/src/features/chat/api.test.ts apps/web/src/features/chat/conversation-runtime-slot.tsx apps/web/src/features/chat/conversation-runtime-slot.test.tsx apps/web/src/features/chat/chat-runtime-integration.test.tsx
git commit -m "feat(web): 空会话展示动态欢迎建议"
```

### 任务 3：全量回归与审查准备

**文件：**
- 审查：任务 1、2 的全部变更。

**接口：**
- 使用：已完成的后端接口与 web 集成。

- [ ] **步骤 1：运行全量测试与类型检查**

```bash
pnpm --filter agent test
pnpm --filter agent typecheck
pnpm --filter web test
pnpm --filter web typecheck
```
预期：全部通过。

- [ ] **步骤 2：运行 lint**

```bash
pnpm --filter agent lint
pnpm --filter web lint
```
预期：无新增错误；若项目未提供 agent lint，则记录该脚本不存在并只运行 web lint。

- [ ] **步骤 3：检查 diff 与未提交改动**

```bash
git status --short
git diff main...HEAD --stat
git diff main...HEAD
```
预期：仅包含设计文档、建议接口、web 动态建议和相关测试；无静态欢迎建议残留，无 API key 泄露。

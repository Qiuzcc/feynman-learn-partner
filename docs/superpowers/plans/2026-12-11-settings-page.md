# 设置页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现方案 B 设置页，包括二级子路由、模型管理、Web Search、会话配置、数据库设置存储、一次性迁移和运行时模型接线。

**Architecture:** Agent 端使用现有 LibSQL 数据库保存全部设置，并通过设置 API 提供无密钥快照；Web 端按 `/settings/models`、`/settings/web-search`、`/settings/conversation` 拆分二级路由。新会话在创建时把模型运行配置写入 thread metadata，聊天路由据此构造 RequestContext，动态解析模型、思考强度和上下文压缩阈值。

**Tech Stack:** React 19、TanStack Router、Tailwind/shadcn、Hono、Zod、LibSQL、Mastra Agent/Memory、AI SDK v7、Vitest、Testing Library。

**Spec:** `docs/superpowers/specs/2026-12-11-settings-page-design.md`

## Global Constraints

- 数据库是设置项唯一数据源；运行时不得从 `.env` 或桌面 `settings.json` 回退。
- `.env` 导入只通过一次性脚本执行；设置表非空时脚本必须拒绝运行。
- GET 设置接口不返回 API Key，只返回 `apiKeyConfigured`。
- 添加模型和保存 Web Search 时，由保存接口先测试连接，测试成功才写入；不提供独立测试 API。
- 上下文档位固定为 `200000 / 400000 / 1024000` tokens，默认 `200000`，仅展示不超过模型窗口的档位。
- 自定义模型不配置思考强度，请求时不传思考强度参数；供应商模型 `off / standard / deep` 分别映射为“不传 / `medium` / `high`”。
- 设置页头复用 `PageHeader`，标题为“设置”，无副标题；顶部标签使用二级子路由。
- 模型列表无图标、无表头、无“模型能力”和“状态”列，页面只保留右上角“添加模型”主操作。
- 每个任务结束提交一次，提交信息使用中文 Conventional Commits。
- 每个任务至少运行对应测试、`pnpm --filter agent typecheck` 或 `pnpm --filter web typecheck`，最终执行全量测试、lint 和 build。

## Review Focus

- 空数据库或未配置默认模型时，新会话必须返回明确配置错误，不能偷偷使用环境变量。（Task 7）
- 多模型添加部分失败时，任何模型都不得落库。（Task 2、Task 4）
- 自定义模型请求体不得出现 `reasoningEffort` 或其他思考强度参数。（Task 8、Task 9）
- `500K` 模型只能看到 `200K / 400K`，不能看到 `1M`；未知窗口模型隐藏上下文档位。（Task 1、Task 12）
- API Key 不得出现在 GET 响应、错误信息、日志或测试快照中；编辑时留空不得清空原 Key。（Task 2、Task 3、Task 4）

---

## File Structure

```text
apps/agent/src/
├── server/
│   ├── settings-types.ts
│   ├── provider-presets.ts
│   ├── settings-repository.ts
│   ├── model-connection-tester.ts
│   ├── settings-service.ts
│   ├── settings-routes.ts
│   ├── settings-migration.ts
│   └── *.test.ts
├── scripts/
│   └── import-settings-from-env.ts
└── mastra/
    ├── model-registry.ts
    ├── memory.ts
    ├── agents/personal-assistant.ts
    ├── chat-route.ts
    └── *.test.ts

apps/web/src/
├── features/settings/
│   ├── types.ts
│   ├── api.ts
│   ├── settings-layout.tsx
│   ├── settings-tabs.tsx
│   ├── model-settings.tsx
│   ├── web-search-settings.tsx
│   ├── conversation-settings.tsx
│   ├── add-model-dialog.tsx
│   └── *.test.ts(x)
└── routes/settings/
    ├── route.tsx
    ├── index.tsx
    ├── models.tsx
    ├── web-search.tsx
    └── conversation.tsx

apps/desktop/electron/
├── settings.ts
├── settings.test.ts
└── main.ts
```

### Task 1: 设置领域类型、预设与纯函数

**Files:**
- Create: `apps/agent/src/server/settings-types.ts`
- Create: `apps/agent/src/server/provider-presets.ts`
- Create: `apps/agent/src/server/settings-types.test.ts`
- Create: `apps/web/src/features/settings/types.ts`
- Create: `apps/web/src/features/settings/model-options.ts`
- Create: `apps/web/src/features/settings/model-options.test.ts`

**Interfaces:**
- Produces: `ReasoningLevel = 'off' | 'standard' | 'deep'`、`ModelStatus = 'connected' | 'untested' | 'error'`。
- Produces: `ProviderPreset`、`ModelEntry`、`ModelConnectionSummary`、`SettingsSnapshot`、`SettingsResponse`、`ConversationRuntimeConfig`。
- Produces: `CONTEXT_LIMIT_TIERS = [200_000, 400_000, 1_024_000]`、`DEFAULT_CONTEXT_LIMIT = 200_000`。
- Produces: `getAvailableContextLimits(contextWindow: number | null): number[]`。
- Produces: `PROVIDER_PRESETS: ProviderPreset[]`，至少包含 DeepSeek、GLM、MiniMax、Moonshot、Step。

- [ ] **Step 1: Write failing tests for context tiers and preset shape**

```ts
expect(getAvailableContextLimits(500_000)).toEqual([200_000, 400_000])
expect(getAvailableContextLimits(128_000)).toEqual([])
expect(getAvailableContextLimits(null)).toEqual([])
expect(getAvailableContextLimits(1_024_000)).toEqual(CONTEXT_LIMIT_TIERS)
expect(PROVIDER_PRESETS.map(item => item.id)).toEqual([
  'deepseek', 'glm', 'minimax', 'moonshot', 'step',
])
```

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- settings-types.test.ts && pnpm --filter web test -- model-options.test.ts`
Expected: FAIL because modules/functions do not exist.

- [ ] **Step 3: Implement types, presets, and pure helpers**

在 `settings-types.ts` 定义类型与常量；在 `provider-presets.ts` 集中维护供应商 Base URL、模型清单、上下文窗口、推理档位和 API Key 链接；Web 端 `types.ts` 镜像 API 类型，`model-options.ts` 提供 `getAvailableContextLimits`。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter agent test -- settings-types.test.ts && pnpm --filter web test -- model-options.test.ts && pnpm --filter agent typecheck && pnpm --filter web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server/settings-types.ts apps/agent/src/server/provider-presets.ts apps/agent/src/server/settings-types.test.ts apps/web/src/features/settings/types.ts apps/web/src/features/settings/model-options.ts apps/web/src/features/settings/model-options.test.ts
git commit -m "feat(settings): 新增设置领域类型与模型能力工具"
```

### Task 2: LibSQL 设置仓库

**Files:**
- Create: `apps/agent/src/server/settings-repository.ts`
- Create: `apps/agent/src/server/settings-repository.test.ts`

**Interfaces:**
- Consumes: Task 1 的全部类型与 `CONTEXT_LIMIT_TIERS`。
- Produces: `SettingsRepository`，构造参数 `{ url: string }`。
- Produces: `getSnapshot(): Promise<SettingsSnapshot>`、`isEmpty(): Promise<boolean>`、`getConversationRuntimeConfig(): Promise<ConversationRuntimeConfig>`。
- Produces: `createModels(input: CreateModelsInput): Promise<SettingsSnapshot>`、`updateModel(id: string, input: UpdateModelInput): Promise<SettingsSnapshot>`、`deleteModel(id: string): Promise<SettingsSnapshot>`。
- Produces: `saveWebSearchKey(apiKey: string): Promise<SettingsSnapshot>`、`saveConversationDefaults(input: ConversationDefaultsInput): Promise<SettingsSnapshot>`、`close(): void`。

- [ ] **Step 1: Write failing repository tests**

覆盖：空快照、创建后快照不返回 Key、同供应商同 Base URL 复用连接、删除默认模型被拒绝、保存默认值、未知窗口为 `null`。

```ts
expect(snapshot.connections[0]?.apiKeyConfigured).toBe(true)
expect(JSON.stringify(snapshot)).not.toContain('sk-secret')
await expect(repository.deleteModel(defaultModelId)).rejects.toThrow(/default model/i)
```

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- settings-repository.test.ts`
Expected: FAIL because `SettingsRepository` does not exist.

- [ ] **Step 3: Implement schema and repository**

使用 `@libsql/client` 创建 `app_settings`、`model_connections`、`model_entries` 三张表；`app_settings` 使用单行 `id = 1`；默认模型通过外键引用并阻止删除。多模型创建使用事务，任一失败整体回滚。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter agent test -- settings-repository.test.ts && pnpm --filter agent typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server/settings-repository.ts apps/agent/src/server/settings-repository.test.ts
git commit -m "feat(settings): 新增数据库设置仓库"
```

### Task 3: 保存时连接测试服务

**Files:**
- Create: `apps/agent/src/server/model-connection-tester.ts`
- Create: `apps/agent/src/server/model-connection-tester.test.ts`

**Interfaces:**
- Consumes: `ProviderPreset`、`ModelTestInput`、`ModelTestResult`。
- Produces: `testModelConnections(input: ModelTestInput, fetchImpl?: typeof fetch): Promise<ModelTestResult[]>`。
- Produces: `testWebSearchConnection(apiKey: string, fetchImpl?: typeof fetch): Promise<void>`。

- [ ] **Step 1: Write failing tests**

覆盖：Chat Completions 最小请求成功、401 返回可展示错误且 Key 被脱敏、多模型逐项返回结果、DeepSeek 搜索测试成功/失败。

```ts
expect(fetchImpl).toHaveBeenCalledWith(
  'https://api.example.com/v1/chat/completions',
  expect.objectContaining({ method: 'POST' }),
)
await expect(testWebSearchConnection('sk-secret', failingFetch)).rejects.not.toThrow('sk-secret')
```

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- model-connection-tester.test.ts`
Expected: FAIL because tester does not exist.

- [ ] **Step 3: Implement testers**

模型测试向 `${baseUrl.replace(/\/$/, '')}/chat/completions` 发送 `messages: [{ role: 'user', content: 'ping' }]` 和 `max_tokens: 1`；Web Search 复用 `createDeepSeekClient({ apiKey, fetchImpl }).search({ query: 'connection test', count: 1 })`。所有错误消息对 Key 做脱敏。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter agent test -- model-connection-tester.test.ts && pnpm --filter agent typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server/model-connection-tester.ts apps/agent/src/server/model-connection-tester.test.ts
git commit -m "feat(settings): 新增保存时连接测试服务"
```

### Task 4: 设置服务与 API 路由

**Files:**
- Create: `apps/agent/src/server/settings-service.ts`
- Create: `apps/agent/src/server/settings-routes.ts`
- Create: `apps/agent/src/server/settings-routes.test.ts`
- Modify: `apps/agent/src/mastra/index.ts`
- Modify: `apps/agent/src/mastra/index.test.ts`

**Interfaces:**
- Consumes: Task 2 `SettingsRepository`、Task 3 tester、Task 1 presets/types。
- Produces: `SettingsService`，方法 `getSettings`、`createModels`、`updateModel`、`deleteModel`、`saveWebSearch`、`saveConversationDefaults`、`getConnectionApiKey`。
- Produces: `createSettingsRoutes(service: SettingsService): ApiRoute[]`。
- `GET /settings` 返回 `SettingsResponse`，其中 `providerPresets` 来自 `PROVIDER_PRESETS`。

- [ ] **Step 1: Write failing route tests**

覆盖：GET 不返回 Key；POST 模型先测试后保存；测试失败返回 502 且仓库未写入；PUT Web Search 测试后保存；DELETE 默认模型返回 409；非法上下文档位返回 400。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- settings-routes.test.ts`
Expected: FAIL because routes/service do not exist.

- [ ] **Step 3: Implement service and routes**

沿用 `registerApiRoute`、Zod 与现有错误风格；新增 `SettingsValidationError`、`SettingsConnectionError`、`SettingsConflictError`。保存接口内部调用 tester，成功后才调用 repository。

- [ ] **Step 4: Register routes and run verification**

Run: `pnpm --filter agent test -- settings-routes.test.ts index.test.ts && pnpm --filter agent typecheck`
Expected: PASS；`index.test.ts` 断言包含 `/settings`、`/settings/models`、`/settings/models/:id`、`/settings/web-search`、`/settings/conversation-defaults`。

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server/settings-service.ts apps/agent/src/server/settings-routes.ts apps/agent/src/server/settings-routes.test.ts apps/agent/src/mastra/index.ts apps/agent/src/mastra/index.test.ts
git commit -m "feat(settings): 新增设置服务与 API 路由"
```

### Task 5: 一次性 `.env` 迁移与历史会话补齐

**Files:**
- Create: `apps/agent/src/server/settings-migration.ts`
- Create: `apps/agent/src/server/settings-migration.test.ts`
- Create: `apps/agent/src/scripts/import-settings-from-env.ts`
- Modify: `apps/agent/package.json`

**Interfaces:**
- Produces: `runSettingsMigration(input: { repository: SettingsRepository; memory: ConversationMemory; env: NodeJS.ProcessEnv }): Promise<{ imported: boolean; backfilledThreads: number }>`。
- Produces: package script `"settings:import-env": "tsx src/scripts/import-settings-from-env.ts"`。

- [ ] **Step 1: Write failing migration tests**

覆盖：空设置导入 `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`MODEL_ID`、`DEEPSEEK_API_KEY`；非空设置拒绝；历史 thread 缺少 `metadata.runtimeConfig` 时补齐；已有快照不覆盖。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- settings-migration.test.ts`
Expected: FAIL because migration module does not exist.

- [ ] **Step 3: Implement migration and CLI**

脚本使用 `process.loadEnvFile('.env')` 读取环境，创建临时 repository 和 Memory；调用 `runSettingsMigration`。脚本只允许在设置表为空时导入，完成后输出导入与补齐数量并退出；任何失败返回非零退出码。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter agent test -- settings-migration.test.ts && pnpm --filter agent typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server/settings-migration.ts apps/agent/src/server/settings-migration.test.ts apps/agent/src/scripts/import-settings-from-env.ts apps/agent/package.json
git commit -m "feat(settings): 新增一次性环境配置迁移脚本"
```

### Task 6: 桌面端移除模型配置回退

**Files:**
- Modify: `apps/desktop/electron/settings.ts`
- Modify: `apps/desktop/electron/settings.test.ts`
- Modify: `apps/desktop/electron/main.ts`

**Interfaces:**
- Produces: `buildAgentEnv(input: { port: number; userDataDir: string; corsOrigins: string }): Record<string, string>`。
- Removes: `openaiApiKey` 启动检查、`settings.json` 模型配置注入和“打开配置文件”菜单。

- [ ] **Step 1: Update failing desktop tests**

断言 `buildAgentEnv` 只包含 `PORT`、`CORS_ORIGINS`、`MASTRA_STORAGE_URL`、`KNOWLEDGE_DOCS_DIR`，不包含 `OPENAI_*`、`MODEL_ID`、`DEEPSEEK_API_KEY`。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter desktop test -- settings.test.ts`
Expected: FAIL because old model env mappings remain.

- [ ] **Step 3: Simplify desktop startup**

删除模型 Key 缺失弹窗和配置文件菜单；`startAgentProcess` 不再读取 `settings.json`，只准备运行目录与 Agent 进程环境。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter desktop test -- settings.test.ts && pnpm --filter desktop typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/electron/settings.ts apps/desktop/electron/settings.test.ts apps/desktop/electron/main.ts
git commit -m "refactor(desktop): 移除模型配置运行时回退"
```

### Task 7: 新会话写入运行配置快照

**Files:**
- Modify: `apps/agent/src/server/conversation-service.ts`
- Modify: `apps/agent/src/server/conversation-service.test.ts`
- Modify: `apps/agent/src/server/conversation-routes.ts`
- Modify: `apps/agent/src/server/conversation-routes.test.ts`
- Modify: `apps/agent/src/mastra/index.ts`

**Interfaces:**
- Produces: `ConversationSettingsProvider { getConversationRuntimeConfig(): Promise<ConversationRuntimeConfig> }`。
- Produces: `ConversationConfigurationError`，HTTP 状态 `409`。
- `ConversationService` 构造参数改为 `(memory: ConversationMemory, settings: ConversationSettingsProvider)`。
- `create(resourceId)` 写入 `metadata: { titleSource: 'auto', runtimeConfig }`。

- [ ] **Step 1: Write failing service tests**

覆盖：创建会话时写入完整快照；快照不含 API Key；无默认模型时抛出 `ConversationConfigurationError`；标题逻辑保留原 metadata。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- conversation-service.test.ts`
Expected: FAIL because settings provider is not accepted.

- [ ] **Step 3: Implement snapshot creation and route error mapping**

`conversation-routes.ts` 的 `createConversationRoutes` 增加 `getSettings` 参数；`index.ts` 注入 `SettingsService`；409 错误返回“请先在设置页配置默认模型”。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter agent test -- conversation-service.test.ts conversation-routes.test.ts index.test.ts && pnpm --filter agent typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server/conversation-service.ts apps/agent/src/server/conversation-service.test.ts apps/agent/src/server/conversation-routes.ts apps/agent/src/server/conversation-routes.test.ts apps/agent/src/mastra/index.ts
git commit -m "feat(chat): 为新会话写入模型运行配置快照"
```

### Task 8: 动态模型注册表与上下文阈值

**Files:**
- Create: `apps/agent/src/mastra/model-registry.ts`
- Create: `apps/agent/src/mastra/model-registry.test.ts`
- Modify: `apps/agent/src/mastra/memory.ts`
- Modify: `apps/agent/src/mastra/memory.test.ts`
- Modify: `apps/agent/src/mastra/agents/personal-assistant.ts`
- Modify: `apps/agent/src/mastra/agents/personal-assistant.test.ts`
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc-generator.ts`
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc-generator.test.ts`
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc.ts`
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc.test.ts`
- Modify: `apps/agent/src/mastra/index.ts`

**Interfaces:**
- Produces: `RUNTIME_CONFIG_CONTEXT_KEY = 'conversation-runtime-config'`、`RUNTIME_API_KEY_CONTEXT_KEY = 'runtime-api-key'`。
- Produces: `createRuntimeModel(config: ConversationRuntimeConfig, apiKey: string): MastraModelConfig`。
- Produces: `resolveRuntimeModel({ requestContext }): Promise<MastraModelConfig>`。
- Produces: `toReasoningProviderOptions(config: ConversationRuntimeConfig): Record<string, unknown> | undefined`。
- Produces: `toMemoryOptions(config: ConversationRuntimeConfig): { observationalMemory: { messageTokens: number } }`。
- `createAgentMemory(storage, model)` 保留单例 Memory，但 `model` 使用 `resolveRuntimeModel` 动态函数；每次聊天通过 `memory.options.observationalMemory.messageTokens` 覆盖阈值。
- `createKnowledgeDocGenerator({ createModel })` 的 `createModel(config)` 返回当前会话模型；workflow 从 thread metadata 读取 `runtimeConfig` 并传给 generator。

- [ ] **Step 1: Write failing model registry tests**

覆盖：供应商 `standard -> medium`、`deep -> high`、`off -> undefined`；自定义模型始终 `undefined`；上下文阈值等于快照值；缺少 runtime config 抛出明确错误；知识文档 workflow 使用 thread runtime config 创建模型。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- model-registry.test.ts memory.test.ts personal-assistant.test.ts knowledge-doc-generator.test.ts knowledge-doc.test.ts`
Expected: FAIL because registry does not exist.

- [ ] **Step 3: Implement dynamic model and memory resolution**

`model-registry.ts` 从 RequestContext 读取快照和当前连接 API Key，创建 OpenAI 兼容模型；API Key 不写入 thread metadata。`toMemoryOptions` 把上下文上限转换为每次运行的 observation 阈值。`personal-assistant.ts` 的 `model` 改为函数，`memory` 继续使用单例 `agentMemory`。`knowledge-doc.ts` 把 `runtimeConfig` 纳入 step 数据，`knowledge-doc-generator.ts` 按配置创建 Agent；`index.ts` 不再调用 `createModelFromEnvironment`，统一从数据库设置解析模型。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter agent test -- model-registry.test.ts memory.test.ts personal-assistant.test.ts knowledge-doc-generator.test.ts knowledge-doc.test.ts index.test.ts && pnpm --filter agent typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/model-registry.ts apps/agent/src/mastra/model-registry.test.ts apps/agent/src/mastra/memory.ts apps/agent/src/mastra/memory.test.ts apps/agent/src/mastra/agents/personal-assistant.ts apps/agent/src/mastra/agents/personal-assistant.test.ts apps/agent/src/mastra/workflows/knowledge-doc-generator.ts apps/agent/src/mastra/workflows/knowledge-doc-generator.test.ts apps/agent/src/mastra/workflows/knowledge-doc.ts apps/agent/src/mastra/workflows/knowledge-doc.test.ts apps/agent/src/mastra/index.ts
git commit -m "feat(chat): 支持按会话动态解析模型与上下文阈值"
```

### Task 9: 聊天路由注入 RequestContext

**Files:**
- Modify: `apps/agent/src/mastra/chat-route.ts`
- Create: `apps/agent/src/mastra/chat-route-settings.test.ts`
- Modify: `apps/agent/src/mastra/index.ts`

**Interfaces:**
- Produces: `createChatRoute(getMemory: () => Promise<ConversationMemory>, getSettings: SettingsService): ApiRoute`。
- Handler 解析 `{ messages, memory: { resource, thread } }`，读取 thread `metadata.runtimeConfig`，通过 `getSettings.getConnectionApiKey(connectionId)` 读取当前密钥并写入独立 RequestContext key，再把 `toMemoryOptions(config)` 合并到 `params.memory.options` 后调用 `handleChatStream({ mastra, agentId, version: 'v7', params })`。
- 供应商模型通过 `params.providerOptions` 传入思考强度；自定义模型不传。

- [ ] **Step 1: Write failing chat route tests**

覆盖：runtime config 写入 RequestContext；API Key 只存在于独立 RequestContext key，不进入 metadata；供应商模型生成 `providerOptions.openaiCompatible.reasoningEffort`；自定义模型不包含该字段；thread 不存在返回 404；runtime config 缺失返回 409。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- chat-route-settings.test.ts`
Expected: FAIL because current route does not inject RequestContext.

- [ ] **Step 3: Replace built-in chatRoute handler**

使用 `registerApiRoute('/chat/:agentId', { method: 'POST', handler })`；在 handler 内动态导入 `./index` 获取 `mastra`，避免初始化循环；`index.ts` 调用 `createChatRoute(getMemory, settingsService)`；使用 `createUIMessageStreamResponse` 返回 v7 流。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter agent test -- chat-route-settings.test.ts chat-route.test.ts index.test.ts && pnpm --filter agent typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/chat-route.ts apps/agent/src/mastra/chat-route-settings.test.ts apps/agent/src/mastra/index.ts
git commit -m "feat(chat): 在聊天路由注入会话运行配置"
```

### Task 10: Web 设置 API、二级路由与布局

**Files:**
- Create: `apps/web/src/features/settings/api.ts`
- Create: `apps/web/src/features/settings/api.test.ts`
- Create: `apps/web/src/features/settings/settings-layout.tsx`
- Create: `apps/web/src/features/settings/settings-tabs.tsx`
- Create: `apps/web/src/features/settings/settings-layout.test.tsx`
- Create: `apps/web/src/routes/settings/route.tsx`
- Modify: `apps/web/src/routes/settings/index.tsx`
- Create: `apps/web/src/routes/settings/models.tsx`
- Create: `apps/web/src/routes/settings/web-search.tsx`
- Create: `apps/web/src/routes/settings/conversation.tsx`
- Delete: `apps/web/src/routes/settings/-settings-placeholder.tsx`
- Modify: `apps/web/src/app/app-shell.test.tsx`

**Interfaces:**
- Produces: `getSettings()`、`createModels(input)`、`updateModel(id, input)`、`deleteModel(id)`、`saveWebSearch(input)`、`saveConversationDefaults(input)`。
- Produces: `SettingsLayout`，使用 `PageHeader title="设置" subtitle=""` 和 `PanelToggle`。
- `SettingsTabs` 使用 TanStack `Link`，选中态由 `useLocation` 派生。

- [ ] **Step 1: Write failing API and layout tests**

API 测试断言路径、方法和错误传播；布局测试断言 `/settings` 重定向 `/settings/models`、三个子路由可直接渲染、页头标题居中且无副标题。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter web test -- api.test.ts settings-layout.test.tsx app-shell.test.tsx`
Expected: FAIL because settings feature/routes do not exist.

- [ ] **Step 3: Implement API client and route shell**

复用 `@/lib/request`；删除占位组件；`route.tsx` 渲染布局和 `Outlet`；`index.tsx` 使用 `beforeLoad` 重定向；子路由先渲染最小标题占位，供后续任务替换。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter web test -- api.test.ts settings-layout.test.tsx app-shell.test.tsx && pnpm --filter web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/settings/api.ts apps/web/src/features/settings/api.test.ts apps/web/src/features/settings/settings-layout.tsx apps/web/src/features/settings/settings-tabs.tsx apps/web/src/features/settings/settings-layout.test.tsx apps/web/src/routes/settings apps/web/src/app/app-shell.test.tsx
git commit -m "feat(settings): 新增设置页二级路由与共享布局"
```

### Task 11: 模型管理页面与添加模型弹窗

**Files:**
- Create: `apps/web/src/features/settings/model-settings.tsx`
- Create: `apps/web/src/features/settings/add-model-dialog.tsx`
- Create: `apps/web/src/features/settings/model-settings.test.tsx`
- Create: `apps/web/src/features/settings/add-model-dialog.test.tsx`
- Modify: `apps/web/src/routes/settings/models.tsx`

**Interfaces:**
- Produces: `ModelSettings`，加载 `getSettings()` 并渲染极简模型列表。
- Produces: `AddModelDialog({ open, onClose, onSaved })`。
- `createModels` 是唯一保存动作；弹窗不包含“测试连接”按钮。
- 自定义模式的高级配置只包含 `contextWindow`，不包含思考强度。

- [ ] **Step 1: Write failing component tests**

覆盖：列表无图标、表头、能力列、状态列；页面只有一个添加入口；自定义高级配置只有上下文窗口；保存失败展示错误且保持弹窗；保存成功关闭并刷新列表。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter web test -- model-settings.test.tsx add-model-dialog.test.tsx`
Expected: FAIL because components do not exist.

- [ ] **Step 3: Implement model settings and dialog**

按原型实现卡片、行操作、供应商/自定义双模式、模型多选、API Key 显隐、保存 loading 和错误提示。行操作“测试连接”保留，但添加弹窗不提供独立测试按钮。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter web test -- model-settings.test.tsx add-model-dialog.test.tsx && pnpm --filter web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/settings/model-settings.tsx apps/web/src/features/settings/add-model-dialog.tsx apps/web/src/features/settings/model-settings.test.tsx apps/web/src/features/settings/add-model-dialog.test.tsx apps/web/src/routes/settings/models.tsx
git commit -m "feat(settings): 实现模型管理页面与添加弹窗"
```

### Task 12: Web Search 与会话配置页面

**Files:**
- Create: `apps/web/src/features/settings/web-search-settings.tsx`
- Create: `apps/web/src/features/settings/web-search-settings.test.tsx`
- Create: `apps/web/src/features/settings/conversation-settings.tsx`
- Create: `apps/web/src/features/settings/conversation-settings.test.tsx`
- Modify: `apps/web/src/routes/settings/web-search.tsx`
- Modify: `apps/web/src/routes/settings/conversation.tsx`

**Interfaces:**
- Produces: `WebSearchSettings`，只有“保存”按钮，保存时由 API 自动测试。
- Produces: `ConversationSettings`，消费 `getAvailableContextLimits` 和模型 `reasoningLevels`。
- 非推理模型和自定义模型隐藏思考强度；上下文档位按模型窗口过滤，默认 `200000`。

- [ ] **Step 1: Write failing component tests**

覆盖：Web Search 无测试按钮；保存失败保留输入；`500K` 模型显示 `200K / 400K`；`128K` 模型隐藏上下文档位；自定义模型隐藏思考强度；供应商推理模型显示对应档位。

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter web test -- web-search-settings.test.tsx conversation-settings.test.tsx`
Expected: FAIL because components do not exist.

- [ ] **Step 3: Implement both settings pages**

Web Search 展示 Key、最近状态和保存动作；会话配置实现默认模型、动态思考强度、固定上下文档位、恢复默认和保存。两个字段右侧不显示说明文案。

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm --filter web test -- web-search-settings.test.tsx conversation-settings.test.tsx && pnpm --filter web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/settings/web-search-settings.tsx apps/web/src/features/settings/web-search-settings.test.tsx apps/web/src/features/settings/conversation-settings.tsx apps/web/src/features/settings/conversation-settings.test.tsx apps/web/src/routes/settings/web-search.tsx apps/web/src/routes/settings/conversation.tsx
git commit -m "feat(settings): 实现联网搜索与会话默认配置"
```

### Task 13: 全量回归与手动验收

**Files:**
- Modify: 仅在回归失败时修改必要代码与测试。

**Interfaces:**
- Consumes: Task 1–12 的全部产出。
- Produces: 可发布的设置页功能分支。

- [ ] **Step 1: Run all automated checks**

Run: `pnpm test && pnpm typecheck && pnpm --filter web lint && pnpm build`
Expected: 全部 PASS。

- [ ] **Step 2: Perform manual UI verification**

启动 `pnpm dev`，验证：`/settings` 跳转模型管理；三个子路由刷新与前进/后退；明暗主题；添加模型保存即测试；Web Search 保存即测试；`500K` 与 `1M` 模型档位；自定义模型无思考强度；窄屏标签横向滚动。

- [ ] **Step 3: Verify migration behavior in a temporary database**

运行 `pnpm --filter agent settings:import-env` 两次：第一次导入并补齐历史会话，第二次因设置非空拒绝且不覆盖数据。

- [ ] **Step 4: Fix any regressions and commit**

如果产生代码修改，按最小范围修复后提交：`fix(settings): 修复设置页回归问题`；如果没有修改，不创建空提交。

---

## Self-Review

- Spec 的页面结构、二级路由、模型列表、添加流程、Web Search、会话配置、数据库迁移、历史会话补齐和运行时接线分别由 Task 1–12 覆盖。
- Task 13 覆盖全量自动化与手动验收，不引入新功能。
- 类型与接口在 Task 1、2、7、8、9、10 中保持同名：`ConversationRuntimeConfig`、`SettingsSnapshot`、`SettingsResponse`、`getAvailableContextLimits`、`RUNTIME_CONFIG_CONTEXT_KEY`。
- Review Focus 的五类风险均有关联测试：空配置 Task 7、部分失败 Task 2/4、自定义模型参数 Task 8/9、档位边界 Task 1/12、密钥脱敏 Task 2/3/4。

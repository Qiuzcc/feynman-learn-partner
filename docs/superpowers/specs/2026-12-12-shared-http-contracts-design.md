# 跨应用 HTTP 类型收敛设计

- 日期：2026-12-12
- 状态：待确认
- 范围：新增 `packages/contracts`，迁移 `apps/web` 与 `apps/agent` 之间的 HTTP DTO 和请求类型
- 分支：`feat/shared-http-contracts`

## 1. 背景与目标

`apps/web` 与 `apps/agent` 当前各自维护设置、会话、上下文和知识库相关类型。双方通过 HTTP 交换数据，但没有共享类型来源，字段变化时可能出现生产端与消费端静默不一致。

本次将跨 HTTP 边界的具名 DTO 和请求类型收敛到独立 workspace 包，使两侧直接引用同一份定义。数据库行、Memory、运行时配置、服务依赖和 UI 类型仍保留在各自应用内部。

成功标准：

- 同一 HTTP 契约在 Web 与 Agent 中只有一份类型定义。
- 契约字段变化时，两侧消费代码由 TypeScript 统一检查。
- 不改变任何 API 路径、请求/响应数据结构或运行时行为。
- 不引入运行时依赖、校验逻辑、代码生成或新的构建流程。

## 2. 非目标

- 不重构设置、会话、上下文或知识库业务逻辑。
- 不统一数据库行类型、ORM 类型或存储结构。
- 不迁移 Memory、Context Engine、工作流和服务依赖接口。
- 不迁移 UI Props、组件状态、浏览器 Runtime 或 Hook 类型。
- 不为所有 API 额外引入响应包装类型、Zod schema 或 OpenAPI 生成。
- 不修改 `apps/desktop`。

## 3. 约束

- 使用现有 pnpm workspace，不引入新的包管理器或构建工具。
- 共享包只包含 TypeScript 类型和类型导出，不生成运行时 JavaScript。
- 继续使用两侧现有的 `ai` 版本表达 `UIMessage`，通过类型导入引用。
- 保持现有 `exactOptionalPropertyTypes`、严格类型检查和测试约束。
- 迁移后不在原目录保留兼容性重导出，避免形成第二事实来源。

## 4. 方案比较

### 方案 A：独立纯类型 workspace 包，本次采用

新增 `packages/contracts`，Web 与 Agent 均以 workspace 依赖引用。

优点：职责清晰，两侧共享单一事实来源，类型变化可在两侧同时检查；不改变运行时。缺点：增加一个包和跨包导入。

### 方案 B：Agent 导出类型，Web 引用 Agent

复用 Agent 现有类型目录。

优点：不新增包。缺点：Web 会依赖服务端模块边界，类型包容易混入 Node、Mastra 或数据库实现，且构建工具需要额外处理跨应用源码引用。本次不采用。

### 方案 C：继续各自维护，仅增加契约测试

在两侧增加对象或快照测试。

优点：初期改动少。缺点：测试只能覆盖已枚举字段，仍有两份定义，无法在类型层面消除漂移。本次不采用。

## 5. 包结构

```text
packages/contracts/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts
    ├── settings.ts
    ├── conversations.ts
    ├── context.ts
    ├── knowledge-documents.ts
    └── knowledge-doc-runs.ts
```

包名使用 `@mastra-demo/contracts`。`package.json` 仅通过 `types` 导出指向 `src/index.ts`，不提供运行时入口；`ai` 仅作为 `UIMessage` 的类型依赖。包自身声明 `typescript` 开发依赖并提供 `typecheck` 脚本，并接入根级类型检查。

根 `pnpm-workspace.yaml` 的 packages 增加 `packages/*`，使共享包参与 workspace 链接和锁文件管理。

`packages/contracts/src/index.ts` 按领域统一导出，消费方只从 `@mastra-demo/contracts` 导入，不跨包引用内部文件。

## 6. 迁移范围

### 6.1 设置契约

共享包 `settings.ts` 包含：

- `ReasoningLevel`
- `ModelStatus`
- `ModelTestResult`
- `ProviderModelPreset`
- `ProviderPreset`
- `ModelEntry`
- `ModelConnectionSummary`
- `SettingsSnapshot`
- `SettingsResponse`
- `CreateModelInput`
- `CreateModelsInput`
- `UpdateModelInput`
- `SaveWebSearchInput`
- `SaveConversationDefaultsInput`

命名统一：

- Agent 的 `ConversationDefaultsInput` 改为共享的 `SaveConversationDefaultsInput`。
- `CreateModelsInput.models` 使用共享的 `CreateModelInput[]`。

### 6.2 会话契约

共享包 `conversations.ts` 包含：

- `ConversationDTO`
- `ConversationMessagesPage`
- `ConversationMessagesOptions`

Web 现有 `Conversation` 统一改用 `ConversationDTO`，并更新所有消费代码。

### 6.3 上下文契约

共享包 `context.ts` 包含：

- `ContextUsage`
- `ContextCompactResult`

### 6.4 知识文档契约

共享包 `knowledge-documents.ts` 包含：

- `KnowledgeDocumentSummary`
- `KnowledgeDocumentDetail`
- `KnowledgeDocumentListOptions`

Agent 的 `ListKnowledgeDocumentsOptions` 统一改用上述名称。

### 6.5 知识生成流程契约

共享包 `knowledge-doc-runs.ts` 包含：

- `KnowledgeDocStepStatus`
- `KnowledgeDocStep`
- `KnowledgeDocRun`
- `KnowledgeDocResumePayload`

Agent `resume` 方法参数改用共享的 `KnowledgeDocResumePayload`。

## 7. 保留在应用内部的类型

以下类型不进入共享包：

- Agent：`ConversationRuntimeConfig`、`ModelTestInput`、`InitialSettingsImportInput`。
- Agent：`AppSettingsRow`、`ConnectionRow`、`ModelRow`、`DocumentRow` 等数据库行类型。
- Agent：`ConversationMemory`、`ConversationSettingsProvider`、`ContextMemory`、`ContextOmEngine`、`ContextOmStatus`、`SettingsServiceOptions`、工作流内部类型。
- Web：所有组件 Props、Hook 类型、`ChatRuntimeRegistry`、会话分组和 UI Runtime 类型。
- Web 与 Agent 内联的响应包装对象、仅一侧使用的 API 参数类型。

`ConversationRuntimeConfig` 属于 Agent 运行时快照，不是 HTTP DTO。Web `model-options.test.ts` 中与其有关的重复类型测试删除，因为 Agent `settings-types.test.ts` 已有等价覆盖；Web 保留 `getAvailableContextLimits` 等实际前端逻辑测试。

## 8. 依赖与导入方向

```text
apps/web  ──type import──┐
                         ├──> packages/contracts ──type import──> ai
apps/agent ──type import┘
```

- Web 与 Agent 可以依赖共享包。
- 共享包不得依赖 Web 或 Agent。
- 共享包不得包含业务函数、常量、服务类或运行时校验。
- 所有导入使用 `import type`，确保共享包不进入运行时产物。

## 9. 实施边界

1. 新增共享包及 workspace 依赖，锁定文件同步更新。
2. 将共享类型从原文件迁移到包内，字段和可选性保持现状。
3. 更新 Web 与 Agent 的业务代码、测试和类型导入。
4. 删除原目录中的重复定义，不保留重导出兼容层。
5. 对仅因迁移产生的名称变化，更新全部引用，不改变外部 API 字段。

每个领域可按独立任务提交，但每次提交后对应应用必须保持可类型检查。

## 10. 验收标准

### 类型收敛

- 上述 6 组 HTTP 契约在共享包中各只有一份定义。
- `apps/web` 与 `apps/agent` 不再定义同名的设置、会话、上下文、知识文档和知识生成 DTO。
- 原类型文件仅保留内部类型；Web 的 `features/settings/types.ts` 在完成迁移后删除。
- 共享包不依赖 Web 或 Agent，也不导出运行时值。

### 行为兼容

- API 路径、HTTP 方法、请求字段和响应字段不变。
- 设置页、会话列表、上下文指示器、知识库列表和知识生成流程行为不变。
- `ConversationRuntimeConfig` 等 Agent 内部类型仍停留在原模块。

### 质量验证

- `pnpm --filter @mastra-demo/contracts typecheck` 通过。
- `pnpm typecheck` 通过。
- `pnpm test` 通过。
- `pnpm build` 通过。
- `pnpm format:check` 通过。
- 检查 `apps/web/out` 与 `apps/agent/.mastra/output` 的构建产物，不存在 `@mastra-demo/contracts` 运行时模块；类型导入不得被编译为 JavaScript `import` 或 `require`。

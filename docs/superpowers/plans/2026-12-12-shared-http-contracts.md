# 跨应用 HTTP 类型收敛实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Web 与 Agent 之间重复的 HTTP DTO 和请求类型收敛到纯类型 workspace 包，消除双份维护。

**Architecture:** 新增 `packages/contracts`，按设置、会话、上下文、知识文档和知识生成流程拆分类型文件，仅通过 `types` 导出。Web 与 Agent 直接引用同一份定义，原目录删除重复定义且不保留重导出；内部实现类型继续留在应用内。

**Tech Stack:** pnpm workspace、TypeScript、Vite、Vitest、现有 `ai` 类型

**Spec:** `docs/superpowers/specs/2026-12-12-shared-http-contracts-design.md`

## Global Constraints

- 包名为 `@mastra-demo/contracts`，只包含 TypeScript 类型，不提供运行时入口。
- 所有共享类型导入使用 `import type`。
- 不改变 API 路径、HTTP 方法、请求字段、响应字段或运行时行为。
- 不迁移数据库行、Memory、Context Engine、运行时配置、服务依赖、工作流内部类型或 UI 类型。
- 不在原目录保留兼容性重导出。
- 每个任务结束后提交一个 Conventional Commits 提交，提交信息使用中文。
- 不修改 `apps/desktop`。

## Review Focus

- 可选字段与 `exactOptionalPropertyTypes`：迁移不得把 `?` 改成 `| undefined` 或相反；由各领域现有类型化测试夹具和严格类型检查覆盖。
- `UIMessage` 身份：共享消息分页类型必须继续引用现有 `ai` 包导出，不能复制或换成自定义消息结构；由会话 API 测试和两侧类型检查覆盖。
- 纯类型包运行时消失：构建产物不得出现共享包模块或由其产生的运行时导入；由最终构建与产物检索覆盖。
- 内部类型边界：`ConversationRuntimeConfig`、`ModelTestInput`、Memory 和数据库行类型不得进入共享包；由最终导入检索和 spec 清单核对覆盖。
- 重复定义与陈旧重导出：原目录不得残留同名 DTO 或为重导出保留空文件；由每个领域的定义检索和最终全仓检索覆盖。

---

### Task 1: 建立纯类型契约包

**Files:**
- Create: `packages/contracts/package.json`
- Create: `packages/contracts/tsconfig.json`
- Create: `packages/contracts/src/index.ts`
- Modify: `pnpm-workspace.yaml`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`

**Interfaces:**
- Consumes: 现有根 TypeScript 配置与 pnpm workspace。
- Produces: workspace 包 `@mastra-demo/contracts`，仅提供 `types` 导出；`pnpm --filter @mastra-demo/contracts typecheck` 可用。

- [ ] **Step 1: 建立包骨架**

创建 `packages/contracts/package.json`，设置 `name: "@mastra-demo/contracts"`、`private: true`、`type: "module"`、`exports["."].types: "./src/index.ts"`、`scripts.typecheck: "tsc --noEmit"`。声明 `ai: "^7.1.1"` 依赖和 `typescript: "^7.0.2"` 开发依赖。创建继承根 `tsconfig.base.json` 的 `tsconfig.json`，设置 `noEmit: true`，包含 `src/**/*.ts`。创建仅含 `export {}` 的 `src/index.ts`。

- [ ] **Step 2: 接入 workspace 与根脚本**

在 `pnpm-workspace.yaml` 的 packages 中增加 `packages/*`。在根 `package.json` 的 `typecheck` 最前面增加 `pnpm --filter @mastra-demo/contracts typecheck &&`。在 `apps/web/package.json` 与 `apps/agent/package.json` 的 dependencies 中增加 `"@mastra-demo/contracts": "workspace:*"`。

- [ ] **Step 3: 更新锁文件并验证包**

Run: `pnpm install`
Expected: workspace 链接建立，`pnpm-lock.yaml` 更新，无版本冲突。

Run: `pnpm --filter @mastra-demo/contracts typecheck`
Expected: PASS，无输出错误。

- [ ] **Step 4: 提交**

```bash
git add packages/contracts pnpm-workspace.yaml package.json apps/web/package.json apps/agent/package.json pnpm-lock.yaml
git commit -m "build(contracts): 建立跨应用纯类型契约包"
```

### Task 2: 收敛设置契约

**Files:**
- Create: `packages/contracts/src/settings.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify Web: `apps/web/src/features/settings/api.ts`、`add-model-dialog.tsx`、`model-settings.tsx`、`conversation-settings.tsx`、`web-search-settings.tsx` 及对应测试、`model-options.test.ts`
- Delete: `apps/web/src/features/settings/types.ts`
- Modify Agent: `apps/agent/src/server/settings-types.ts`、`model-connection-tester.ts`、`provider-presets.ts`、`settings-repository.ts`、`settings-service.ts`、`settings-types.test.ts`、`settings-routes.test.ts`、`settings-repository.test.ts`、`model-connection-tester.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `@mastra-demo/contracts` 包。
- Produces: `ReasoningLevel`、`ModelStatus`、`ModelTestResult`、`ProviderModelPreset`、`ProviderPreset`、`ModelEntry`、`ModelConnectionSummary`、`SettingsSnapshot`、`SettingsResponse`、`CreateModelInput`、`CreateModelsInput`、`UpdateModelInput`、`SaveWebSearchInput`、`SaveConversationDefaultsInput`。

- [ ] **Step 1: 先迁移消费导入，建立失败检查**

将 Web 设置业务代码和测试中对 `./types` 的类型导入改为从 `@mastra-demo/contracts` 导入；将 Agent 设置代码中对共享类型的导入改为同一包。请求类型统一使用 `SaveConversationDefaultsInput`，`CreateModelsInput.models` 使用 `CreateModelInput[]`。`ConversationRuntimeConfig` 仍从 Agent `./settings-types` 导入。

Run: `pnpm typecheck`
Expected: FAIL，错误指向共享包尚未导出的设置类型或原文件仍然导出旧类型。

- [ ] **Step 2: 添加共享设置类型并删除重复定义**

在 `packages/contracts/src/settings.ts` 按 spec 第 6.1 节创建全部类型，字段、可选性和字面量保持当前定义。在 `src/index.ts` 导出该模块。删除 Web `features/settings/types.ts`。Agent `settings-types.ts` 仅保留 `ConversationRuntimeConfig`、`CONTEXT_LIMIT_TIERS`、`DEFAULT_CONTEXT_LIMIT`、`getAvailableContextLimits`，其中 `ReasoningLevel` 从共享包类型导入。

- [ ] **Step 3: 清理 Web 重复运行时类型测试**

从 `apps/web/src/features/settings/model-options.test.ts` 删除 `ConversationRuntimeConfig` 与 `ReasoningLevel` 导入及 `describe('ConversationRuntimeConfig')`，保留 `getAvailableContextLimits` 和默认档位测试。Agent `settings-types.test.ts` 继续覆盖运行时配置类型。

- [ ] **Step 4: 验证设置领域**

Run: `pnpm --filter web test src/features/settings`
Expected: PASS。

Run: `pnpm --filter agent test src/server/settings-types.test.ts src/server/settings-routes.test.ts src/server/settings-repository.test.ts src/server/model-connection-tester.test.ts`
Expected: PASS。

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/contracts/src/settings.ts packages/contracts/src/index.ts apps/web/src/features/settings apps/agent/src/server
git commit -m "refactor(contracts): 收敛设置 HTTP 类型"
```

### Task 3: 收敛会话与上下文契约

**Files:**
- Create: `packages/contracts/src/conversations.ts`
- Create: `packages/contracts/src/context.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify Web: `apps/web/src/features/chat/api.ts`、`conversations-provider.tsx`、`conversation-groups.ts`、`conversation-list.tsx`、`assistant-ui/elements/context-usage.aui.tsx` 及对应测试、`apps/web/src/app/app-shell.test.tsx`、`chat-page.test.tsx`
- Modify Agent: `apps/agent/src/server/conversation-service.ts`、`context-service.ts` 及对应测试

**Interfaces:**
- Consumes: Task 1 的共享包。
- Produces: `ConversationDTO`、`ConversationMessagesPage`、`ConversationMessagesOptions`、`ContextUsage`、`ContextCompactResult`。

- [ ] **Step 1: 先迁移消费导入，建立失败检查**

Web 与 Agent 的相关代码和测试改为从 `@mastra-demo/contracts` 导入上述类型。Web 所有 `Conversation` 引用统一改名 `ConversationDTO`，包括 API 返回类型、Provider、列表、分组和测试夹具。

Run: `pnpm typecheck`
Expected: FAIL，错误指向尚未创建的会话/上下文共享类型或旧定义。

- [ ] **Step 2: 添加共享类型并删除两侧定义**

创建 `conversations.ts` 与 `context.ts`。`ConversationMessagesPage.messages` 使用 `import type { UIMessage } from 'ai'` 导出的 `UIMessage[]`，其余字段保持当前结构。在 `index.ts` 导出两个模块。删除 Web `chat/api.ts` 和 Agent `conversation-service.ts`、`context-service.ts` 中对应的类型声明，仅保留函数、类和内部类型。

- [ ] **Step 3: 验证会话与上下文领域**

Run: `pnpm --filter web test src/features/chat src/app/app-shell.test.tsx`
Expected: PASS。

Run: `pnpm --filter agent test src/server/conversation-service.test.ts src/server/conversation-service.integration.test.ts src/server/conversation-routes.test.ts src/server/context-service.test.ts src/server/context-routes.test.ts`
Expected: PASS。

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 4: 提交**

```bash
git add packages/contracts/src/conversations.ts packages/contracts/src/context.ts packages/contracts/src/index.ts apps/web/src/features/chat apps/web/src/app/app-shell.test.tsx apps/agent/src/server
git commit -m "refactor(contracts): 收敛会话与上下文 HTTP 类型"
```

### Task 4: 收敛知识文档契约

**Files:**
- Create: `packages/contracts/src/knowledge-documents.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify Web: `apps/web/src/features/knowledge-base/api.ts`、`knowledge-page.tsx`、`document-page.tsx`、`document-editor.tsx`、`document-list.tsx` 及对应测试
- Modify Agent: `apps/agent/src/server/knowledge-document-repository.ts`、`knowledge-document-service.ts` 及对应测试

**Interfaces:**
- Consumes: Task 1 的共享包。
- Produces: `KnowledgeDocumentSummary`、`KnowledgeDocumentDetail`、`KnowledgeDocumentListOptions`。

- [ ] **Step 1: 先迁移消费导入，建立失败检查**

Web 与 Agent 的知识文档代码和测试改为从 `@mastra-demo/contracts` 导入上述类型。Agent 的 `ListKnowledgeDocumentsOptions` 统一改名 `KnowledgeDocumentListOptions`，更新服务、仓储和测试引用。

Run: `pnpm typecheck`
Expected: FAIL，错误指向尚未创建的知识文档共享类型或旧定义。

- [ ] **Step 2: 添加共享类型并删除两侧定义**

创建 `knowledge-documents.ts`，保持摘要、详情和列表选项字段现状。在 `index.ts` 导出该模块。删除 Web `knowledge-base/api.ts` 与 Agent `knowledge-document-repository.ts` 中对应的类型声明。Agent `DocumentRow` 继续保留在仓储文件内部。

- [ ] **Step 3: 验证知识文档领域**

Run: `pnpm --filter web test src/features/knowledge-base`
Expected: PASS。

Run: `pnpm --filter agent test src/server/knowledge-document-repository.test.ts src/server/knowledge-document-service.test.ts src/server/knowledge-document-routes.test.ts`
Expected: PASS。

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 4: 提交**

```bash
git add packages/contracts/src/knowledge-documents.ts packages/contracts/src/index.ts apps/web/src/features/knowledge-base apps/agent/src/server/knowledge-document-repository.ts apps/agent/src/server/knowledge-document-service.ts apps/agent/src/server/knowledge-document-repository.test.ts apps/agent/src/server/knowledge-document-service.test.ts apps/agent/src/server/knowledge-document-routes.test.ts
git commit -m "refactor(contracts): 收敛知识文档 HTTP 类型"
```

### Task 5: 收敛知识生成流程契约并做全量验证

**Files:**
- Create: `packages/contracts/src/knowledge-doc-runs.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify Web: `apps/web/src/features/knowledge-doc/api.ts`、`use-knowledge-doc-run.ts`、`knowledge-doc-steps.ts`、`knowledge-doc-panel.tsx`、`knowledge-doc-exchange.tsx` 及对应测试
- Modify Agent: `apps/agent/src/server/knowledge-doc-service.ts`、`knowledge-doc-routes.ts` 及对应测试

**Interfaces:**
- Consumes: Task 1 的共享包。
- Produces: `KnowledgeDocStepStatus`、`KnowledgeDocStep`、`KnowledgeDocRun`、`KnowledgeDocResumePayload`。

- [ ] **Step 1: 先迁移消费导入，建立失败检查**

Web 与 Agent 的知识生成代码和测试改为从 `@mastra-demo/contracts` 导入上述类型。Agent `KnowledgeDocService.resume` 的参数使用 `KnowledgeDocResumePayload`。

Run: `pnpm typecheck`
Expected: FAIL，错误指向尚未创建的知识生成共享类型或旧定义。

- [ ] **Step 2: 添加共享类型并删除两侧定义**

创建 `knowledge-doc-runs.ts`，保持步骤状态、步骤 ID、运行状态和恢复参数字段现状。在 `index.ts` 导出该模块。删除 Web `knowledge-doc/api.ts` 与 Agent `knowledge-doc-service.ts` 中对应的类型声明。Agent 工作流内部类型继续保留在原文件。

- [ ] **Step 3: 验证知识生成领域**

Run: `pnpm --filter web test src/features/knowledge-doc`
Expected: PASS。

Run: `pnpm --filter agent test src/server/knowledge-doc-service.test.ts src/server/knowledge-doc-routes.test.ts src/mastra/workflows/knowledge-doc.test.ts`
Expected: PASS。

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 4: 检查类型边界与重复定义**

Run: `rg -n "^export type (ReasoningLevel|ModelStatus|ModelTestResult|ProviderModelPreset|ProviderPreset|ModelEntry|ModelConnectionSummary|SettingsSnapshot|SettingsResponse|ConversationDTO|ConversationMessagesPage|ContextUsage|ContextCompactResult|KnowledgeDocumentSummary|KnowledgeDocumentDetail|KnowledgeDocStepStatus|KnowledgeDocStep|KnowledgeDocRun)" apps/web apps/agent`
Expected: 无输出。

Run: `rg -n "ConversationRuntimeConfig|ModelTestInput|InitialSettingsImportInput|ConversationMemory|ContextMemory|DocumentRow" packages/contracts`
Expected: 无输出。

- [ ] **Step 5: 执行全量质量验证**

Run: `pnpm --filter @mastra-demo/contracts typecheck`
Expected: PASS。

Run: `pnpm typecheck`
Expected: PASS。

Run: `pnpm test`
Expected: PASS。

Run: `pnpm build`
Expected: PASS。

Run: `rg -n "@mastra-demo/contracts" apps/web/out apps/agent/.mastra/output`
Expected: 无输出，确认共享包未进入运行时产物。

Run: `pnpm format:check`
Expected: PASS；若仅计划涉及文件存在格式问题，运行 `pnpm exec prettier --write <相关文件>` 后重新检查。

- [ ] **Step 6: 提交**

```bash
git add packages/contracts/src/knowledge-doc-runs.ts packages/contracts/src/index.ts apps/web/src/features/knowledge-doc apps/agent/src/server/knowledge-doc-service.ts apps/agent/src/server/knowledge-doc-routes.ts apps/agent/src/server/knowledge-doc-service.test.ts apps/agent/src/server/knowledge-doc-routes.test.ts
git commit -m "refactor(contracts): 收敛知识生成流程 HTTP 类型"
```

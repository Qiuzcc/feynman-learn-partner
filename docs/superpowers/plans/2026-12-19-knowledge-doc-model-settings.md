# 知识文档工作流模型设置实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区逐任务实现，使用复选框跟踪。

**目标**　统一切换跟随会话与单独设置，并让大纲、正文使用对应模型及思考强度。

**架构**　用户设置保存偏好，后端在启动时确定两步实际绑定并写入任务记录，恢复时使用绑定。Web 通过已有版本化设置接口读写，无额外依赖。

**技术栈**　TypeScript、React、TanStack Router、Hono、Drizzle、PostgreSQL、Mastra。

**规格**　[设计](../specs/2026-12-19-knowledge-doc-model-settings-design.md) 和[已确认的原型](../../prototypes/knowledge-doc-workflow-settings.html)。

## 全局约束

沿用现有模块方向和用户归属校验。配置与任务记录只保存模型引用及强度，凭据只在服务端按需读取。默认跟随当前会话，单独设置同时提交两步，切回跟随清空偏好。普通聊天及历史任务兼容。使用仓库 pnpm 版本及隔离测试库。

## 审查重点

- 已有用户升级后自动跟随当前会话。
- 切换模型后强度必须是该模型支持的值。
- 跨用户或残缺配置不能写入，失效引用不自动替换。
- 修改设置和重启后，等待确认的任务仍使用启动时配置。
- 取消更改不丢失已保存配置，确认切回跟随后清除单独设置。

---

### Task 1：设置持久化

**文件与接口**　从 `packages/contracts/src/settings.ts` 公开 `WorkflowModels`，使用 `mode: 'follow' | 'custom'` 区分两种结构。由 `apps/agent/src/db/schema.ts` 和 `apps/agent/drizzle/` 保存用户偏好，`apps/agent/src/api/routes/settings.ts` 接入 `PUT /settings/workflow-models`，`apps/agent/src/services/settings/settings.ts` 提供 `saveWorkflowModels(version: number, input: WorkflowModels): Promise<View>`。

- [x] 在 `apps/agent/tests/integration/api/settings.integration.ts` 验证 `assert.deepEqual(before.workflowModels, { mode: 'follow' })`、两步校验、跨用户、删除限制及清除。
- [x] 先运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/settings.integration.ts` 确认缺失设置。
- [x] 实现归属、能力和版本校验，生成迁移并重跑上述测试至通过。
- [x] 提交 `feat(settings): 保存知识文档工作流的分阶段模型偏好`。

### Task 2：执行和恢复

**文件与接口**　`apps/agent/src/runtime/runtime.ts` 提供 `bindWorkflowModels(owner, threadId)` 返回 outline、document 两个 Binding。更新 `apps/agent/src/services/document/{documents,workflow}.ts`、`apps/agent/src/services/settings/settings.ts`、`apps/agent/src/db/schema.ts` 和迁移以保存与校验引用。由 `apps/agent/src/runtime/mastra.ts` 注入 `apps/agent/src/mastra/workflows/knowledge-doc-generator.ts` 的请求选项。

- [x] 扩展 `apps/agent/tests/integration/api/workflow.integration.ts`，断言 `assert.equal(call.body.reasoning_effort, 'high')` 及第二阶段使用指定模型与 medium，覆盖切换配置和恢复。
- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/workflow.integration.ts` 确认请求未传递强度。
- [x] 在登记时固定两步引用，兼容旧任务，处理任一步模型失效。复用会话参数映射，运行上述测试及类型检查至通过。
- [x] 提交 `feat(agent): 按任务保存并应用大纲和正文的模型与思考强度`。

### Task 3：工作流设置页

**文件与接口**　增加 `apps/web/src/routes/settings/workflow.tsx`、`apps/web/src/features/settings/workflow-settings.tsx`，更新同目录的 api、settings-tabs、settings-route-storage、models/model-settings，接入 `apps/web/src/app/workspace/use-auth-navigation.ts` 和生成的路由树。使用 `saveWorkflowModels(version, input)` 和 useSettingsForm。

- [x] 新增 `apps/web/src/features/settings/workflow-settings.test.tsx`，验证 `expect(save).toBeDisabled()`、分阶段选择、取消、恢复跟随及模型能力。补充路由及删除保护测试。
- [x] 运行 `pnpm --filter web exec vitest run src/features/settings` 确认缺失页面，再实现已确认的原型。
- [x] 重跑测试，执行 `pnpm typecheck` 和 `pnpm test` 并核对浏览器布局和交互。
- [x] 提交 `feat(web): 增加知识文档工作流模型设置页`。

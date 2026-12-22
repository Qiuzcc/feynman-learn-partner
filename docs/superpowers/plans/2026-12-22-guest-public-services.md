# 统一游客体验与公共 AI 服务实现计划

> **面向代理式工作者**　使用 superpowers:executing-plans 在当前工作区顺序实施。步骤使用复选框（`- [ ]`）跟踪。

**目标**　新用户可以免注册完成提问、生成文档、复述和导出，运营方能按服务控制公共用量，登录后只使用个人配置。

**架构**　Better Auth 负责身份，匿名与正式工作区共享原有用户归属和执行权。后端在解析服务时选定唯一凭据来源，在外部调用前用 PostgreSQL 原子预占。Web 由应用层协调首次意图、转场和失效，功能页面保留自己的内容和错误状态。

**技术栈**　Node.js 24、pnpm 11.28.5、TypeScript、Better Auth 1.7.30、Hono / OpenAPI / RPC、Mastra、Drizzle、PostgreSQL 17、React、TanStack Router、Vitest、Node Test、Playwright、Electron。

**规格**　[已确认的设计](../specs/2026-12-22-guest-public-services-design.md) · [已确认的 15 个原型场景](../prototypes/2026-12-22-guest-public-services.html)。两者随计划交付。原型的模拟数据、演示工具不进入产品。

## 全局约束

- 先读 `AGENTS.md`、`docs/superpowers/specs/2026-12-22-guest-public-services-design.md`，Web 任务再读 `apps/web/AGENTS.md`、`apps/web/ARCHITECTURE.md`。基线 `main@e7a9bfb`。执行前记录 `git status --short`、`git diff --cached --stat`、`git rev-parse HEAD`，在当前工作区使用 `feat/guest-public-services`，不创建 worktree、不派子代理。只编制计划时不切分支、不提交。
- 已批准 L3 范围为匿名鉴权、`services/guest` 生命周期与用量、公共配置与只读模型绑定、运行时注入、HTTP/SSE/WS 协议、Scope 与应用层跨功能协调、下载复用、部署透传。无新增第三方依赖、依赖规则豁免、Redis、公共服务开关、记录迁移、注册赠额或正式用户引导。其他架构变更未获批准。
- 业务只信任服务端 `Owner = {userId, resourceId, kind: 'anonymous' | 'member'}`，`resourceId = userId`。保留 Cookie、Origin、`X-Expected-User-Id`、WebSocket 首帧、版本号、事务、线程执行权和用户联合外键。正式账号不回退公共服务。禁止把密钥、原文、音频或转写写入日志或观测。仅用合成凭据、模拟厂商、独立测试库，不访问生产环境。
- 后端由 `api/server.ts` 装配，`services/guest` 不反向引用路由或 Mastra。Web 的 `app` 或路由组装功能，其他功能不导入聊天内部。共享 UI 不感知账号，`components/assistant-ui` 只依赖本模块、第三方、`components/ui` 和 `lib/utils` 的 cn。所有异步结果跟随 Scope 和取消信号。不手改路由树与 RPC 生成物。涉及模块职责调整时同步 `apps/web/ARCHITECTURE.md`。
- 身份、计量和清理全部通过后才挂载建号入口，部署配置最后开放。注册开关只管正式注册。游客模型菜单不放登录按钮，任何正常状态均不显示额度、容量进度或预警。只有用户操作受阻时才提示，历史和导出可用。切换前提醒一次，登录成功后不继承游客内容。
- 所有命令在仓库根运行。`pnpm db:test:up` 后使用 `apps/agent/tests/helpers/postgres.ts` 检查的 `feynman-learn-partner-test`、`127.0.0.1:5433`，串行运行集成测试。先记录 `pnpm typecheck`、`pnpm test` 基线。每项先执行目标测试确认行为缺失，环境错误不能算预期失败。绿灯后按任务复核边界与差异，已有失败单列。
- 路径前缀在本节和各简报一致。`A` = `apps/agent/src`，`G` = `A/services/guest`，`S` = `A/services/settings`，`R` = `A/api/routes`，`T` = `apps/agent/tests`，`I` = `T/integration/api`，`U` = `T/integration/auth`，`D` = `apps/agent/drizzle`，`C` = `packages/contracts/src`，`W` = `apps/web/src`，`F` = `W/features`，`H` = `F/chat`。`Db` 表示 `BackendPools['db']`，`Tx` 为其事务回调参数类型，`Scope` 沿用 `W/lib/workspace.ts`。每个任务先对照规格中对应小节，沿用上游类型。前缀 `+` 是新增标识，不是路径的一部分。
- 按每项列出的路径和本计划当项勾选记录精确暂存，禁止全量暂存。首次执行将本计划、已确认规格与原型一并纳入 Task 1。每项将展开后的实际变更路径及本计划放在 shell 数组 `task_files`，执行 `git add -A -- "${task_files[@]}"`，核对 `git diff --cached --check` 和 `git diff --cached --stat`。提交命令限定这些路径，保留无关暂存内容。文件中混有用户修改时按块隔离，不能把无关改动带入提交。执行完整计划时每项一个提交，不推送、不发布。

## 审查重点

1. 用户按回车后立即双击，两标签同时验证身份。只提交本次意图一次，不把问题带入其他账号。由 Task 7、14、15、20 验证。
2. 仍有游客记录时，运维撤掉配置，用户刷新后想下载。已有记录可读，只有下一次受限操作触发提示。由 Task 5、12、17、20 验证。
3. 切换登录时有未保存编辑，用户关闭弹窗或输错密码。焦点、草稿和原 Scope 保留，成功后其他标签页不再显示旧数据。由 Task 6、13、15、20 验证。
4. 多实例争用最后一次调用，或录音跨日恰逢断线。请求不超发、不重复结算，已确认转写可以评估。由 Task 4、9、10、18 验证。
5. 模型轮换或进程重启遇到挂起工作流、旧备份和待清理账号。旧文档可读，凭据来源不变，恢复和清理都不会触碰正式账号。由 Task 2、5、8、11、19 验证。

## 文件与交付边界

下表先按交付物标明文件归属。每项列出完整文件清单及测试。`+` 表示新增，其他为修改或复用。任务号也就是建议提交顺序。

| Task | 文件和职责 | 依赖 |
| --- | --- | --- |
| 1 | 解析公共服务配置 · `+A/config/public-services.ts`、`A/config/env.ts`、`A/api/server.ts`、`S/ai-service-model-presets.ts`、`S/provider-presets.ts`、`A/main.ts` | — |
| 2 | 迁移匿名身份、模型来源与用量表 · `A/db/schema.ts`、`S/verify-credentials.ts`、`+D/0019_guest_public_services.sql`、`+D/meta/0019_snapshot.json`、`D/meta/_journal.json` | 1 |
| 3 | 统一身份解析与匿名工作区状态 · `A/auth/auth.ts`、`A/auth/identity.ts`、`+G/workspaces.ts`、`A/api/server.ts`、`R/system.routes.ts`、`R/errors.test.ts`、`A/api/middleware/access.ts`、`T/helpers/auth.ts`、`+T/helpers/guest.ts`、`W/lib/http/rpc.type-test.ts` | 2 |
| 4 | 实现双重额度与预占结算 · `+G/usage.ts`、`+G/errors.ts`、`+G/limits.ts` | 1–3 |
| 5 | 建立只读公共模型绑定和计量传输 · `+S/public-services.ts`、`+G/metered-fetch.ts`、`S/settings.ts`、`S/ai-services.ts`、`S/speech.ts`、`A/runtime/runtime.ts`、`A/runtime/mastra.ts`、`A/mastra/models/model-registry.ts`、`A/mastra/tools/bailian-search.ts`、`A/mastra/tools/deepseek-client.ts`、`A/mastra/tools/search-client.ts`、`A/api/server.ts`、`S/settings-types.ts` | 1–4 |
| 6 | 隔离游客权限并安全切换正式身份 · `A/auth/auth.ts`、`A/auth/identity.ts`、`A/api/middleware/access.ts`、`A/api/server.ts`、`G/workspaces.ts`、`T/helpers/guest.ts`、`T/helpers/auth.ts` | 2–5 |
| 7 | 聊天、工具和记忆共用额度并保留输入 · `+C/public-service.ts`、`C/index.ts`、`A/api/openapi.ts`、`R/chat.ts`、`R/context.routes.ts`、`R/conversations.ts`、`R/conversations.routes.ts`、`A/runtime/runtime.ts`、`A/runtime/mastra.ts`、`A/mastra/agents/personal-assistant.ts`、`A/mastra/memory/memory.ts`、`A/mastra/tools/web-search.ts`、`A/mastra/tools/web-fetch.ts`、`A/services/conversation/latest-user-edit.ts`、`A/services/context/context-service.ts`、`A/api/middleware/access.ts`、`G/errors.ts`、`A/schemas/conversations.ts` | 4–6 |
| 8 | 文档容量与可恢复的知识工作流 · `A/services/document/documents.ts`、`A/services/document/workflow.ts`、`A/mastra/workflows/knowledge-doc.ts`、`A/mastra/workflows/knowledge-doc-generator.ts`、`A/schemas/documents.ts`、`A/schemas/workflows.ts`、`R/documents.ts`、`R/documents.routes.ts`、`R/workflows.ts`、`R/workflows.routes.ts`、`A/api/middleware/access.ts`、`G/limits.ts` | 2、5–7 |
| 9 | 语音分段预占与到限封存 · `C/retelling-stream.ts`、`R/retelling-stream.ts`、`A/services/retelling/sessions.ts`、`A/api/server.ts`、`A/api/middleware/access.ts`、`+G/speech-usage.ts`、`G/usage.ts` | 4–7 |
| 10 | 复述评估按版本复用并准确传递失败 · `R/retellings.ts`、`R/retellings.routes.ts`、`A/services/retelling/reports.ts`、`A/services/retelling/assessment.ts`、`A/services/retelling/sessions.ts`、`A/services/retelling/finish.ts`、`A/api/middleware/access.ts`、`A/schemas/retellings.ts` | 5、7、9 |
| 11 | 回收失效游客及 Mastra 状态 · `+G/cleanup.ts`、`+A/mastra/storage/guest-cleanup.ts`、`G/workspaces.ts`、`A/runtime/mastra.ts`、`A/api/server.ts`、`A/services/execution/execution.ts`、`A/observability/exporter.ts` | 3–10 |
| 12 | 挂载受控建号和公共能力接口 · `+R/guest.routes.ts`、`A/api/server.ts`、`A/api/middleware/access.ts`、`A/api/rpc.ts`、`G/workspaces.ts`、`G/limits.ts`、`S/public-services.ts`、`W/lib/http/rpc.type-test.ts`、`T/helpers/guest.ts` | 1–11 |
| 13 | Web 会话、客户端错误与只读能力 · `F/auth/api.ts`、`F/auth/session.ts`、`F/auth/session-provider.tsx`、`W/lib/workspace.ts`、`W/lib/storage/workspace-storage.ts`、`W/lib/http/request.ts`、`W/lib/http/rpc-types.ts`、`W/lib/http/workspace-fetch.ts`、`W/test/scope.ts`、`W/test/workspace-scope.tsx`、`+W/lib/http/public-services.ts`、`apps/web/ARCHITECTURE.md`、`W/components/workspace/workspace-scope.tsx` | 3、7、12 |
| 14 | 首次操作建号和一次性发送 · `F/auth/guest-home.tsx`、`F/auth/auth-context.ts`、`+F/auth/guest-intent.ts`、`W/app/workspace/use-workspace-lifecycle.ts`、`W/app/workspace/use-auth-navigation.ts`、`W/app/workspace/workspace-gate.tsx`、`W/app/workspace/draft-transfer.tsx`、`W/app/providers/workspace-providers.tsx`、`W/app/app-shell.tsx`、`W/app/app-sidebar.tsx`、`H/conversations/use-draft-conversation.ts`、`H/conversations/conversations-provider.tsx`、`H/runtime/conversation-runtime-slot.tsx`、`F/settings/models/use-model-options.ts`、`W/routes/index.tsx`、`apps/web/ARCHITECTURE.md`、`F/auth/session.ts` | 7、12、13 |
| 15 | 游客侧栏、登录前提醒与原地返回 · `W/app/app-sidebar.tsx`、`W/app/app-shell.tsx`、`W/app/workspace/workspace-gate.tsx`、`W/app/workspace/use-auth-navigation.ts`、`W/app/workspace/use-workspace-lifecycle.ts`、`F/auth/auth-dialog.tsx`、`F/auth/api.ts`、`+F/auth/guest-switch-dialog.tsx`、`F/settings/settings-tabs.tsx`、`F/settings/settings-layout.tsx`、`W/routes/settings/route.tsx`、`W/app/retelling-session-route.tsx`、`H/components/model-selector.tsx`、`F/auth/guest-home.tsx`、`+W/components/workspace/public-model-menu.tsx`、`F/auth/auth-context.ts`、`F/auth/session.ts` | 6、13、14 |
| 16 | 聊天与文档生成的受限反馈 · `+W/components/workspace/public-service-notice.tsx`、`H/runtime/chat-transport.ts`、`H/runtime/conversation-runtime-slot.tsx`、`H/components/assistant.tsx`、`H/integrations/knowledge-doc-bridge.tsx`、`F/auth/guest-home.tsx`、`F/knowledge-doc/knowledge-doc-exchange.tsx`、`F/knowledge-doc/knowledge-doc-panel.tsx`、`F/knowledge-doc/use-knowledge-doc-run.ts`、`F/knowledge-doc/api.ts`、`W/app/workspace/workspace-gate.tsx` | 7、8、13–15 |
| 17 | 示例导入、文档容量和 Markdown 下载 · `F/knowledge-base/export-markdown.ts`、`F/knowledge-base/export-markdown.test.ts`、`+W/lib/download-markdown.ts`、`F/knowledge-base/import-markdown.ts`、`+F/knowledge-base/sample-documents.ts`、`F/knowledge-base/knowledge-page.tsx`、`F/knowledge-base/document-page.tsx`、`F/knowledge-base/document-editor.tsx`、`F/knowledge-doc/knowledge-doc-panel.tsx`、`W/routes/knowledge/index.tsx`、`W/routes/retellings/index.tsx`、`F/retelling/overview-page.tsx`、`apps/web/ARCHITECTURE.md`、`W/app/page-loaders.ts` | 8、14–16 |
| 18 | 复述准备、录音中止和评估报告导出 · `F/retelling/api.ts`、`F/retelling/prepare-dialog.tsx`、`F/retelling/stream.ts`、`F/retelling/use-retelling.ts`、`F/retelling/room-page.tsx`、`F/retelling/assessment-provider.tsx`、`F/retelling/assessment-errors.ts`、`F/retelling/assessment-dialog.tsx`、`F/retelling/report-view.tsx`、`+F/retelling/report-markdown.ts`、`W/app/retelling-session-route.tsx`、`F/retelling/audio/capture.ts` | 9、10、13、16、17 |
| 19 | 部署透传、恢复验证及运行手册 · `.env.example`、`compose.yaml`、`compose.production.yaml`、`docker/selfhost/.env.example`、`docker/selfhost/environment.sh`、`docker/production/.env.example`、`docker/production/init.py`、`scripts/env-init.mjs`、`README.md`、`docs/operations/retelling.md`、`+docs/operations/guest-public-services.md`、`docker/selfhost/tests/fixture.mjs` | 1–12、18 |
| 20 | 整链路验收与回退演练 · `+T/helpers/guest-browser-fixture.ts`、`docs/operations/guest-public-services.md`、`apps/web/ARCHITECTURE.md` | 1–19 |

后端 Task 1–12 在同一应用库和调用链上增量接入。Web Task 13–18 消费已固定的契约。Task 19–20 负责交付与验收。测试文件列在每项开头，断言代码展示必须观察到的值，使用相邻测试现有的模拟与断言风格。

---

### Task 1：解析公共服务配置

**文件**　`+A/config/public-services.ts`、`A/config/env.ts`、`A/api/server.ts`、`S/ai-service-model-presets.ts`、`S/provider-presets.ts`、`A/main.ts`。

**测试**　`+A/config/public-services.test.ts`、`A/config/env.test.ts`。

**接口**　输出 `readPublicServices(env: NodeJS.ProcessEnv): PublicServices`，含 model、search、speech 各自的配置或 null、`limits[service] = {user,global}` 和无值诊断。`BackendOptions.publicServices?: PublicServices` 缺省为全关。

- [x] **1. 写失败测试**　缺百炼工作空间、空白、0、负数、非整数、未知预设、仅模型、残缺语音及注册关闭。

```ts
expect(config.model).toBeNull()
expect(config.limits.speech).toEqual({ user: 600, global: 18000 })
```

- [x] **2. 验证失败**　执行下列命令，确认未导出读取器。

```bash
pnpm --filter agent test src/config/public-services.test.ts src/config/env.test.ts
```

- [x] **3. 实现**　按规格「配置与凭据」逐项解析 `BACKEND_PUBLIC_` 的 `MODEL_{PROVIDER,ID,API_KEY,WORKSPACE_ID}`、`SEARCH_{PROVIDER,API_KEY,WORKSPACE_ID}`、`SPEECH_{PROVIDER,API_KEY,WORKSPACE_ID}`。复用工作空间校验、百炼和火山方舟的 modelBaseUrl、其他平台固定预设地址、现有搜索与语音供应商和固定端点。模型须支持工具，评估另查结构化输出。 `A/main.ts` 只将类型化结果传到 createBackendApp，公共注入使用独立 publicFetchImpl 测试参数，不允许访问者提供 URL。
- [x] **4. 接入与异常处理**　分别读取 `MODEL_{USER,GLOBAL}_DAILY_CALLS`、`SEARCH_{USER,GLOBAL}_DAILY_CALLS`、`SPEECH_{USER,GLOBAL}_DAILY_SECONDS`，空缺取 30/1000、5/200、600/18000，任一为 0 或非法仅停该组。接入 readBackendConfig，禁止启动探测、日志打印配置及公共请求使用开发用地址重写。 将 PublicServices 的 limits 键在本文件定义为 model、search、speech，避免提前依赖未创建的模块。
- [x] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。全空仍能启动，单组失败不影响其他组和正式配置。

```bash
pnpm typecheck:agent
```

- [x] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(agent): 解析公共服务配置与每日上限" -- "${task_files[@]}"`。

### Task 2：迁移匿名身份、模型来源与用量表

**文件**　`A/db/schema.ts`、`S/verify-credentials.ts`、`+D/0019_guest_public_services.sql`、`+D/meta/0019_snapshot.json`、`D/meta/_journal.json`。

**测试**　`+I/guest-schema.integration.ts`、`U/schema.integration.ts`、`I/bailian-credentials.integration.ts`。

**接口**　保留 `verifyStoredCredentials(db: Db, credentials): Promise<number>`，仅计实际解密数。导出 `guestWorkspaces`、`publicUsageDaily`、`publicUsageReservations`。

- [x] **1. 写失败测试**　从 0018 升级含直连密钥和百炼共享密钥的库。插入公共连接、非法混合密钥、重复计数键、负值及错误用户关联。首次 SQL 生成前只对已存在的 0018 结构验证目标列，生成后再验证完整升级路径。

```ts
assert.equal(oldUser.isAnonymous, false)
assert.equal(await verifyStoredCredentials(db, credentials), 2)
```

- [x] **2. 验证失败**　执行下列命令，确认新表或来源列不存在。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-schema.integration.ts tests/integration/auth/schema.integration.ts tests/integration/api/bailian-credentials.integration.ts
```

- [x] **3. 实现**　auth.user 增加非空 isAnonymous 默认 false。model_connections 增 `credentialSource: personal | public` 默认 personal，保留两种原凭据约束，公共来源三项凭据必须全空。恢复校验仅对真实匿名用户的合法公共行跳过解密，损坏的个人凭据仍报错。knowledge_runs 新增可空的 blockedStage、blockedCode、blockedService、blockedScope。
- [x] **4. 接入与异常处理**　按规格「持久化与并发规则」建三表与唯一键、非负检查、状态和过期索引。预占记录保存已结算量和到期时间，清理租约归工作区，日计数不级联删除。执行 `pnpm --filter agent exec drizzle-kit generate --name guest_public_services`，核对实际编号、SQL、快照与 journal，不重写旧迁移。
- [x] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。旧行回填正确，重复迁移无副作用，个人密钥校验与恢复正常。

```bash
pnpm typecheck:agent
```

- [x] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(agent): 增加游客工作区和公共用量存储" -- "${task_files[@]}"`。

### Task 3：统一身份解析与匿名工作区状态

**文件**　`A/auth/auth.ts`、`A/auth/identity.ts`、`+G/workspaces.ts`、`A/api/server.ts`、`R/system.routes.ts`、`R/errors.test.ts`、`A/api/middleware/access.ts`、`T/helpers/auth.ts`、`+T/helpers/guest.ts`、`W/lib/http/rpc.type-test.ts`。

**测试**　`+U/guest-identity.integration.ts`、`U/identity.integration.ts`、`I/openapi.integration.ts`、`I/runtime.integration.ts`、`I/ai-services.integration.ts`、`I/service-selection.integration.ts`、`I/speech-settings.integration.ts`、`I/retelling-finish.integration.ts`、`I/joint.integration.ts`、`I/memory.integration.ts`、`I/conversations.integration.ts`。

**接口**　`resolveIdentity(auth: Auth, headers: Headers): Promise<Owner | null>`、`ownerById(db: Db, userId: string): Promise<Owner | null>`，`retireGuest(tx: Tx, userId: string): Promise<void>`。测试夹具 `seedGuest(db: Db): Promise<Owner>` 只向隔离库写入合成身份和 active 工作区。 `activateGuest(tx: Tx, userId: string): Promise<void>` 和 `touchGuest(db: Db, userId: string): Promise<void>` 分别处理初始化和活动。

- [x] **1. 写失败测试**　插入正式、有效匿名、缺工作区及 retired 身份。核对 /identity、过期会话、DB 中断、后台工作流恢复。

```ts
assert.equal((await ownerById(db, memberId))?.kind, 'member')
assert.equal(await ownerById(db, retiredId), null)
```

- [x] **2. 验证失败**　执行下列命令，确认旧 Owner 不含 kind。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/auth/guest-identity.integration.ts tests/integration/auth/identity.integration.ts tests/integration/api/openapi.integration.ts tests/integration/api/runtime.integration.ts tests/integration/api/ai-services.integration.ts tests/integration/api/service-selection.integration.ts tests/integration/api/speech-settings.integration.ts tests/integration/api/retelling-finish.integration.ts tests/integration/api/joint.integration.ts tests/integration/api/memory.integration.ts tests/integration/api/conversations.integration.ts
```

- [x] **3. 实现**　启用已安装的 anonymous 插件并设置 disableDeleteAnonymousUser。实现唯一的持久化身份判定，只有活动匿名行才可返回 anonymous。失效返回 401，查询失败返回 503。按主动作业更新 lastActiveAt，不由心跳或预取续期。 从本项起，涉及 kind 的模拟 Owner 必须显式提供类型，不能将生产属性改成可选。
- [x] **4. 接入与异常处理**　更新身份严格 Schema、OpenAPI 示例、RPC 探针、Owner 构造与测试夹具。启动对账和重试均调用 ownerById，失效任务交给清理。原生匿名、删除路由继续封闭，先拒绝匿名业务访问，后续任务逐项开放。
- [x] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。已有会员和后台工作流可用，匿名占位邮箱不会作为授权依据。

```bash
pnpm typecheck:agent
pnpm typecheck:web
```

- [x] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(auth): 区分游客工作区与正式账号" -- "${task_files[@]}"`。

### Task 4：实现双重额度与预占结算

**文件**　`+G/usage.ts`、`+G/errors.ts`、`+G/limits.ts`。

**测试**　`+I/guest-usage.integration.ts`、`+G/limits.test.ts`。

**接口**　`createUsage(db: Db, config: PublicServices)` 返回 `reserve(owner: Owner, service: PublicService, units: number, callId: string): Promise<Reservation>`、`markSent(callId: string): Promise<void>`、`settle(callId: string, used: number): Promise<void>`、`recoverExpired(): Promise<number>`。`PublicService = 'model' | 'search' | 'speech'`。Reservation 含 callId、day、units、expiresAt。`PublicServiceError` 携带 status、code、service、scope?。 `type Usage = ReturnType<typeof createUsage>`，`available(owner: Owner, service: PublicService): Promise<boolean>`。 `G/limits.ts` 导出 `acquireSlot(key: string, max: number): () => void` 和 `checkRate(key: string, limit: number, windowMs: number): void`，超限抛 rate_limited。

- [x] **1. 写失败测试**　两个池争最后一份，分别触发个人及全站拒绝，重复调用 ID、预占后崩溃、已发未结、午夜结算、正式账号路径。用合成时钟验证来源分区、过期释放和并发槽回收。

```ts
assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
assert.deepEqual(totals, { used: 1, reserved: 0 })
```

- [x] **2. 验证失败**　执行下列命令，确认并发请求目前不能保证只有一笔获准。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-usage.integration.ts
pnpm --filter agent test src/services/guest/limits.test.ts
```

- [x] **3. 实现**　按数据库时间的 Asia/Shanghai 业务日，短事务依次锁工作区、全站和个人行。两级均满足 used + reserved + units ≤ limit 才预占。支持 `reserveGroup(owner, service, callIds: string[]): Promise<Reservation[]>` 原子申请多笔，每个调用独立结算。重用 ID 不授予第二次发送权。 限频使用进程内有界时间窗，按可信客户端来源与操作分区，过期删除。可信代理不明时仅认直连地址。建号、写入和并发阈值在 `G/limits.ts` 集中定义，采用测试注入的小阈值验证，单实例频控不替代 PostgreSQL 的全站用量限制。
- [x] **4. 接入与异常处理**　锁定原业务日按预占、已发送、已结算或已释放流转。未发送可释放，发出后结果不明按预占算。新增 `available(owner, service): Promise<boolean>` 仅预检。拒绝区分 user/global，计量库故障 503。厂商调用永远在事务外，会员跳过计量。
- [x] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。跨实例、重放、故障及跨日用量断言通过，无一侧多扣或负值。

```bash
pnpm typecheck:agent
```

- [x] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(agent): 原子预占和结算公共服务用量" -- "${task_files[@]}"`。

### Task 5：建立只读公共模型绑定和计量传输

**文件**　`+S/public-services.ts`、`+G/metered-fetch.ts`、`S/settings.ts`、`S/ai-services.ts`、`S/speech.ts`、`A/runtime/runtime.ts`、`A/runtime/mastra.ts`、`A/mastra/models/model-registry.ts`、`A/mastra/tools/bailian-search.ts`、`A/mastra/tools/deepseek-client.ts`、`A/mastra/tools/search-client.ts`、`A/api/server.ts`、`S/settings-types.ts`。

**测试**　`+I/guest-runtime.integration.ts`、`I/runtime.integration.ts`、`I/search-settings.integration.ts`。

**接口**　`ensurePublicBinding(tx: Tx, userId: string, config: PublicServices): Promise<Binding>`，`publicFetch(owner: Owner, service: 'model' | 'search', usage: ReturnType<typeof createUsage>, transport: typeof fetch, first?: Reservation): typeof fetch`。复用 `runtimeFor`、`providerSearch` 和 `createSpeechResolver`。 把现有 Binding 的数据形状移至 `S/settings-types.ts`，runtime 引用并保持旧类型出口，禁止设置反向依赖 runtime。

- [x] **1. 写失败测试**　同一用户并发初始化、伪造引用、会员无配置、密钥轮换、模型变更、服务撤掉、百炼两次请求、DeepSeek 重试。

```ts
assert.equal(connection.encryptedApiKey, null)
assert.equal(connection.bailianCredentialId, null)
assert.equal(publicCallsForMember, 0)
```

- [x] **2. 验证失败**　执行下列命令，确认游客解析仍要求个人密钥。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-runtime.integration.ts tests/integration/api/runtime.integration.ts tests/integration/api/search-settings.integration.ts
```

- [x] **3. 实现**　按用户和预设幂等写真实连接、条目及默认绑定。公共绑定匹配 owner、来源、供应商、服务端地址和模型 ID 才可用。换密钥不换绑定，换模型时新请求重绑，旧工作流保留原引用。搜索和语音只用环境配置，不创建个人凭据。
- [x] **4. 接入与异常处理**　在 bindModel、bindDefaultModel、bindWorkflowModels、推理参数、generationFor、resolveModel、搜索及语音入口统一选源。实际发出前 markSent，消费一次性首笔预占或新申请。百炼工具描述与调用成组申请两次，未发的释放。重试独立计费，限额拒绝不重试。模型构造和配置读取零扣费。
- [x] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。撤掉凭据仍能读历史。伪造来源被拒，实际请求数与结算一致，快照不含密钥。

```bash
pnpm typecheck:agent
```

- [x] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(agent): 统一解析公共服务与无密钥模型绑定" -- "${task_files[@]}"`。

### Task 6：隔离游客权限并安全切换正式身份

**文件**　`A/auth/auth.ts`、`A/auth/identity.ts`、`A/api/middleware/access.ts`、`A/api/server.ts`、`G/workspaces.ts`、`T/helpers/guest.ts`、`T/helpers/auth.ts`。

**测试**　`+U/guest-switch.integration.ts`、`U/account.integration.ts`、`U/session.integration.ts`、`I/expected-user.integration.ts`。

**接口**　复用 `retireGuest(tx, userId)`。增加 `assertGuestAccess(owner: Owner, method: string, path: string): void` 和 `retireAfterLink(oldId: string, next: Owner): Promise<void>`。夹具用同库同 secret 的 `createAuth` 服务端调用插件，初始化测试工作区并传递 Cookie，不开放测试 HTTP 后门。 `createAuth` 与后端测试实例共用 `startFixture` 的 options，对外不返回 token。

- [ ] **1. 写失败测试**　错误密码、邮箱冲突、跨页旧表单、注册关闭、登录已有账号、成功注册、重复回调和切换事务失败。逐项请求设置读写和测试、设备管理、更新用户、改密、匿名原生路径。

```ts
assert.equal((await readOldIdentity()).status, 401)
assert.equal((await readNewIdentity()).kind, 'member')
assert.equal(movedThreads, 0)
```

- [ ] **2. 验证失败**　执行下列命令，确认匿名身份仍能访问个人接口或成功后遗留旧会话。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/auth/guest-switch.integration.ts tests/integration/auth/account.integration.ts tests/integration/auth/session.integration.ts tests/integration/api/expected-user.integration.ts
```

- [ ] **3. 实现**　在 /auth/* 直接放行之前检查账户类型。允许身份复核、退出和持有正确预期用户头的邮箱认证，其他个人管理全部拒绝。业务接口按已登记路径逐项放行，禁止传入身份或利用注册字段指定 isAnonymous。保留注册关闭、跨域和版本冲突语义。
- [ ] **4. 接入与异常处理**　onLinkAccount 只对不同正式身份，事务锁原匿名行、置 retired 并撤销全部旧会话。提交前不下发新 Cookie。失败保留原会话并撤销本次新会话，响应丢失先核实，不自动重提。退出同样停止旧身份，不能删除正式用户其他设备会话。 会员退出不触发游客回收。将 Task 4 写入限频接入访问控制，释放动作放入 finally。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。失败原工作区可用，成功后旧会话失效，新旧数据零合并。

```bash
pnpm typecheck:agent
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(auth): 隔离游客权限与账号切换" -- "${task_files[@]}"`。

### Task 7：聊天、工具和记忆共用额度并保留输入

**文件**　`+C/public-service.ts`、`C/index.ts`、`A/api/openapi.ts`、`R/chat.ts`、`R/context.routes.ts`、`R/conversations.ts`、`R/conversations.routes.ts`、`A/runtime/runtime.ts`、`A/runtime/mastra.ts`、`A/mastra/agents/personal-assistant.ts`、`A/mastra/memory/memory.ts`、`A/mastra/tools/web-search.ts`、`A/mastra/tools/web-fetch.ts`、`A/services/conversation/latest-user-edit.ts`、`A/services/context/context-service.ts`、`A/api/middleware/access.ts`、`G/errors.ts`、`A/schemas/conversations.ts`。

**测试**　`+I/guest-chat.integration.ts`、`I/chat.integration.ts`、`I/conversations.integration.ts`、`I/openapi.integration.ts`。

**接口**　共享 `PublicServiceIssue = {error: string, code: 'public_service_unavailable' | 'public_quota_exhausted' | 'rate_limited', service: 'model' | 'search' | 'speech', scope?: 'user' | 'global'}` 与 Zod Schema。`toPublicIssue(error: unknown): PublicServiceIssue | null`。聊天体增加可选 `disableSearch?: true`。SSE 使用 `{type:'data-public-service',data:issue}`。

- [ ] **1. 写失败测试**　重复消息 ID、并发首次发送、编辑重发余额为零、流中耗尽、搜索失败后普通重生成、欢迎建议、自动标题与观察记忆，恶意传入 modelConfig 或 memory.options。

```ts
assert.equal(replay.status, 409)
assert.equal(replayBody.error, 'message_already_accepted')
assert.equal(mainRequests, 1)
assert.deepEqual(historyAfterDeniedEdit, originalHistory)
```

- [ ] **2. 验证失败**　执行下列命令，确认重复提交或受限编辑仍改变历史。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-chat.integration.ts tests/integration/api/chat.integration.ts tests/integration/api/conversations.integration.ts tests/integration/api/openapi.integration.ts
```

- [ ] **3. 实现**　复用 ownedThread 和 withExecution，在执行权内检查操作语义与已落库首发 ID，先为主模型预占再允许替换或启动流。把首笔限定在主请求，标题、整理、压缩、后台与重试逐次计量，客户端不得覆盖上下文或工具策略。游客只有静态欢迎建议，后台失败不覆盖回答。 使用共享包单一服务枚举，避免两套类型漂移。 复用 Task 4 并发槽及现有上下文档位，游客请求正文在合并系统指令和工具内容后再次按模型上下文校验，输出上限不得高于剩余上下文。
- [ ] **4. 接入与异常处理**　游客每轮最多 6 步，上游失败至多重试 1 次，额度拒绝零重试。按模型预设与现有上下文约束限制输入输出。联网受阻仅在实际需要时返回受限原因，普通重试不启用工具。流前 HTTP 403/429，流中专用事件并正常释放执行权，事件不进记忆。会员维持原 100 步上限。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。三种故障可区分，模型对象创建零费用，已完成回复可读。

```bash
pnpm typecheck:agent
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(chat): 对游客生成和工具调用实施限额" -- "${task_files[@]}"`。

### Task 8：文档容量与可恢复的知识工作流

**文件**　`A/services/document/documents.ts`、`A/services/document/workflow.ts`、`A/mastra/workflows/knowledge-doc.ts`、`A/mastra/workflows/knowledge-doc-generator.ts`、`A/schemas/documents.ts`、`A/schemas/workflows.ts`、`R/documents.ts`、`R/documents.routes.ts`、`R/workflows.ts`、`R/workflows.routes.ts`、`A/api/middleware/access.ts`、`G/limits.ts`。

**测试**　`+I/guest-documents.integration.ts`、`I/documents.integration.ts`、`I/workflow.integration.ts`。

**接口**　`assertGuestDocumentWrite(tx: Tx, owner: Owner, content: string, creating: boolean): Promise<void>`。`KnowledgeDocRun` 增加 `blocked?: {stage:'outline'|'document',issue:PublicServiceIssue}`。超量使用 `guest_library_full`，单篇过长 `guest_document_too_long`。

- [ ] **1. 写失败测试**　已有 4 篇同时导入和保存第 5 篇。满库编辑、删除再导入，中文与 emoji 的 20000/20001 码点。大纲完成后模型耗尽、服务撤掉、密钥轮换和旧绑定恢复。

```ts
assert.equal(savedCount, 5)
assert.equal(blocked.stage, 'document')
assert.equal(outlineCalls, 1)
assert.equal(recoveryCalls, 0)
```

- [ ] **2. 验证失败**　执行下列命令，确认并发超存或恢复丢失已确认的大纲。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-documents.integration.ts tests/integration/api/documents.integration.ts tests/integration/api/workflow.integration.ts
```

- [ ] **3. 实现**　在文档服务统一锁游客行、检查未删除数量与 Unicode 码点。仅新增占名额。保留正式用户原上限。复用原联合外键和阶段绑定，确认、查询、保存已生成产物不计量，真正调用模型才消费。
- [ ] **4. 接入与异常处理**　阶段开始前预占，受阻保留最近确认版本和 blocked 字段，poll 可恢复，重试成功才清。重启只对账不重复生成，模型变更不偷偷改旧工作流。更新普通 HTTP 错误和工作流输出严格 Schema，允许本人查看、修改、删除和导出。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。并发不超存，失败可恢复，不能跨游客访问。

```bash
pnpm typecheck:agent
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(agent): 限制游客文档容量并保留工作流进度" -- "${task_files[@]}"`。

### Task 9：语音分段预占与到限封存

**文件**　`C/retelling-stream.ts`、`R/retelling-stream.ts`、`A/services/retelling/sessions.ts`、`A/api/server.ts`、`A/api/middleware/access.ts`、`+G/speech-usage.ts`、`G/usage.ts`。

**测试**　`+I/guest-speech.integration.ts`、`I/retelling-stream.integration.ts`、`I/speech-settings.integration.ts`。

**接口**　`createSpeechUsage(owner: Owner, usage: ReturnType<typeof createUsage>, now: () => number)` 返回 `{start(): Promise<void>, renew(): Promise<boolean>, close(): Promise<void>}`。StreamEvent 启动 error.code 增加两种公共错误，stopped 增加可选 `reason: 'public_quota_exhausted'`。

- [ ] **1. 写失败测试**　模拟时钟与厂商，剩 4 秒、已用 2 秒后停止、接近日界、网络失败、末句延迟、手动停止与到限同时发生、其他标签登录。

```ts
assert.equal(reservedSeconds, 4)
assert.equal(chargedSeconds, 2)
assert.equal(seals, 1)
assert.equal(stopped.session.segments.at(-1)?.text, '最后一句')
```

- [ ] **2. 验证失败**　执行下列命令，确认超时仍转发或同时发两个结束事件。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-speech.integration.ts tests/integration/api/retelling-stream.integration.ts tests/integration/api/speech-settings.integration.ts
```

- [ ] **3. 实现**　保留 Origin/Cookie、首帧用户、revision、epoch、语音供应商校验。先检查身份和草稿版本，按当日剩余秒数、个人和全站余量及 15 秒的最小值预占，未能打开上游则释放。限制并行连接、帧速率和空闲连接，按实际连接秒向上取整，跨日分段。 由 Task 4 的 usage 提供 `reserveSpeech(owner: Owner, callId: string): Promise<Reservation>`，在同一锁内计算实际可占秒数。
- [ ] **4. 接入与异常处理**　续占失败先关音频入口，再复用 finish → pending → seal 顺序。正常到限发含 reason 的 stopped 快照，异常收尾重读已确认内容。关闭、取消、租约到期和进程退出均幂等结算。会员协议不变。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。开录被拒时上游零连接，中途到限尾句不丢且只结算一次。

```bash
pnpm typecheck:agent
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(retelling): 控制游客录音时长并保留转写" -- "${task_files[@]}"`。

### Task 10：复述评估按版本复用并准确传递失败

**文件**　`R/retellings.ts`、`R/retellings.routes.ts`、`A/services/retelling/reports.ts`、`A/services/retelling/assessment.ts`、`A/services/retelling/sessions.ts`、`A/services/retelling/finish.ts`、`A/api/middleware/access.ts`、`A/schemas/retellings.ts`。

**测试**　`+I/guest-reports.integration.ts`、`I/retelling-reports.integration.ts`、`I/retelling-finish.integration.ts`、`A/services/retelling/assessment.test.ts`。

**接口**　保留 `createSaveReport(db, resolveDefaultGeneration)(owner, sessionId, transcriptVersion): Promise<Report>`。复用 `toPublicIssue`，在评估配置和调用两处识别公共错误，认领与提交以 assessmentToken 为准。

- [ ] **1. 写失败测试**　语音耗尽后提交有效转写，重复同版、并发认领、模型不支持结构化输出、额度不足、厂商超时、授权撤销、历史查看和重试同步。

```ts
assert.equal(first.id, second.id)
assert.equal(modelCalls, 1)
assert.equal(afterDenied.assessmentToken, null)
assert.equal(afterDenied.status, 'draft')
```

- [ ] **2. 验证失败**　执行下列命令，确认公共限额被翻成个人配置缺失或重复扣费。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-reports.integration.ts tests/integration/api/retelling-reports.integration.ts tests/integration/api/retelling-finish.integration.ts
pnpm --filter agent test src/services/retelling/assessment.test.ts
```

- [ ] **3. 实现**　先验归属、转写版本、状态和已有报告，未命中才认领评估。结构化模型从公共默认绑定解析，保留评估 maxRetries=0。评估不再检查语音余额。 创建新复述需要语音和结构化模型两个预检通过，已保存草稿的继续录音只查语音。
- [ ] **4. 接入与异常处理**　错误优先按公共类型处理，再走原 RetellingError 映射。成功写回时复核身份和 token，失败释放本轮认领，不覆盖旧报告与完成次数。补齐 HTTP 状态与错误结构。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。同版本复用不扣费，超时可重试，失败不算结束。

```bash
pnpm typecheck:agent
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(retelling): 复用游客报告并区分评估受限原因" -- "${task_files[@]}"`。

### Task 11：回收失效游客及 Mastra 状态

**文件**　`+G/cleanup.ts`、`+A/mastra/storage/guest-cleanup.ts`、`G/workspaces.ts`、`A/runtime/mastra.ts`、`A/api/server.ts`、`A/services/execution/execution.ts`、`A/observability/exporter.ts`。

**测试**　`+I/guest-cleanup.integration.ts`、`T/integration/mastra/storage.integration.ts`、`T/integration/api/observability.integration.ts`。

**接口**　`createGuestCleanup(db: Db, storage: GuestStorage, usage: ReturnType<typeof createUsage>)` 返回 `{runOnce(): Promise<number>, stop(): Promise<void>}`。`GuestStorage.purge(userId: string, threadIds: string[], runIds: string[]): Promise<void>` 在存储层实现，由启动层注入。

- [ ] **1. 写失败测试**　两个实例同时领取，7 天边界有活动，后台心跳、孤立账号、半途失败重启、录音中、评估认领、切换账号、包含密钥和原文的合成观测。

```ts
assert.equal(await cleanup.runOnce(), 1)
assert.equal(await cleanup.runOnce(), 0)
assert.equal(globalUsedAfter, globalUsedBefore)
assert.deepEqual(memberAfter, memberBefore)
```

- [ ] **2. 验证失败**　执行下列命令，确认删除用户后仍遗留资源记忆或重复领取。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-cleanup.integration.ts tests/integration/mastra/storage.integration.ts tests/integration/api/observability.integration.ts
```

- [ ] **3. 实现**　主动作业更新 lastActiveAt。定时分批锁定连续 7 天无操作或已 retired 的匿名行，按状态与租约防重复。核实用户类型及活动时间，撤会话、停新操作、等待在途任务退出，再结算过期预占。处理中断可重领，启动失败孤立账号超过初始化宽限期才回收。 清理期间新请求和任务续租均核对状态。对于开启事务失败且工作区缺失的用户，仅处理确认是匿名身份并超过初始化宽限期的记录。
- [ ] **4. 接入与异常处理**　保留 ID 到 Mastra 清理完成。查本人所有线程含克隆、消息、观察记忆、资源工作记忆、工作流快照，按执行权与归属删除核验，再回收复述、文档、绑定、业务行和 auth.user。不得删全站计数。记录安全汇总和重试阶段，关服等待清理退出。 在测试中模拟日界清除过期的已结算记录，保留未结算和当日全局计数。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。隔离 PostgreSQL 中跨用户对照数据、快照和聚合计数符合断言，观测无原文和密钥。

```bash
pnpm typecheck:agent
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(agent): 回收过期游客及关联学习数据" -- "${task_files[@]}"`。

### Task 12：挂载受控建号和公共能力接口

**文件**　`+R/guest.routes.ts`、`A/api/server.ts`、`A/api/middleware/access.ts`、`A/api/rpc.ts`、`G/workspaces.ts`、`G/limits.ts`、`S/public-services.ts`、`W/lib/http/rpc.type-test.ts`、`T/helpers/guest.ts`。

**测试**　`+I/guest-access.integration.ts`、`I/openapi.integration.ts`、`U/guest-switch.integration.ts`。

**接口**　`guestRoutes(deps: GuestRouteDeps)` 由 createBackendApp 传入 auth、db、配置和 usage。`GET /public-services/status` 返回 model、search、speech 的可用性、模型展示名，匿名时附本人必要模型选项和语音名。`POST /guest-sessions` 只收 `{intent:'chat'|'knowledge'|'retellings'}`，响应 `{userId,kind:'anonymous'}`。 `GuestRouteDeps` 还包括由 createBackendApp 创建的 auth 实例、可信来源解析与限频函数。operationId 固定为 readPublicServiceStatus、createGuestSession。 `PublicStatus` 从 OpenAPI 推导，model 包含 available、displayName 与可选 modelEntryId、structuredOutput，search 包含 available，speech 包含 available 和 displayName。

- [ ] **1. 写失败测试**　无配置、仅模型、注册关闭、角色冲突、非白名单来源、直接调用插件、残缺配置、并发、限频与初始化故障。验证真实 Set-Cookie、重启后复用、RPC 和 OpenAPI 清单。

```ts
assert.equal(created.status, 201)
assert.equal(reused.status, 200)
assert.equal(first.userId, next.userId)
assert.deepEqual(Object.keys(first).sort(), ['kind','userId'])
```

- [ ] **2. 验证失败**　执行下列命令，确认两个操作尚未挂载。

```bash
pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-access.integration.ts tests/integration/api/openapi.integration.ts tests/integration/auth/guest-switch.integration.ts
```

- [ ] **3. 实现**　在 CORS 与来源检查之后、/auth/* 转发之外注册应用路由，精确开放这两个方法与路径。GET no-store 不建号、不扣费、不返回数字额度及私密配置。已有匿名按预期身份复核，无配置仍可访问历史。会员请求建号返回 409 identity_changed，不覆盖 Cookie。 不配置公共模型时创建请求不写用户表。 GET 预览只查配置，带 Scope 时检查 X-Expected-User-Id，任何状态不输出余额、重置时间和地址。
- [ ] **4. 接入与异常处理**　POST 要求白名单 Origin、JSON、可信 IP 限频和模型可用预检。复用有效匿名，不为无可用模型的新访客建号。服务端调用插件，事务内初始化工作区、绑定及默认设置后发送 Cookie，失败补偿。区分 403、429、503。接入 RPC、operationId、独立覆盖清单与严格响应校验，保留原生鉴权路径禁入。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。两项新操作覆盖完整，旧版无配置部署继续登录，登录和注册切换用真实 HTTP 再测。

```bash
pnpm typecheck:agent
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(api): 提供可复用的游客会话及公共能力接口" -- "${task_files[@]}"`。

### Task 13：Web 会话、客户端错误与只读能力

**文件**　`F/auth/api.ts`、`F/auth/session.ts`、`F/auth/session-provider.tsx`、`W/lib/workspace.ts`、`W/lib/storage/workspace-storage.ts`、`W/lib/http/request.ts`、`W/lib/http/rpc-types.ts`、`W/lib/http/workspace-fetch.ts`、`W/test/scope.ts`、`W/test/workspace-scope.tsx`、`+W/lib/http/public-services.ts`、`apps/web/ARCHITECTURE.md`、`W/components/workspace/workspace-scope.tsx`。

**测试**　`F/auth/session.test.ts`、`W/lib/http/rpc.test.ts`、`W/lib/http/workspace-fetch.test.ts`、`+W/lib/http/public-services.test.ts`、`W/app/desktop-offline.test.tsx`、`W/app/app-shell.test.tsx`、`W/app/workspace/workspace-gate.test.tsx`、`W/components/markdown/mermaid/block.test.tsx`、`F/auth/guest-flow.test.tsx`、`H/conversations/workspace-recovery.test.tsx`、`F/knowledge-base/document-page.test.tsx`、`F/knowledge-base/knowledge-page.test.tsx`、`F/knowledge-doc/workspace-run.test.tsx`、`F/settings/account/account-settings.test.tsx`、`F/settings/api.test.ts`、`F/settings/models/use-model-options.test.tsx`、`F/settings/use-ai-services.test.tsx`、`F/settings/versioned-settings.test.tsx`。

**接口**　`Account.kind` 与实际工作区 `Scope.kind` 使用 `'anonymous' | 'member'`。`readPublicStatus(signal: AbortSignal, scope?: Scope)` 从 RPC 推导响应，`startGuest(intent: 'chat'|'knowledge'|'retellings', signal: AbortSignal): Promise<string>` 返回 userId。`ConversationApiError` 保留 issue。 `readPublicStatus(signal, scope?)` 返回 `Promise<PublicStatus | null>`，null 专指旧接口 404。

- [ ] **1. 写失败测试**　会话与 identity 不一致、匿名重连、已退出标签页晚到响应、桌面离线、接口 404、403/429/503 与原 401/409。

```ts
expect(session.state).toMatchObject({kind:'ready',scope:{kind:'anonymous'}})
expect(oldScope.signal.aborted).toBe(true)
expect(onInvalid).not.toHaveBeenCalled()
```

- [ ] **2. 验证失败**　执行下列命令，确认匿名身份被当正式账号或缺少错误字段。

```bash
pnpm --filter web test
```

- [ ] **3. 实现**　更新 readAccount 和 Session.accept，核对两次读取的身份。区分无会话 guest 和匿名 ready。旧后端缺 kind 仅在确认不支持新接口且不是匿名会话时兼容已有会员。更换账号或身份类型释放旧 Scope、通知其他页、清理原游客存储键，不清设备偏好。同步类型夹具及 postSignOut 等 Scope 构造点。
- [ ] **4. 接入与异常处理**　用 publicClient 和 workspaceClient 分别读取未建号和已建号能力，Scope 内缓存随 abort 丢弃。旧接口 404 保留登录，网络故障显示重试。扩展 throwApiError，只有 401 或 identity_changed 触发身份复核。更新 Web 架构文档。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。匿名、会员、未建号、离线和旧后端的请求与跳转各自独立。

```bash
pnpm --filter web check:deps
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(web): 识别匿名工作区与公共服务错误" -- "${task_files[@]}"`。

### Task 14：首次操作建号和一次性发送

**文件**　`F/auth/guest-home.tsx`、`F/auth/auth-context.ts`、`+F/auth/guest-intent.ts`、`W/app/workspace/use-workspace-lifecycle.ts`、`W/app/workspace/use-auth-navigation.ts`、`W/app/workspace/workspace-gate.tsx`、`W/app/workspace/draft-transfer.tsx`、`W/app/providers/workspace-providers.tsx`、`W/app/app-shell.tsx`、`W/app/app-sidebar.tsx`、`H/conversations/use-draft-conversation.ts`、`H/conversations/conversations-provider.tsx`、`H/runtime/conversation-runtime-slot.tsx`、`F/settings/models/use-model-options.ts`、`W/routes/index.tsx`、`apps/web/ARCHITECTURE.md`、`F/auth/session.ts`。

**测试**　`F/auth/guest-flow.test.tsx`、`W/app/workspace/workspace-gate.test.tsx`、`W/app/app-sidebar.test.tsx`、`H/conversations/conversations-provider.test.tsx`、`F/settings/models/use-model-options.test.tsx`。

**接口**　`beginGuest(intent: GuestIntent): Promise<void>`、`takeGuestIntent(scope: Scope): GuestIntent | null`。GuestIntent 区分 restore、send 携 text，以及 knowledge、retellings。应用层持有操作 ID、origin、预期匿名 ID 和 epoch。使用 Task 13 的 startGuest 和 readPublicStatus。 `Session.withIdentityChange<T>(action: () => Promise<T>): Promise<T>` 统一保护建号、登录和退出。

- [ ] **1. 写失败测试**　中文输入法回车、双击、StrictMode 重挂载、两标签并发、首次访问知识库和复述、旧私有深链、不可用模型、创建后断线、用户主动登录。

```ts
expect(startGuest).toHaveBeenCalledTimes(1)
expect(createConversation).toHaveBeenCalledTimes(1)
expect(send).toHaveBeenCalledTimes(1)
expect(personalSettings).not.toHaveBeenCalled()
```

- [ ] **2. 验证失败**　执行下列命令，确认旧版提交只弹登录，DraftTransfer 仅填文字。

```bash
pnpm --filter web test src/features/auth/guest-flow.test.tsx src/app/workspace/workspace-gate.test.tsx src/app/app-sidebar.test.tsx src/features/chat/conversations/conversations-provider.test.tsx src/features/settings/models/use-model-options.test.tsx
```

- [ ] **3. 实现**　将 GuestHome、AppSidebar 和 WorkspaceGate 的访客入口交应用层路由协调。按 origin 用跨页锁串行，锁内复核，降级为本页合并与身份广播取消。仅主动发送或进入两类列表建号。无配置保留输入，私有详情不建号。无会话主动登录只恢复输入。
- [ ] **4. 接入与异常处理**　加载匿名只读默认模型，静态建议不发付费请求。先核对身份并等待对应草稿 runtime，再原子消费意图，复用 composer、ensureDraftThread 和原传输。失败重读原线程，已落库的消息显示重试，未确认不重放。未建号页不静态引入聊天运行时。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。正常发送一次，空闲、预加载与身份竞争零自动调用，草稿不跨身份。

```bash
pnpm --filter web check:deps
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(web): 首次使用自动建立游客工作区" -- "${task_files[@]}"`。

### Task 15：游客侧栏、登录前提醒与原地返回

**文件**　`W/app/app-sidebar.tsx`、`W/app/app-shell.tsx`、`W/app/workspace/workspace-gate.tsx`、`W/app/workspace/use-auth-navigation.ts`、`W/app/workspace/use-workspace-lifecycle.ts`、`F/auth/auth-dialog.tsx`、`F/auth/api.ts`、`+F/auth/guest-switch-dialog.tsx`、`F/settings/settings-tabs.tsx`、`F/settings/settings-layout.tsx`、`W/routes/settings/route.tsx`、`W/app/retelling-session-route.tsx`、`H/components/model-selector.tsx`、`F/auth/guest-home.tsx`、`+W/components/workspace/public-model-menu.tsx`、`F/auth/auth-context.ts`、`F/auth/session.ts`。

**测试**　`W/app/app-sidebar.test.tsx`、`F/auth/guest-flow.test.tsx`、`W/app/workspace/workspace-gate.test.tsx`、`H/components/model-selector.test.tsx`、`F/settings/settings-layout.test.tsx`。

**接口**　`GuestSwitchDialog({onReturn,onContinue})` 两个回调均为 `() => void`。`PublicModelMenu({displayName}: {displayName:string})` 只展示。`signIn`、`signUp` 在原参数末增加 `scope?: Scope`，匿名切换时传 workspaceFetch。

- [ ] **1. 写失败测试**　游客与未建号入口、注册关闭、设置深链、输入错误、弹窗内切换表单、Esc、登录中途取消、录音未封存、生成未完成和跨页登录成功。 启用已有正式工作区后不展示游客说明。

```ts
expect(within(menu).queryByRole('button',{name:/登录|注册/})).toBeNull()
expect(originalTrigger).toHaveFocus()
expect(draft).toHaveValue(before)
```

- [ ] **2. 验证失败**　执行下列命令，确认匿名 ready 不展示登录框或显示个人配置。

```bash
pnpm --filter web test src/app/app-sidebar.test.tsx src/features/auth/guest-flow.test.tsx src/app/workspace/workspace-gate.test.tsx src/features/chat/components/model-selector.test.tsx src/features/settings/settings-layout.test.tsx
```

- [ ] **3. 实现**　按原型 01–03、06 分开游客说明与登录。模型面板只有公共模型、选中标记与「由平台提供，登录后可配置自己的模型。」不添加分隔线和登录按钮。外观可用，其他个人设置及直达路由统一走认证意图。
- [ ] **4. 接入与异常处理**　只有已建号游客出现「切换账号前，请保存学习成果」及三个导出位置，按钮「返回导出」「继续登录」。保留背景工作区，停止并等待录音封存，失败留在原处。切换表单不重复提醒，取消或失败恢复焦点和编辑。成功复核再释放旧 Scope，保持会员原行为。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。只有已建号游客收到一次提醒，菜单和所有正常页面无额度显示。

```bash
pnpm --filter web check:deps
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(web): 完善游客侧栏和切换账号前提醒" -- "${task_files[@]}"`。

### Task 16：聊天与文档生成的受限反馈

**文件**　`+W/components/workspace/public-service-notice.tsx`、`H/runtime/chat-transport.ts`、`H/runtime/conversation-runtime-slot.tsx`、`H/components/assistant.tsx`、`H/integrations/knowledge-doc-bridge.tsx`、`F/auth/guest-home.tsx`、`F/knowledge-doc/knowledge-doc-exchange.tsx`、`F/knowledge-doc/knowledge-doc-panel.tsx`、`F/knowledge-doc/use-knowledge-doc-run.ts`、`F/knowledge-doc/api.ts`、`W/app/workspace/workspace-gate.tsx`。

**测试**　`H/runtime/chat-transport.test.ts`、`H/runtime/chat-runtime-integration.test.tsx`、`H/components/assistant.test.tsx`、`F/knowledge-doc/knowledge-doc-exchange.test.tsx`、`F/knowledge-doc/use-knowledge-doc-run.test.ts`。

**接口**　`PublicServiceNotice({issue,onLogin,onRetryOffline?,registrationOpen})` 仅接收 PublicServiceIssue、回调和注册状态。`createChatTransport` 增 `takeDisableSearch?: () => boolean`，单轮发送 disableSearch。

- [ ] **1. 写失败测试**　分别模拟 HTTP 拒绝和 SSE 中断、登录取消、额度恢复、搜索拒绝再普通对话、切线程及文档正文阶段受阻。

```ts
expect(screen.getByText('今日免费模型额度已用完')).toBeVisible()
expect(retryBody.disableSearch).toBe(true)
expect(userMessages).toHaveLength(1)
```

- [ ] **2. 验证失败**　执行下列命令，确认额度错误显示为通用失败或丢失文字。

```bash
pnpm --filter web test src/features/chat/runtime/chat-transport.test.ts src/features/chat/runtime/chat-runtime-integration.test.tsx src/features/chat/components/assistant.test.tsx src/features/knowledge-doc/knowledge-doc-exchange.test.tsx src/features/knowledge-doc/use-knowledge-doc-run.test.ts
```

- [ ] **3. 实现**　按规格的受限交互表区分个人、全站、配置缺失和临时故障，只有操作失败才挂载提示。Issue 归原 runtimeKey 或 runId，Scope、重试成功或任务变化时清理。SSE 事件不进入回答与导出文本。
- [ ] **4. 接入与异常处理**　「改用普通对话」只响应用户点击，重用原问题、不再搜索。保留大纲、正文和修改，刷新从 blocked 恢复。登录回调由上层注入，不能从组件直接读取会话。 工作流 blocked、语音到限及评估反馈复用同一展示边界，不在共享组件中存储业务状态。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。覆盖场景 10、11、13、14，正常或接近上限时没有预警。

```bash
pnpm --filter web check:deps
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(chat): 在操作位置提示公共服务受限" -- "${task_files[@]}"`。

### Task 17：示例导入、文档容量和 Markdown 下载

**文件**　`F/knowledge-base/export-markdown.ts`、`F/knowledge-base/export-markdown.test.ts`、`+W/lib/download-markdown.ts`、`F/knowledge-base/import-markdown.ts`、`+F/knowledge-base/sample-documents.ts`、`F/knowledge-base/knowledge-page.tsx`、`F/knowledge-base/document-page.tsx`、`F/knowledge-base/document-editor.tsx`、`F/knowledge-doc/knowledge-doc-panel.tsx`、`W/routes/knowledge/index.tsx`、`W/routes/retellings/index.tsx`、`F/retelling/overview-page.tsx`、`apps/web/ARCHITECTURE.md`、`W/app/page-loaders.ts`。

**测试**　`+W/lib/download-markdown.test.ts`、`F/knowledge-base/knowledge-page.test.tsx`、`F/knowledge-base/document-page.test.tsx`、`F/knowledge-doc/knowledge-doc-panel.test.tsx`、`F/retelling/overview-page.test.tsx`。

**接口**　`downloadMarkdown({title,content}: {title:string, content:string}): void` 迁到 Web lib，删除旧实现和已迁移的旧测试。`loadSamples(): Promise<readonly {fileName:string;content:string}[]>` 经动态导入读取。复述入口用 `onImportSample?: () => void`，路由负责返回。

- [ ] **1. 写失败测试**　游客空库、正常文件上传、取消、快速双击、满库编辑、超长内容、服务撤掉后下载、非法文件名、中文编码和下载链接释放。

```ts
expect(importDocument).toHaveBeenCalledTimes(1)
expect(await blob.text()).toBe(savedContent)
expect(revokeObjectURL).toHaveBeenCalledTimes(1)
```

- [ ] **2. 验证失败**　执行下列命令，确认复述空状态没有示例入口或预览无法下载。

```bash
pnpm --filter web test src/lib/download-markdown.test.ts src/features/knowledge-base/knowledge-page.test.tsx src/features/knowledge-base/document-page.test.tsx src/features/knowledge-doc/knowledge-doc-panel.test.tsx src/features/retelling/overview-page.test.tsx
```

- [ ] **3. 实现**　空状态按需提供天空、复利、递归三篇短文，复用 UTF-8 和扩展名校验与现有导入接口，导入后按来源返回。不可自动写入。标题、空状态和列表是横幅的后续兄弟节点。5 篇与 2 万码点只在受阻时提示，编辑与删除可用。
- [ ] **4. 接入与异常处理**　复用安全文件名与 Blob 生命周期，详情导出已保存内容，生成面板导出当前已完成正文，未保存编辑提示先保存或复制。切换 Scope 后禁止下载旧数据。保留聊天已有复制和单条导出。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。无公共配置也可导出历史，示例不进首屏、不自动占容量，正式导入维持现状。

```bash
pnpm --filter web check:deps
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(web): 支持游客示例导入与知识成果导出" -- "${task_files[@]}"`。

### Task 18：复述准备、录音中止和评估报告导出

**文件**　`F/retelling/api.ts`、`F/retelling/prepare-dialog.tsx`、`F/retelling/stream.ts`、`F/retelling/use-retelling.ts`、`F/retelling/room-page.tsx`、`F/retelling/assessment-provider.tsx`、`F/retelling/assessment-errors.ts`、`F/retelling/assessment-dialog.tsx`、`F/retelling/report-view.tsx`、`+F/retelling/report-markdown.ts`、`W/app/retelling-session-route.tsx`、`F/retelling/audio/capture.ts`。

**测试**　`F/retelling/api.test.ts`、`F/retelling/stream.test.ts`、`F/retelling/room-page.test.tsx`、`F/retelling/assessment-flow.test.tsx`、`F/retelling/overview-page.test.tsx`、`+F/retelling/report-markdown.test.ts`。

**接口**　`reportMarkdown(title: string, report: Report & {transcript?: string[]}): string`。保留 `retellingApi(scope).readiness()` 会员路径，匿名使用 readPublicStatus。消费 Task 9 的终态事件和 Task 10 的错误。

- [ ] **1. 写失败测试**　模拟端上暂停与服务端到限竞争、首帧拒绝、语音耗尽仍可评估、评估被拒、后台通知、已有多轮报告及移动端。

```ts
expect(stopCapture).toHaveBeenCalledTimes(1)
expect(confirmedText).toBeVisible()
expect(markdown).toContain('第 2 轮')
expect(markdown).not.toContain(otherRound)
```

- [ ] **2. 验证失败**　执行下列命令，确认收到服务端主动 stopped 未停止采集，或准备页仍请求个人设置。

```bash
pnpm --filter web test src/features/retelling/api.test.ts src/features/retelling/stream.test.ts src/features/retelling/room-page.test.tsx src/features/retelling/assessment-flow.test.tsx src/features/retelling/overview-page.test.tsx src/features/retelling/report-markdown.test.ts
```

- [ ] **3. 实现**　尝试开始前核验可用性，失败不申请麦克风。仅显示本次已录时长。允许无本地主动 stop 的终态，先关采集、应用最终快照，再提示「今日免费录音时长已用完」。异常重读确认句。提交评估不检查语音余额，保留原轮次与通知。
- [ ] **4. 接入与异常处理**　当前与历史报告提供「导出 Markdown」。只序列化选中轮次的标题、轮次、掌握数、反馈、变化、追问、知识点状态与理由、已有转写，调用共享下载，不带原音频。保留报告返回与继续复述操作。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。场景 07–09、12、15 及会员复述回归通过，无低余额预警。

```bash
pnpm --filter web check:deps
pnpm typecheck:web
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(retelling): 支持游客复述到限处理与报告导出" -- "${task_files[@]}"`。

### Task 19：部署透传、恢复验证及运行手册

**文件**　`.env.example`、`compose.yaml`、`compose.production.yaml`、`docker/selfhost/.env.example`、`docker/selfhost/environment.sh`、`docker/production/.env.example`、`docker/production/init.py`、`scripts/env-init.mjs`、`README.md`、`docs/operations/retelling.md`、`+docs/operations/guest-public-services.md`、`docker/selfhost/tests/fixture.mjs`。

**测试**　`scripts/env-init.test.mjs`、`docker/selfhost/tests/compose.test.mjs`、`docker/production/production.test.mjs`、`docker/production/test_init.py`、`docker/selfhost/tests/recovery.test.mjs`。

**接口**　沿用 `BACKEND_PUBLIC_` 的 10 个服务字段、6 个限额字段与独立 `BACKEND_REGISTRATION_OPEN`，不添加总开关。恢复沿用 `verifyStoredCredentials`。

- [ ] **1. 写失败测试**　生产、自托管及本地初始化分别覆盖全空、单组缺字段、0、合成凭据、重复初始化与含匿名绑定的备份恢复。 先读取现有恢复脚本的隔离项目前置检查，端口占用时不能终止其他项目。

```ts
assert.equal(agent.environment.BACKEND_PUBLIC_MODEL_WORKSPACE_ID, 'demo-workspace')
assert.equal(web.environment?.BACKEND_PUBLIC_MODEL_API_KEY, undefined)
```

- [ ] **2. 验证失败**　执行下列命令，确认Compose 渲染丢失公共变量或恢复尝试解密公共绑定。

```bash
node --test --test-concurrency=1 scripts/env-init.test.mjs docker/selfhost/tests/compose.test.mjs docker/production/production.test.mjs
python3 -B -m unittest discover -s docker/production -p test_init.py
node --test --test-concurrency=1 docker/selfhost/tests/recovery.test.mjs
```

- [ ] **3. 实现**　模板列出独立的模型、搜索、语音及日限额，复用项目初始化规则保留已有值。仅后端运行时接收，不进入 Web、镜像层、发布日志、构建变量。校验自托管白名单和生产初始化。
- [ ] **4. 接入与异常处理**　说明空配置回到登录、仅配置模型、日界、供应商实际调用计数与费用区别、可信代理 IP、撤除密钥、回收监控和恢复流程。记录先迁移再升级前后端最后注入配置的次序。回退旧版本前撤销匿名会话并处理临时绑定。更新 HTTP 操作清单与复述说明。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。模板与 Compose 输出一致，旧配置不变，恢复不依赖公共密钥，个人密钥仍严格验证。

```bash
git diff --check
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "feat(deploy): 透传公共服务配置并记录恢复流程" -- "${task_files[@]}"`。

### Task 20：整链路验收与回退演练

**文件**　`+T/helpers/guest-browser-fixture.ts`、`docs/operations/guest-public-services.md`、`apps/web/ARCHITECTURE.md`。

**测试**　`+apps/web/scripts/guest-public-services.browser.mjs`、`apps/web/scripts/retelling.browser.mjs`。

**接口**　参考 `apps/web/scripts/retelling.browser.mjs`，独立 Node Test 驱动 Vite、Playwright 与 `fork` 的本地测试 Agent，复用数据库保护、模拟模型与语音，退出时关闭各自启动的服务。

| 原型场景 | 重点断言 | 相关任务 |
| --- | --- | --- |
| 01 游客首页、02 对话与历史记录、03 公共模型菜单 | 首问只发送一次，刷新可见历史，菜单无登录或注册入口 | 13–15 |
| 04 生成知识文档、05 知识库与导出 | 生成后可打开文档，额度耗尽后仍能下载 Markdown | 8、16、17 |
| 06 登录前提醒 | 可取消并返回导出，确认切换后不继承游客记录，正式账号不消耗公共服务 | 6、13、15 |
| 07 准备复述、08 模拟录音、09 评估报告与导出 | 空库可导入示例，材料选择区独占一行，完成复述可下载报告 | 9、10、17、18 |
| 10 模型额度耗尽、11 搜索额度耗尽 | 仅在对应操作受阻时提示，保留输入与历史 | 7、16 |
| 12 录音中途到限 | 停止采集并保存尾句，已有转写可下载 | 9、18 |
| 13 公共服务未配置、14 平台当日额度耗尽 | 缺失、配置不全、全站到限均给出相同引导，操作前无额度提示 | 1、4、12、14、16 |
| 15 评估额度耗尽 | 评估受阻时保留复述内容，已有报告仍可导出 | 10、18 |

- [ ] **1. 写失败测试**　先编写 15 场景的浏览器断言并增加只读烟测，故意将夹具模型额度设为 0 验证成功路径会失败。

```ts
assert.equal(await page.getByText(/剩余.*次|剩余.*分钟|即将用完/).count(), 0)
assert.ok(materialTitle.y >= banner.y + banner.height)
assert.equal(guestRequestsAfterLogin, 0)
```

- [ ] **2. 验证失败**　执行下列命令，确认受控的零额度夹具无法生成首条回答。

```bash
pnpm --filter web exec node --test --test-concurrency=1 scripts/guest-public-services.browser.mjs scripts/retelling.browser.mjs
```

- [ ] **3. 实现**　恢复正常夹具，按 1350×852 和 390×844 验证两种侧栏、三个实际下载、空库与有文档几何位置、双标签切换和失败重试。对比原型 01–15，不依赖原型的模拟菜单。浏览器使用模拟音频，不请求真实厂商或麦克风。
- [ ] **4. 接入与异常处理**　用同一隔离库重启无公共配置服务验证历史可读、正式用户不受影响，再演练停用与清理。检查桌面壳外观、下载、唤醒及切换，分别记录已验证和环境未覆盖项。核查日志及快照无敏感值，只写脱敏结果。 桌面实测用 `pnpm --filter desktop dev` 连接在 localhost:3000 启动的独立测试渲染器并指向本地夹具，禁止使用开发者默认服务或真实数据。
- [ ] **5. 验证通过**　重跑步骤 2 的命令，再执行下列检查。15 场景可复现，全量回归、类型、架构检查与构建通过，无跨账号请求和额外公共用量。

```bash
pnpm --filter agent test:db
pnpm db:test:up
pnpm --filter agent test:identity
pnpm --filter agent test:backend
pnpm --filter agent test:mastra-pg
pnpm typecheck
pnpm --filter web lint
pnpm test
pnpm build
pnpm --filter web build:desktop
```

- [ ] **6. 独立提交**　按全局约束核对暂存范围，执行 `git commit --only -m "test(guest): 验证游客学习闭环和部署回退" -- "${task_files[@]}"`。

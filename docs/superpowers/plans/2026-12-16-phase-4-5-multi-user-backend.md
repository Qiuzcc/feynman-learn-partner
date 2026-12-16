# Phase 4 + 5 多用户后端实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 两名用户通过同一个后端独立管理设置、并行聊天、检索和恢复知识任务，互不读写对方数据。

**架构：** 独立 Hono 入口复用认证和双库工厂，Drizzle 管理业务约束，Mastra 管理运行状态。先打通业务层，再用真实 PG 验证跨实例写入协调，最后接入 Agent 和 Workflow；旧入口不切换。

**技术栈：** pnpm 11、TypeScript、Hono、Better Auth、Drizzle Kit、pg、PostgreSQL 17、Mastra、node:crypto、node:test。

**规格：** [联合设计](../specs/2026-12-16-phase-4-5-multi-user-backend-design.md) · [总设计](../specs/2026-12-16-feynman-learn-partner-architecture-design.md) · [账本](../progress/feynman-learn-partner.md)

## 全局约束

- D05/D06：用户审阅后在 `feat/phase-4-5-multi-user-backend` 原地内联执行。按顺序推进，保留 `4.x`、`5.x`，不在中间创建 PR。每次恢复核对账本、Git、PR 状态。
- 只用 `127.0.0.1:5433` 的 `feynman-learn-partner-test`。从根目录运行 `pnpm db:test:up`，每次重建后再次核对容器；数据库套件串行。禁止根目录 `db:migrate`、读取开发 `.env`、旧库导入、真实供应商请求和正式切换。
- 所有 Task 开始时登记当前位置；完成后勾选计划，账本只记证据、遗漏、下一步，下次补哈希。每 Task 仅暂存列出的文件、配套测试、计划和账本，执行 `git diff --cached --check`、检查暂存差异，然后 `git commit -m` 使用步骤 5 的消息。失败时停止并记录阻塞，不跳过失败断言。
- 下文 `T` 表示 `pnpm --filter agent test:backend`，`V` 表示 `pnpm typecheck:agent`。每次红灯运行 T，必须为指定行为断言失败而非导入或环境错误；绿灯串行运行 T、V，要求全部通过。测试用 `node:test` 和 `node:assert/strict`；断言变量均由对应场景产生，只输出布尔值和非敏感状态。

## 审查重点

1. 同一账户两端保存时，连通性测试较晚返回的旧设置不能覆盖新版本（4.4）。
2. 密钥为空表示沿用，但改地址不能把原密钥带到另一服务（4.3、4.4）。
3. 流已断开而模型仍在写，另一实例不能与旧写入交错（5.1、5.4）。
4. 暂停期间删除模型，恢复不能改用新默认，也不能永久阻塞线程删除（5.5）。
5. 文档已提交但快照未完成，重启重试不能覆盖用户编辑或复活删除记录（4.5、5.5）。

---

## 文件与接口约定

`A/` = `apps/agent/`，`S/` = `A/src/`，`B/` = `S/backend/`（新增）。每个任务列出的 `B/*.integration.ts` 为新测试；复用旧模块时仅抽取无副作用逻辑。不要导入 `S/mastra/index.ts`。新契约仅在新后端声明，旧客户端类型保持可编译。

| 文件组 | 职责 |
| --- | --- |
| `S/db/schema.ts`、`A/drizzle/` | 业务表、迁移及执行代次 |
| `B/fixture.ts`、`B/providers.ts` | 隔离库、真实登录、双实例与本机可控外部服务 |
| `B/storage.ts`、`B/server.ts`、`B/main.ts` | 双库、认证路由、生命周期与启动命令 |
| `B/credentials.ts`、`B/settings.ts`、`B/documents.ts` | 密文、事务、任务登记与文档 |
| `B/execution.ts`、`B/memory.ts`、`B/runtime.ts` | 执行权、受控写入、按用户解析运行配置 |
| `B/*-routes.ts`、`B/workflow.ts` | 业务 HTTP/SSE 与知识任务适配 |

共用类型：`Pools = ReturnType<typeof createDatabasePools>`，`Db = Pools['db']`，`Owner = Readonly<{ userId: string; resourceId: string }>`，`Ref = { modelEntryId: string; connectionId: string }`。4.1 在 `B/fixture.ts` 定义测试池类型，4.2 在 `B/server.ts` 导出生产类型（池类型直接从工厂推导，不能引用夹具），4.4 在 `B/settings.ts` 导出 `Ref`。各任务中的测试名与断言为最小验收片段，不限定测试内部局部变量。

### Task 4.1：业务表与重复迁移

**文件：** 修改 `S/db/schema.ts`、`A/package.json`；生成 `A/drizzle/` 下 SQL、快照与 journal；新增 `B/fixture.ts`、`B/schema.integration.ts`。

**接口：** `prepareBackendDatabase(): Promise<Pools>` 复用 `S/db/test-postgres.ts` 的环境核验；导出 `userSettings`、`modelConnections`、`modelEntries`、`knowledgeRuns`、`knowledgeDocuments`。

- [x] 1. 测试 `重复迁移保留数据且拒绝跨用户引用`：`assert.equal(appTableCount, 5)`、`assert.deepEqual(crossOwnerSqlStates, ['23503','23503','23503'])`，分别覆盖条目、默认模型、文档；同地址不同用户可共存，观测库无业务表。
- [x] 2. 添加 `test:backend` = `node --import tsx --test --test-concurrency=1 src/backend/*.integration.ts`，运行 T，确认空 app schema 未满足五表断言。
- [x] 3. 实现规格中的主键、组合外键、唯一约束、状态、索引和正文长度；运行引用保留 ID 而不外键级联删除模型。执行 `pnpm db:generate`，确认只变更 app 对象。夹具显式传测试环境执行 Agent 包迁移两次，清理本次数据并关闭池。
- [x] 4. 运行 `pnpm test:db && pnpm db:test:up`，再运行 T、V，确认迁移和既有双库检查均通过。
- [x] 5. 提交 `feat(agent): 建立用户业务表与归属约束（4.1）`。

### Task 4.2：独立后端与可信请求主体

**文件：** 新增 `B/storage.ts`、`B/server.ts`、`B/server.integration.ts`；修改 `B/fixture.ts`、`S/identity-validation/server.ts`、`S/pg-validation/storage.ts`、`S/pg-validation/service.ts`、`A/package.json`、`pnpm-lock.yaml`。

**接口：** `createBackendStorage(pools: Pools): Promise<{ mastra: Mastra; close(): Promise<void> }>`，`startBackend(options: BackendOptions): Promise<{ url: string; close(): Promise<void> }>`。`BackendOptions` 使用现有 `AuthOptions` 去掉 db，加 `pools: Pools`，4.3 加密钥；服务借用池，调用者负责最后关闭。`requireOwner(headers: Headers): Promise<Owner>` 绑定当前服务认证实例。

- [x] 1. 测试 `两端真实登录且只能访问白名单`：`assert.deepEqual([anonymous, valid, revoked, unavailable], [401,200,401,503])`；验证非可信来源、预检、默认框架和 Studio 路径不可访问、业务故障不就绪。
- [x] 2. 用 Phase 3 测试服务建立对照，运行 T，确认尚无同一服务的业务与观测域读写证据。
- [x] 3. 将现有白名单、来源处理、认证和 PG 退避清理抽成可注入工厂。保留旧探针接口，移除新路径对测试配置的依赖；将实际运行所需的认证、Hono、PG 适配依赖从 devDependencies 调整到 dependencies，锁定现有版本。夹具提供独立 Cookie 客户端和端口；关闭顺序为请求、观测、存储、池。
- [x] 4. 运行 T、V、`pnpm --filter agent test:identity`、`pnpm --filter agent test:mastra-pg`，每套前确认测试库就绪；观测断连不影响身份读取。
- [x] 5. 提交 `feat(agent): 组装独立认证与双库后端（4.2）`。

### Task 4.3：凭据封装与配置校验

**文件：** 新增 `B/credentials.ts`、`B/credentials.integration.ts`；修改 `B/server.ts`、`B/fixture.ts`。

**接口：** `createCredentials(encodedKey: string): { seal(scope: Scope, value: string): string; open(scope: Scope, envelope: string): string }`，`Scope = { userId: string; purpose: 'model' | 'search'; id: string }`。`BackendOptions` 增加 `encryptionKey: string`。

- [x] 1. 测试 `同值随机化且不可跨用户或用途解密`：`assert.equal(first === second, false)`、`assert.equal(roundTripMatches, true)`、`assert.throws(() => credentials.open(otherScope, first))`；覆盖错误主密钥、损坏标签、缺失与无效长度。
- [x] 2. 运行 T，确认服务仍可在无密钥时启动的断言失败。
- [x] 3. 用 `node:crypto` 实现规格的 AES-256-GCM，附加数据用固定顺序 JSON 数组，信封版本 1。严格校验 Base64 与 32 字节长度，随机 nonce 12 字节，标签 16 字节。失败只返回安全错误，不覆盖输入记录。
- [x] 4. 运行 T、V，确认重启同密钥可读取，捕获错误和日志不含合成标记。
- [x] 5. 提交 `feat(agent): 加密保存个人模型与搜索凭据（4.3）`。

### Task 4.4：版本化设置和模型事务

**文件：** 新增 `B/settings.ts`、`B/settings-routes.ts`、`B/settings.integration.ts`、`B/providers.ts`；修改 `B/server.ts`。

**接口：** `settingsFor(owner: Owner)` 为绑定 db 和 credentials 的工厂，返回 `getSettings(): Promise<View>`、`createModels`、`updateModel`、`deleteModel`、`saveWebSearch`、`saveConversationDefaults`。写方法沿用 `S/server/settings-service.ts` 同名参数，首参增加 `version: number`，返回 `Promise<View>`；`View = SettingsResponse & { version: number }`，不返回明文。`startProviders(): Promise<{ url: string; close(): Promise<void> }>` 为本机测试替身。

- [x] 1. 测试 `迟到的连接结果不覆盖新设置`：`assert.deepEqual(statuses.sort(), [200,409])`、`assert.equal(after.version, before.version + 1)`；覆盖首次读竞争、批量新增、默认切换与删除竞争、写入中途失败回滚、空密钥复测、改地址不发送原密钥、跨用户 404、无版本 400。
- [x] 2. 运行 T，确认新后端未提供设置响应。
- [x] 3. 对齐 `S/server/settings-routes.ts` 的方法和路径，去掉客户端身份输入，按规格解析 If-Match。外部测试完成后在 Drizzle 事务中条件更新、重验归属、清理空连接、返回同一事务快照；复用已有参数与连通性规则，不复用全局仓储。拒绝更改地址而未提供新凭据的请求。
- [x] 4. 运行 T、V，直接检查 PG 列与 HTTP 响应均不含合成明文；另一个账户版本和配置不变。
- [x] 5. 提交 `feat(agent): 按用户事务化管理模型与设置（4.4）`。

### Task 4.5：运行登记与文档持久化

**文件：** 新增 `B/documents.ts`、`B/document-routes.ts`、`B/documents.integration.ts`；修改 `B/server.ts`。

**接口：** `RunRef = Ref & { runId: string; threadId: string; anchorMessageId: string | null }`；`documentsFor(owner: Owner)` 提供 `register(run: RunRef): Promise<void>`、`save(runId: string, title: string, content: string): Promise<{ documentId: string; savedAt: string }>` 及旧文档服务去掉 resourceId 的列表、访问、收藏、编辑和删除接口。登记和生成保存仅内部调用。

- [x] 1. 测试 `同一运行只保存一次且删除不复活`：`assert.equal(new Set(ids).size, 1)`、`assert.equal(afterRetry.content, edited)`、`assert.equal(countAfterDeleteRetry, 0)`。覆盖 0、1、200000、200001 字符，跨用户操作、排序和服务重启。
- [x] 2. 运行 T，确认文档路由尚未发布。
- [x] 3. 对照 `S/server/knowledge-document-routes.ts` 实现应用路由。事务锁定本人运行登记，插入正文并写完成标记；重复请求返回既有凭据，删除后同一运行返回 409。验证用户、线程、运行组合，文档不依赖客户端文件。
- [x] 4. 运行 T、V，复核 Phase 4 五项证据；注明此处用登记夹具，真实 Workflow 见 5.5。
- [x] 5. 提交 `feat(agent): 持久化个人知识文档与幂等保存凭据（4.5）`。

### Task 5.1：跨实例执行权与失锁验证门槛

**文件：** 新增 `B/execution.ts`、`B/execution.integration.ts`；修改 `B/storage.ts`、`S/db/schema.ts`、`A/drizzle/` 生成物。

**接口：** `Execution = { threadId: string; generation: bigint; signal: AbortSignal }`；`withExecution<T>(owner: Owner, threadId: string, work: (execution: Execution) => Promise<T>): Promise<T>`。`guardWrite<T>(execution: Execution, write: (tx: Tx) => Promise<T>): Promise<T>`，`Tx` 从 `Db['transaction']` 回调推导。

- [x] 1. 测试 `接管后旧代不能迟写`：两真实服务实例用屏障暂停旧执行，释放其测试锁连接，第二实例接管，再放行旧写入。`assert.deepEqual(lateWrites, { messages: 0, memory: 0, snapshots: 0, documents: 0 })`。另测同线程冲突、不同线程重叠、预算耗尽与异常释放。
- [x] 2. 运行 T，确认无协调时存在重叠或旧写入；先核实锁定版本的公开 PG 存储事务能力。
- [x] 3. `pnpm db:generate` 生成 app 线程代次表迁移。受限专用连接非阻塞取 advisory lock，锁内事务推进代次，所有短写事务锁行核对代次。锁断开取消，finally 解锁或销毁连接。使用真实 Mastra 存储 API 证明异步写入同样受控；不能对框架路径提供同事务保障则登记阻塞并暂停，不以自建表模拟通过。
- [x] 4. 运行 T、V，验证有序接管、旧代写入全部拒绝、无连接泄漏，记录适配器能力证据后才允许后续任务。
- [x] 5. 提交 `feat(agent): 协调跨实例线程执行与失锁写入（5.1）`。

### Task 5.2：会话和记忆作用域

**文件：** 新增 `B/memory.ts`、`B/conversation-routes.ts`、`B/memory.integration.ts`；修改 `B/server.ts`、`B/storage.ts`、`S/mastra/memory.ts`。

**接口：** `ownedThread(owner: Owner, threadId: string): Promise<StorageThreadType>` 使用 Mastra 线程类型；`mergeWorkingMemory(owner: Owner, patch: Record<string, unknown>, execution: Execution): Promise<void>`。只由已验证的线程操作调用。

- [x] 1. 测试 `跨线程工作记忆合并但观察记忆独立`：`assert.deepEqual(Object.keys(merged).sort(), ['a','b'])`、`assert.equal(foreignMessages.length, 0)`；覆盖列表、消息、标题、删除、同字段提交顺序、非本人 404。
- [x] 2. 运行 T，确认缺失受保护的线程读写路径。
- [x] 3. 将旧记忆工厂参数放宽至兼容 PG 的公开存储契约；显式设置观察记忆 thread、工作记忆 resource、最近 20 条、关闭语义召回。用户级短事务内重读合并。按 `S/server/conversation-routes.ts` 对齐会话能力，服务器生成线程 ID，校验消息父线程；删除和绑定更新与 5.1 协调，阻止删除未结束任务所在会话。
- [x] 4. 运行 T、V 和 `pnpm test:agent`，证明旧工厂仍工作，跨用户请求无写入副作用。
- [x] 5. 提交 `feat(agent): 隔离会话与协调跨线程记忆（5.2）`。

### Task 5.3：请求级模型和工具

**文件：** 新增 `B/runtime.ts`、`B/runtime.integration.ts`；修改 `B/settings.ts`、`B/conversation-routes.ts`、`B/providers.ts`、`B/storage.ts`、`B/memory.ts`。

**接口：** `bindModel(owner: Owner, threadId: string, modelEntryId?: string): Promise<Ref>`、`resolveModel(owner: Owner, ref: Ref): Promise<LanguageModel>`（AI SDK 类型）、`search(owner: Owner, query: string): Promise<unknown>`。服务端闭包使用 4.3 与 4.4，模型对象禁止序列化。

- [x] 1. 测试 `双用户并行解析各自模型及搜索`：`assert.deepEqual(matches, [true,true])`、`assert.equal(fallbackCalls, 0)`；覆盖默认切换、空配置、同连接换密钥、显式重选、被删引用、工具和记忆模型。
- [x] 2. 运行 T，确认现有会话未绑定模型引用，无法分别调用本机端点。
- [x] 3. 复用 `S/mastra/model-registry.ts` 无状态能力；通过请求级上下文传主体、引用、推理配置及执行代次，调用时重新解析，不传明文。共享 Agent 定义，不复用旧入口的默认模型闭包。创建与显式更新线程时只写受控引用。
- [x] 4. 运行 T、V，核对本机端点匹配布尔结果、元数据无合成密钥，未配置用户不触发外部调用。
- [x] 5. 提交 `feat(agent): 按请求解析个人模型和搜索工具（5.3）`。

### Task 5.4：聊天流、上下文和建议

**文件：** 新增 `B/chat-routes.ts`、`B/chat.integration.ts`；修改 `B/server.ts`、`B/runtime.ts`、`B/providers.ts`。

**接口：** `streamChat(owner: Owner, request: Request): Promise<Response>`；沿用 `S/mastra/chat-route.ts`、`S/server/context-routes.ts`、`S/server/suggestions-routes.ts` 的事件及业务字段，去掉客户端归属字段。

- [x] 1. 测试 `同线程先冲突后释放，不同线程真实重叠`：`assert.equal(conflict.status, 409)`、`assert.equal(conflictIsStream, false)`、`assert.equal(maxConcurrent, 2)`；覆盖撤销、错误、取消、标题、建议、上下文与重连。
- [x] 2. 运行 T，确认两个独立客户端无法收到各自有效事件流。
- [x] 3. 认证、线程检查、模型解析与取锁先于响应头；以独立完成信号让 5.1 的 work 等待流消费、模型取消和记忆落库，不在创建 Response 时释放。独立生成建议也受互斥保护，内部标题生成复用同次执行；只读上下文不持锁。
- [x] 4. 运行 T、V，检查每条流只含对应标记；断开后下一次请求能完成，旧写入不可越代。
- [x] 5. 提交 `feat(agent): 贯通受保护聊天流与生成生命周期（5.4）`。

### Task 5.5：知识任务恢复与文档一致性

**文件：** 新增 `B/workflow.ts`、`B/workflow-routes.ts`、`B/workflow.integration.ts`；修改 `B/server.ts`、`B/storage.ts`、`B/documents.ts`、`S/mastra/workflows/knowledge-doc.ts`。

**接口：** `workflowFor(owner: Owner)` 返回沿用 `S/server/knowledge-doc-service.ts` 去掉 resourceId 的 start、get、list、resume 和草稿操作；`reconcile(runId: string): Promise<void>` 在受控执行中核对登记、快照和保存凭据。Workflow 工厂同步返回，不能将带 `.then` 的构建器作为 Promise 返回值。

- [x] 1. 测试 `暂停后重启只允许本人恢复一次`：`assert.deepEqual(resumeStatuses.sort(), [202,409])`、`assert.equal(foreignStatus, 404)`、`assert.equal(savedCount, 1)`。另测消息锚点、空线程、聊天冲突、丢失快照、模型失效、提交后中断、删除后重试。
- [x] 2. 运行 T，确认跨实例恢复和最终保存尚不成立。
- [x] 3. 参照 `S/server/knowledge-doc-routes.ts` 接入真实 Workflow；同步确认获锁与登记后返回运行 ID，后台执行至暂停或终态才释放。重读归属与步骤，按原锚点生成；恢复提交携带当前暂停步骤标识，拒绝旧步骤重放。引用失效写失败终态并解除阻塞；重启协调只在获得线程执行权后处理，不重放不明确的外部调用。
- [x] 4. 运行 T、V、`pnpm test:agent`；核对真实快照不含凭据，用户编辑未丢失，旧 Workflow 回归通过。
- [x] 5. 提交 `feat(agent): 校验知识任务归属并恢复暂停执行（5.5）`。

### Task 5.6：可启动入口与联合验收

**文件：** 新增 `B/main.ts`、`B/joint.integration.ts`；修改 `A/package.json`、`B/fixture.ts`、`B/server.ts`；如启动依赖位置改变同步 `pnpm-lock.yaml`。

**接口：** `main(env: NodeJS.ProcessEnv): Promise<void>`；`pnpm --filter agent start:backend` 使用 `node --import tsx src/backend/main.ts`，显式配置服务地址、可信来源、双库、注册策略、认证与加密密钥。不得隐式加载 `.env`。仅入口处理 SIGINT/SIGTERM。

- [x] 1. 测试 `两个独立进程贯通真实登录到文档恢复`：`assert.equal(overlap, true)`、`assert.equal(crossOwnerSuccesses, 0)`、`assert.equal(secretMarkerDetected, false)`、`assert.deepEqual(signals.sort(), ['logs','metrics','traces'])`。验证观测离线与恢复、业务失败不就绪、关闭后无残余锁。
- [x] 2. 运行 T，确认仅进程内工厂不能提供独立启动和重启证据。
- [x] 3. 实现入口及启动脚本，运行依赖含 tsx。用测试夹具传入已核验的隔离配置，在回环地址启动两进程。验证认证、设置、跨实例 SSE、搜索、记忆、Workflow、文档、观测全链路；观测故障仅针对测试观测连接，不停止共享业务库。
- [x] 4. 串行运行 `pnpm typecheck && pnpm test && pnpm test:db`。每个后续套件前执行 `pnpm db:test:up` 并核验隔离环境，依次 `pnpm --filter agent test:mastra-pg`、`pnpm --filter agent test:identity`、`pnpm --filter agent smoke:identity`、T。分别记录结果、未覆盖项及退出清理；不以旧三端通过替代联合验收。
- [x] 5. 提交 `test(agent): 验收多用户后端独立启动与跨实例恢复（5.6）`。

## 交付

对 `3ac8ff8..HEAD` 做一次独立整分支审查，复核 D06、两组验收和未覆盖项，修正后重跑受影响测试与最终回归。核对账本与差异一致，按用户整合选择处理单个 PR，创建后补链接，禁止自动合并或宣称已部署。

## 审查修复

- [x] 独立审查 `3ac8ff8..65cc858`，按用户批准仅进行一轮 Critical/Important 修复，不派发第二轮审查。
- [x] 修复执行代次、Workflow 业务写入、崩溃对账、续约与释放、容量清理、运行依赖、空密钥测试范围及旧路由契约。
- [x] 后端 19/19、全仓类型检查、三端 470/516/23、双库 1/1、Mastra PG 19/19、观察记忆 8/8 通过。
- [x] Minor M1/M2 延期；M1 原文待核实，M2 为无显式端口时可能绑定端口 0。
- [x] 提交审查修复 `f9fe04b` 并创建单个 [PR #7](https://github.com/Qiuzcc/feynman-learn-partner/pull/7)，待合入。

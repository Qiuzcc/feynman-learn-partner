# Phase 7 · PostgreSQL 切换与旧架构清理实现计划

> **面向代理式工作者：** 按项目 AGENTS.md 使用 superpowers:executing-plans 在当前分支内联执行，逐任务跟踪复选框。不使用 worktree 或子代理驱动开发。

**目标**　让本地 Web、Desktop 和后端构建统一使用独立 PostgreSQL 服务，保留旧版离线恢复能力。

**架构**　以 `src/backend/main.ts` 作为唯一业务启动入口。先验证恢复，再切换脚本，用新后端的真实请求覆盖旧产品行为，最后移除旧实现。保留隔离的 Studio 验证入口。

**技术栈**　Node.js、pnpm 11.28.5、TypeScript、tsx、esbuild、Hono、Better Auth、Drizzle、Mastra、PostgreSQL 17、Vitest、node:test、Playwright、Electron。

**规格**　[Phase 7 设计](../specs/2026-12-17-phase-7-postgres-cutover-design.md) · [进度记录](../progress/feynman-learn-partner.md) · 基线 `93e4725` · 分支 `codex/phase-7-postgres-cutover`。

## 全局约束

- 新业务库从空库初始化。旧账户、会话、文档、设置和密钥均不导入。用户重新注册并自行配置模型与搜索。
- PostgreSQL 17 使用独立业务库和观测库。开发端口 5432，自动化仅用测试项目 `feynman-learn-partner-test` 的 `127.0.0.1:5433`，串行运行数据库套件。
- 自动化使用合成账户和回环模型、搜索替身。不得读取开发密钥、写开发库、重置已有卷或调用真实供应商。
- 保留认证、预期用户校验、工作区隔离、执行租约与代次保护。Desktop 仅包含外壳和 Web，不启动后端。
- 不提交数据库、备份、密钥、用户正文或原始日志。未验收前不开放真实写入，不自动合并或部署。

## 审查重点

1. 后端进程缺少端口或密钥时，立即失败并定位配置项，不打印值或退回旧入口（7.2）。
2. 已有服务环境变量但新账户未配置模型时，返回 409，不发模型或搜索请求（7.3）。
3. 恢复副本漏掉 WAL 或关联文档时，在使用前发现缺失，不能凭主库可打开判定成功（7.1）。
4. 旧窗口迟到写入或用户切换时，不修改另一账户的设置、记忆与文档（7.3）。
5. 本机源码可运行但构建产物仍指向旧入口时，直接启动产物的冒烟必须失败（7.2、7.5）。

---

## 文件与执行约定

下文 `A/` 为 `apps/agent/`，`B/`、`M/`、`S/`、`P/` 分别为其 `src/backend/`、`src/mastra/`、`src/server/`、`src/pg-validation/`。命令均从仓库根执行。花括号枚举同目录文件。

| 任务 | 主要落点及职责 |
| --- | --- |
| 7.1 | 新建 `docs/operations/legacy-recovery.md`，提供旧版停写、清单、恢复、回退与演练方法 |
| 7.2 | 根与 Agent 脚本、示例环境、`B/main.ts` 和构建脚本统一启动契约，补齐本地说明 |
| 7.3 | `B/*.integration.ts`、`P/*.integration.ts` 承接持久化测试，编制逐文件覆盖清单 |
| 7.4 | 按清单清理 `M/`、`S/` 和导入脚本，同步依赖与锁文件 |
| 7.5 | `B/client.smoke.mjs` 隔离证据目录，进度记录登记代码验收与实际切换状态 |

- 依次执行 7.1–7.5。每项先更新进度，完成后登记证据、缺口和下一步。首次提交带上设计、计划和 Phase 6 合入记录。每项只暂存当项文件与文档，检查 `git diff --check`、`git diff --cached --check` 和 `git diff --cached --stat` 后按指定消息提交一次。
- 各数据库套件前运行 `pnpm db:test:up` 并用 `A/src/db/test-postgres.ts` 的 `testContainer()` 核实项目、端口、卷。复用测试夹具迁移，不在自动化中调用根 `db:migrate`。发现配置不匹配、外联或开发库写入风险立即停止。
- 行为改动先跑失败用例，确认失败原因，再实现并重跑。已有行为的迁移先在旧实现和对应新接口上建立对照，确实存在缺口才改产品代码。断言片段沿用所在测试的局部变量。纯文档、删除和重构用演练、编译及前后回归验证。

### Task 7.1：旧库备份与恢复演练

**文件**　创建 `docs/operations/legacy-recovery.md`。依据 `M/storage-url.ts`、`git show 99af292:apps/desktop/electron/settings.ts`、[架构回退约定](../specs/2026-12-16-feynman-learn-partner-architecture-design.md#切换与回退)。

**接口**　规程接收已确认停写的源目录、独立空备份目录、独立空恢复目录。输出仅含相对文件名、大小和 SHA-256 的私有清单，以及可登记的脱敏结论。实际旧库、旧安装和密钥的操作留到正式切换窗口。

- [x] 1. 写明旧 Web 服务和每个 Desktop 安装如何确定版本、实际路径、日志文件、附件与独立配置。核对写入者、源文件稳定性及可用空间。源与目标不得重叠，拒绝覆盖、路径逃逸和跟随外部符号链接。
- [x] 2. 在规程提供一次性演练命令，使用 `umask 077`、`mktemp -d` 和 Python 3 标准库 sqlite3。在临时目录创建主库和附件，启用 WAL、禁用自动检查点，建表后检查点，再提交标记行。仅让合成写入子进程以 `os._exit(0)` 退出以保留 WAL。确认无活动写入者，且 WAL 非空。此演练不引入项目 SQLite 依赖或长期业务夹具。
- [x] 3. 先生成源清单。分别在两个临时副本漏掉 WAL、篡改附件，执行清单校验，预期两次均非零。核对缺失、额外、长度或摘要不符均会中止。只在副本执行负例。
- [x] 4. 将主库、存在的所有伴随文件和附件完整复制到受限备份目录，再恢复到另一空目录。先校验两份清单，再在恢复目录执行以下断言，最后复核源和备份的文件摘要未变。

```python
assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
assert db.execute("SELECT marker FROM probe").fetchall() == [("phase7",)]
assert (restored / "knowledge-docs" / "probe.md").read_bytes() == b"phase7"
```

- [x] 5. 记录演练命令、结果和真实切换检查表。正式切换时另需匹配旧版加载、抽查记录与文档、离线保管、还原旧路径及开放写入后的回退限制。缺真实证据时 R04 保持开放。
- [x] 6. 提交 `docs(ops): 补齐旧库一致性备份与恢复演练规程`。

### Task 7.2：切换开发、配置与构建入口

**文件**　修改 `package.json`、`.env.example`、`A/package.json`、`pnpm-lock.yaml`、`B/main.ts`。创建 `A/scripts/{build-backend.mjs,backend-built.smoke.ts}`、`B/entry-probe.ts`、`B/config.ts`、`B/config.test.ts`、`B/entry.integration.ts`、`docs/operations/local-development.md`。复用 `B/{server,credentials,fixture}.ts` 和 `A/src/db/pools.ts`。

**接口**　`readBackendConfig(env: NodeJS.ProcessEnv)` 返回 `{baseURL: string; origins: string[]; registrationOpen: boolean; secret: string; encryptionKey: string}`。保持 `main(env: NodeJS.ProcessEnv): Promise<void>` 及独立的 `BACKEND_DEEPSEEK_BASE_URL` 测试替身注入。在 `B/entry-probe.ts` 共享 `probeEntry(mode: 'source' | 'built'): Promise<void>`，由源码集成和构建冒烟分别调用。配置错误只暴露变量名。数据库连接在 `createDatabasePools(env)` 校验，凭据格式复用 `createCredentials`。

- [x] 1. 用现有入口的子进程先验证缺端口、端口 0、无效密钥、错误布尔值、空来源和缺失库地址。对子进程设置超时并在 finally 终止。用合成值检查非零退出、可定位变量和无泄漏。对匿名、登录及禁用注册增加正常流程对照。

```ts
assert.notEqual(exitCode, 0)
assert.ok(output.includes(invalidKey))
assert.ok(!output.includes(secretMarker))
assert.equal(session.status, 200)
assert.equal(await session.json(), null)
```

- [x] 2. 运行 `pnpm --filter agent exec node --import tsx --test src/backend/entry.integration.ts`，确认现有入口无法定位错误项或接受空端口。先用未触及构建的源码入口复现，不能把缺少产物当作红灯。
- [x] 3. 提取解析函数，解析 URL 后要求有效显式端口且非 0，不把默认端口归一化为空后交给监听器。保留回环绑定、来源白名单、凭据校验、进程信号清理和观测降级。启动失败按配置、数据库、监听阶段输出安全摘要。给解析函数补 `pnpm --filter agent exec vitest run src/backend/config.test.ts`，覆盖有效随机回环端口、逗号空项、关闭注册及无效输入。
- [x] 4. Agent 的 `dev` 通过 `scripts/dev-backend.mjs` 监听源码并运行 `node --import tsx src/backend/main.ts`。审查复现原定 `node --watch` 在配置错误后仍驻留，因此改为仅在源码变化时重启，正常传递入口退出码。由 `B/dev.integration.ts` 使用临时配置验证。根 `dev:backend` 用 `dotenv -e .env -- pnpm --filter agent dev`，`dev:agent` 转调它。根 `dev` 用已有 `concurrently -k` 运行 `pnpm dev:backend` 与 `pnpm dev:web`，保留 `dev:desktop`、`start:backend`、`studio:pg` 的职责。根 `dev:backend`、`dev:web`、`dev:desktop` 用 `dotenv -e "${DEV_ENV_FILE:-.env}" -- …` 选择文件，自动化通过 `DEV_ENV_FILE` 指向仓库外的临时合成配置，不读取默认文件。保持 Vite 的变量显式注入策略，验证前端产物不含合成密钥。
- [x] 5. 按设计配置表更新示例，去除旧全局模型、搜索、存储与按条数清理变量。说明首次建库、已有卷、两终端调试、配置密钥、注册与模型设置、匿名探测和停止方法。禁止覆盖本机 `.env`。
- [x] 6. 在 Agent 声明与 Desktop 同范围的 esbuild 开发依赖。构建脚本以 Agent 目录为工作目录，入口 `src/backend/main.ts`，`bundle: true`、`platform: 'node'`、`format: 'esm'`、`packages: 'external'`，将 `@feynman-learn-partner/contracts` 映射到工作区 `packages/contracts/src/index.ts` 的绝对路径并内联。输出 `dist/backend.mjs`，保留 `import.meta.url` 入口判断。脚本 `build` 调用构建器，`start` 运行 `node dist/backend.mjs`，更新锁文件。
- [x] 7. 测试源码和产物共用探针。执行 `pnpm --filter agent build` 后用独立的 `node dist/backend.mjs` 进程探测，不注入 tsx。真实注册、登录、读取设置、拒绝未授权来源、禁用注册后已有用户仍可登录；关闭进程后端口释放。将产物测试独立为 `A/scripts/backend-built.smoke.ts`，由 `pnpm --filter agent smoke:built` 先构建再用 `tsx scripts/backend-built.smoke.ts` 启动探针。探针显式启动纯 Node 子进程，普通 `test:backend` 不依赖预先生成的 dist。
- [x] 8. 重跑源码测试、`pnpm --filter agent smoke:built`、`pnpm --filter agent typecheck`。确认源入口、产物均不访问旧库。
- [x] 9. 提交 `feat(agent): 统一 PostgreSQL 后端开发和构建入口`。

### Task 7.3：将有效的旧测试迁到真实 PostgreSQL

**文件**　创建 `B/conversations.integration.ts`、`docs/superpowers/progress/phase-7-test-coverage.md`。补充 `B/{chat,memory,settings,runtime,documents,workflow,expected-user}.integration.ts`、`P/{business,observability,capacity}.integration.ts`。旧文件清单见下表。此项先取得替代证据，7.4 再移除旧文件。

**接口**　复用 `prepareBackendDatabase()`、`registerClient(url, suffix)`、`startProviders()` 和 `startBackend(options)`。按 `B/runtime.integration.ts` 构造带 Cookie、Origin、`X-Expected-User-Id` 的请求。设置写入另发带双引号的 `If-Match`。单测继续用 Vitest，后端和 PG 集成分别由 `test:backend`、`test:mastra-pg` 的文件匹配自动收集。

| 源测试（省略 `.test.ts`） | 迁移或保留方式 |
| --- | --- |
| `S/conversation-service.integration`、`S/latest-user-edit.integration`、`S/observational-memory-maintenance.integration` | 新增会话 HTTP 集成，补齐聊天、记忆和编辑失败路径 |
| `M/memory`、`M/agents/personal-assistant` | PG 真实重启、记忆范围、两种工具、请求模型与标题状态；纯逻辑可留 Vitest |
| `S/settings-{repository,routes}`、`M/tools/deepseek-tools` | 对照设置及运行时集成。工具文件只迁移间接建库的部分，保留模拟 fetch 的工具测试 |
| `S/knowledge-document-{repository,service,routes}` | 对照 `B/documents.integration.ts`，补齐列表、权限和变更行为 |
| `S/knowledge-doc-{routes,service}`、`M/workflows/knowledge-doc` | 对照 `B/workflow.integration.ts` 和 `B/joint.integration.ts`，保留纯转换和生成器断言 |
| `M/index`、`M/observability`、`M/observability-maintenance.integration` | 新入口探针和 PG 观测套件。按 D03 退役按条数删除的实现专属断言 |
| `M/storage-url`、`S/settings-migration`、`S/conversation-title-migration{,.integration}` | 仅证明已废弃的 URL、导入和回填协议，列明退役依据。新会话标题及配置仍验收 |

- [x] 1. 对 `93e4725` 执行下列盘点并沿导入链补齐旧路由、服务和测试。把现有产品行为映射到目标文件与测试名，给每个退役项写明原因。旧 `S/settings-migration.test.ts` 从 Agent 目录执行时会加载开发 `.env`，整文件归入旧导入协议退役项。7.3 的 Vitest 对照命令为 `pnpm --filter agent exec vitest run --exclude src/server/settings-migration.test.ts`，记录该排除和前后结果。7.4 删除旧导入后恢复无过滤全套。

```bash
git grep -nE 'LibSQLStore|@libsql/client|SettingsRepository|KnowledgeDocumentRepository|MASTRA_STORAGE_URL|settings-migration|conversation-title-migration' 93e4725 -- apps/agent/src
```

- [x] 2. 在新套件先建立对照。通过 `POST /conversations` 创建会话、修改标题并重启复查。为四条消息设置不同时间，`GET /conversations/:id/messages?limit=2` 后用 `before=nextCursor` 取第二页。以第一条助手答复的 ID 调用 `POST /conversations/:id/forks`，检查前缀内容、独立线程及失败补偿。验证编辑最新提问后旧尾部消失、保留前缀的观察记忆重建、空前缀无残留。
- [x] 3. 测试账户 A 配置模型和搜索、B 未配置，即使环境内有合成旧密钥，B 也无默认模型或搜索能力。轮换 A 密钥后重新读取，旧版本保存及错配身份写入均失败，原数据不变。使用回环替身记录调用次数，断言返回内容无密钥。
- [x] 4. 构造两个用户和多条文档，验证 `/knowledge-docs` 的 recent、favorites、created 排序、访问、编辑、收藏、删除和跨用户 404。覆盖暂停时锚点、重启后恢复、保存失败、重复保存、删除后重试不复活。PG 观测验证三类信号位置、合成敏感字段遮盖、清理保护和故障恢复。
- [x] 5. 用以下关键断言复核对应场景。先执行 `pnpm --filter agent test:backend` 和 `pnpm --filter agent test:mastra-pg`。失败时在对应 `B/{conversation-routes,chat-routes,memory,runtime,documents,workflow}.ts` 或共享模块最小修复，禁止恢复全局回退。已通过的等价测试直接引用。

```ts
assert.deepEqual([...older.messages, ...newer.messages].map(m => m.id), orderedIds)
assert.notEqual(fork.conversation.id, source.id)
assert.equal(fork.messages.length, 2)
assert.equal(empty.status, 409)
assert.equal(providers.calls.length, beforeEmpty)
assert.equal(foreignVisit.status, 404)
assert.deepEqual(await readOwnerState(), beforeLateWrite)
```

- [x] 6. 每例用 finally 或 `t.after` 关闭运行时、连接和替身，按本轮 ID 清理合成数据。重跑两个套件、步骤 1 的 Vitest 对照和 `pnpm typecheck:agent`，清单无遗漏，无额外跳过或意外外联。
- [x] 7. 提交 `test(agent): 用 PostgreSQL 覆盖旧会话设置与文档行为`。

### Task 7.4：清除旧入口、依赖与测试夹具

**文件**　修改 `A/package.json`、`pnpm-lock.yaml`、`M/{model,model-registry}.ts`、`S/conversation-service.ts` 及关联测试。删除下列已被替代的模块及对应专属测试，依 7.3 清单拆分混合测试。

**接口**　保持 `createAgentMemory`、`createPersonalAssistant`、`createRuntimeModel`、`RuntimeModelResolver`、`createKnowledgeDocWorkflow` 和 `B/storage.ts` 的使用契约。纯类型与错误类保留原导入路径。业务后端不得再从环境导入全局用户设置。

- [x] 1. 保存 7.3 通过结果，运行 `pnpm --filter agent why @mastra/libsql` 与 `pnpm --filter agent why @libsql/client` 记录清理前依赖。确认所有待删测试都有对应验收或明确退役原因。
- [x] 2. 删除 `A/src/scripts/import-settings-from-env.ts` 和 `settings:import-env`。移除 `M/{index,storage-url,observability,observability-maintenance,cors,chat-route,context-usage-fallback}.ts` 及被替代的测试，包括 `M/chat-route-settings.test.ts`。保留 `B/chat-routes.ts` 的流式压缩与 `P/` 下的 PG 观测实现。
- [x] 3. 清理 `S/{settings-migration,settings-repository,settings-service,conversation-title-migration,knowledge-document-repository,knowledge-document-service,thread-mutation-guard}.ts` 和 `S/{settings,conversation,context,knowledge-doc,knowledge-document,suggestions}-routes.ts` 的旧路由及专属测试。保留 `S/knowledge-doc-service.ts`，它仍被新 Workflow 使用。整理 `S/conversation-service.ts` 中失去调用者的旧服务实现，保留共享类型和错误类。同步更新 7.3 清单。
- [x] 4. 移除 `createModelFromEnvironment`、`createDefaultRuntimeModelFallback` 及仅为旧入口服务的解析分支。保留请求级解析、设置类型、模型连接测试、上下文、最新消息编辑、记忆维护和建议生成。检查 `M/tools/deepseek-tools.test.ts` 无间接仓储导入。运行 `pnpm typecheck:agent` 找出未断开的引用，逐个处理。
- [x] 5. 执行 `pnpm --filter agent remove @libsql/client @mastra/libsql`，只保留相关锁文件变化。重新安装并复核依赖图。下面第一条检索应无匹配（退出 1），后两条不应显示应用实际使用的 LibSQL 依赖。逐项核实剩余可选 peer 元数据，禁止手删锁文件条目。

```bash
git grep -nE '@mastra/libsql|@libsql/client|LibSQLStore|MASTRA_STORAGE_URL|MASTRA_OBSERVABILITY_MAX_TRACES|settings:import-env|import-settings-from-env|mastra build' -- package.json .env.example apps packages
pnpm --filter agent why @mastra/libsql
pnpm --filter agent why @libsql/client
```

- [x] 6. 执行 `pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm test:agent`、`pnpm --filter agent test:backend`、`pnpm --filter agent smoke:built`。清点 `git diff --name-status`，确保没有删除数据、文档附件、现有 PG 迁移或验证专用 Studio。
- [x] 7. 提交 `refactor(agent): 移除 LibSQL 和旧版全局设置入口`。

### Task 7.5：全量回归与放行记录

**文件**　修改 `B/client.smoke.mjs`、`docs/superpowers/progress/{feynman-learn-partner,phase-7-test-coverage}.md`、`docs/operations/{legacy-recovery,local-development}.md`。复用 `P/{capacity,observability}.integration.ts` 以及 `A/src/identity-validation/smoke.mjs`。回归时修正 `A/src/identity-validation/{session,identity}.integration.ts` 的过期时间夹具。

**接口**　继续使用 `pnpm --filter agent smoke:client`，保留 `CLIENT_SMOKE_CHROMIUM` 与 `CLIENT_SMOKE_NEGATIVE`。证据输出到 `.superpowers/sdd/2026-12-17-phase-7-postgres-cutover/client-smoke/<本轮唯一目录>/result.json`，不得覆盖 Phase 6 结果。进度记录只写脱敏摘要。

- [x] 1. 核对 Node、pnpm、Docker、Chromium、Electron 与 macOS 版本，确认测试项目身份。检查冒烟输出目录，改为在 Phase 7 父目录用 `mkdtemp` 创建独立目录，打印位置。按 7.2 指定临时合成环境文件，数据库地址取自 `A/src/db/test-postgres.ts` 的 `databaseEnv`，两端指向空闲的回环端口，生成本轮独立密钥。使用临时 Chromium 配置和隔离的 Electron 用户目录（macOS 可用临时系统用户）。禁止复用日常登录态。
- [x] 2. 串行执行下列命令，逐条记录状态。双库测试会重建测试容器，等其健康且确认卷不变后再执行后续套件。任一失败停止，修复后重跑受影响项。构建所用公开服务地址只用于编译。

```bash
pnpm typecheck
pnpm test
VITE_BACKEND_BASE_URL=http://127.0.0.1:4111 pnpm build
pnpm db:test:up
pnpm test:db
pnpm --filter agent test:mastra-pg
pnpm --filter agent test:identity
pnpm --filter agent test:backend
pnpm --filter agent smoke:built
pnpm --filter agent smoke:identity
pnpm --filter agent smoke:client
```

- [x] 3. 复核 `test:backend` 包含原 20 项和新增对照，无失败或跳过。核实 `result.json` 中 `status === 'passed'`，实际复查 V1–V6 的游客请求、换户、换服务、非空会话、任务恢复、离线重试和 DMG 内容。未具备真实平台时标记未验，不能用模拟浏览器替代安装包。
- [x] 4. 依次在隔离环境启动 `pnpm dev` 后访问 Web 和会话接口，退出后释放端口。单独启动 `pnpm dev:agent` 复核兼容性再停止。最后两个终端分别启动 `pnpm dev:backend`、`pnpm dev:desktop`，只用合成账户，确认断开和恢复后可登录、重启后读取同一账户。验证后停止本轮进程并清理临时配置。另启 `pnpm --filter agent studio:pg`，用 `pnpm --filter agent smoke:studio:pg` 确认隔离验证仍可运行，然后关闭本次进程。
- [x] 5. 对照 7.1 演练和 7.4 依赖结果，分别登记 R04 的代码清理与实际备份状态。记录 R02 的合成脱敏结果、可访问观测正文的角色及未验证范围。核对 #7 M2 的本地端口负例，保留 Phase 8 反代复核。
- [x] 6. 为 R01 在恢复规程登记正式切换前独立验证方法。仅在容量充足、可隔离的测试环境，复用 `P/capacity.integration.ts` 的临时 schema 和历史分区，以合成三信号分批写至实际占用超过 10 GiB。按 `pg_total_relation_size` 用 bigint 计量，调用 `cleanCapacity`，比较清理前后字节数、活动关联完整性、2 秒超时、并行业务读写延迟与错误。证明安全清理至 80% 或无可清分区时告警，清理本轮临时 schema。未执行、超时或业务受损时保持 R01 开放并阻止正式切换。
- [x] 7. 在进度中分别记录代码回归、真实备份与正式放行状态、未验项及回退依据。按 `git diff 93e4725...HEAD` 和当项未提交差异做整分支审查，复核无真实密钥或数据入库。按项目约定保留独立审查环节。提交 `docs(architecture): 记录 PostgreSQL 切换回归与放行条件`。交付单个 PR，未经授权不推送、不合并或部署。

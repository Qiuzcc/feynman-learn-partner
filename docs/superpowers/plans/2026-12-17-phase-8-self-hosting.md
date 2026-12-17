# Phase 8 · 单机自托管实现计划

> **面向代理式工作者：** 必需子技能为 `superpowers:executing-plans`。按项目约定原地 Inline Execution，逐项用 `- [ ]` 跟踪，在任务提交时一并更新勾选。

**目标**　干净克隆配置后运行 `docker compose up -d --build`，完成双端访问、重建与新卷恢复验收。

**架构**　内置 Caddy 提供同源 Web、HTTPS 和流式代理。Agent 独立监听，业务迁移先于启动，PostgreSQL 17 单实例双库。开发、测试与自托管分别使用独立项目和卷。

**技术栈**　Docker Compose ≥ 2.24.4、Caddy 2、Node.js、pnpm 11.28.5、Hono、Better Auth、Drizzle、Mastra、Vite、Playwright、Electron。

**规格**　[Phase 8 设计](../specs/2026-12-17-phase-8-self-hosting-design.md) · [生效决策](../progress/feynman-learn-partner.md#生效决策)

**重构后复验**　下文文件路径和逐步验证命令对应 Phase 8 开发时的版本。当前目录和可重复运行的命令见[本地调试](../../operations/local-development.md#隔离验证)与[自托管手册](../../operations/self-hosting.md)。重构后的结果见[本地回归](../progress/feynman-learn-partner.md#本地回归)。

## 全局约束

- 基线 `b2eb199`，分支 `feat/phase-8-self-hosting`。先核对 `git status -sb`。每个 Task 一次提交，首项纳入本设计、计划与已有进度差异，后续只暂存当项文件和计划。整分支独立审查，单 PR，不自动推送、合并或部署。
- 单机、单 Agent 实例和 PostgreSQL 17。三者（开发、测试、自托管）不共享网络或卷。默认仅发布 `127.0.0.1:8080:8080`。域名模式仅发布 TCP 80/443。容器内 `0.0.0.0:4111`。
- 自托管默认关闭注册和观测。观测不可用不阻断业务。业务失败阻止就绪。仅合成验收或目标环境通过 R02 后显式开启观测。
- 不复制本机 .env、不访问旧版数据。禁止将凭据作为构建参数或打印解析后的 Compose 配置。测试只用合成账户、隔离浏览器目录、独立随机密钥和供应商替身。
- 命令在根目录执行。一次安装 `pnpm install --frozen-lockfile`，确认 `docker compose version`。数据库集成串行执行，先运行 `pnpm db:test:up` 并核对 5433 测试项目。每项红灯必须符合预期断言，环境错误单列。提交前核对 `git diff --cached --check` 和暂存清单。

## 审查重点

1. 用户已有开发卷或设置了 Compose 环境变量时，绝不误启、覆盖或删除其他项目（8.5、8.7）。
2. 刷新设置或聊天深链时应加载 SPA，同路径的接口请求仍返回 API 状态（8.4）。
3. 标准 HTTPS 隐去 443 时仍正确监听，未知 Host、来源或伪造转发头不能改变身份边界（8.1、8.4、8.6）。
4. 首次关闭注册或观测库失联时仍能初始化和登录，观测关闭后无旁路写入（8.2、8.5）。
5. 备份缺一库、目标已有数据或密钥错配时，拒绝发布，源项目可重启（8.7）。

## 文件与依赖

| Task | 负责文件及交付 | 依赖 |
| --- | --- | --- |
| 8.1 | Agent 配置、监听与就绪探针 | 现有 backend |
| 8.2 | 首账户 CLI 与观测开关 | 8.1 |
| 8.3 | Agent 运行及迁移镜像、构建上下文 | 8.2 |
| 8.4 | Web 镜像、Caddy 路由和流测试 | 独立代理替身 |
| 8.5 | 根 Compose、数据库开发入口、配置样例 | 8.3、8.4 |
| 8.6 | 反代双端端到端测试和 #7 M2 证据 | 8.5 |
| 8.7 | 备份、恢复及密钥验证 | 8.5、8.6 |
| 8.8 | 运行手册、全量回归、阶段记录 | 全部 |

下文路径前缀 `B=apps/agent/src/backend`、`I=apps/agent/src/identity-validation`、`P=apps/agent/src/pg-validation`、`D=docker/selfhost`、`T=docker/selfhost/tests`。命令使用展开路径。测试目录内的 Node 脚本用内置 test/assert，容器用例串行。每项末尾列出提交消息，按文件清单显式暂存并用所列消息提交。

---

### Task 8.1：分离公开地址和监听地址，提供业务就绪探针

**文件**　修改 `B/config.ts`、`B/server.ts`、`B/main.ts`、`B/config.test.ts`、`B/entry-probe.ts`。新增 `B/listen.integration.ts`。

**接口**　`readBackendConfig(env: NodeJS.ProcessEnv)` 新增 `listen: { host: '127.0.0.1' | '0.0.0.0'; port: number }`。在 `BackendOptions` 中令 listen 可选，直接启动的现有测试沿用回环端口。保留 `startBackend(options).then(server => server.url)` 返回公开 origin 的行为。

- [x] 1. 在 config 单测固定两种模式。断言 `expect(readBackendConfig(proxyEnv)).toMatchObject({baseURL:'https://learn.example',listen:{host:'0.0.0.0',port:4111}})`，覆盖显式 :443、缺一项、空值、0、65536、小数、含路径/凭据/查询/片段、非回环 HTTP。无监听变量时保留现有缺端口负例和 4141 默认回环正例。
- [x] 2. 在集成测试使用 `prepareBackendDatabase()` 和空闲回环端口，公开地址设为 HTTPS。断言实际监听端匿名会话 200、`GET /readyz` 为 200、业务代理断开为 503，错误正文无连接信息。复用 `B/fixture.ts` 的 `startDatabaseProxy`。在 entry-probe 增加非法监听启动失败和敏感标记不出 stderr 的断言。
- [x] 3. 运行 `pnpm --filter agent exec vitest run src/backend/config.test.ts` 与 `pnpm --filter agent exec node --import tsx --test src/backend/listen.integration.ts`，确认旧代码拒绝标准 HTTPS、没有就绪路由。
- [x] 4. 解析成对变量，保持本机旧规则，显式模式限制主机、十进制端口和公开 origin。向 serve 传入独立 host/port。探针在鉴权白名单之前注册，只执行至多 2 秒的业务库查询，连接等待也计时，结束释放连接。监听错误仅标字段。不得从转发头重构 baseURL。
- [x] 5. 重跑步骤 3 和 `pnpm --filter agent test:backend`，确认源码入口、既有监听调用、来源拒绝、断库与恢复均通过。
- [x] 6. 提交 `feat(agent): 分离公开服务地址与监听配置并检查业务就绪`。

### Task 8.2：关闭注册时初始化首账户，控制观测启用

**文件**　从 `I/bootstrap.ts` 提取 `I/first-user.ts`，修改 `I/bootstrap.integration.ts`。新增 `B/first-user.ts`、`B/first-user.integration.ts`、`B/observability.integration.ts`。修改 `B/config.ts`、`B/config.test.ts`、`B/server.ts`、`B/storage.ts`、`P/storage.ts`、`apps/agent/scripts/build-backend.mjs`。

**接口**　沿用 `bootstrapFirstUser(pool, options, input): Promise<void>` 的原类型和事务锁。新增 `observabilityEnabled?: boolean` 贯穿 BackendOptions 与 BackendStorageOptions。CLI 为 `node dist/first-user.mjs`，成功退出 0，拒绝退出非零。

- [x] 1. 覆盖 `BACKEND_OBSERVABILITY_ENABLED` 缺省为 true、显式 false 和非法值。测试关闭时完成业务写入，断言 `assert.equal(pools.observabilityPool.totalCount, 0)` 且业务库无观测表。启用时模拟观测连接中断，业务仍就绪，恢复后信号仅进入观测库。
- [x] 2. 首用户测试保留并发仅一人成功、已有账户拒绝的断言。新 CLI 用子进程验证非 TTY、额外参数、开放注册均拒绝且没有口令输出。成功交互在 8.5 用真实终端验证。
- [x] 3. 运行 `pnpm --filter agent test:backend` 和 `pnpm --filter agent exec vitest run src/backend/config.test.ts`，确认缺少入口、关闭开关无效。
- [x] 4. 将事务逻辑与测试库准备分离，原测试入口继续可用。生产 CLI 调用 readBackendConfig 和 createDatabasePools，校验真实注册开关，TTY 隐藏密码，失败关闭连接。构建两个独立入口，产物不得引用 test-postgres 或固定 5433。
- [x] 5. 关闭观测时仅初始化业务域，确保 Mastra 再次初始化也不触碰观测域或创建默认导出器，跳过清理和相应 shutdown。开启时复用 initStudioStorage、createBackendObservability 与原有退避。保留双库配置校验。
- [x] 6. 重跑步骤 3，串行运行 `pnpm --filter agent test:identity`、`pnpm --filter agent test:mastra-pg`、`pnpm --filter agent smoke:built`，检查两个 dist 产物和无挂起进程。
- [x] 7. 提交 `feat(agent): 支持自托管首账户初始化与观测开关`。

### Task 8.3：构建可独立运行的 Agent 和迁移镜像

**文件**　创建 `.dockerignore`、`D/agent.Dockerfile`、`T/fixture.mjs`、`T/images.test.mjs`。复用 `apps/agent/drizzle.migrate.config.ts`、`apps/agent/drizzle/` 和 `packages/contracts/`。

**接口**　构建目标 `migrate` 与 `runtime`。运行层工作目录 `/app`，入口 `node dist/backend.mjs`。测试公共函数 `withProject(t, callback)` 提供随机 `phase8-<hex>` 项目名、临时目录、仅合成环境及 `compose(...args)`，由 t.after 在失败时也清理。

- [x] 1. 编写镜像测试，断言运行层可直接加载生产外部包、两个入口都存在、默认非 root，缺配置时只报字段名。迁移镜像缺 DATABASE_URL 或指向观测库均非零退出。测试副本写入随机 .env 标记，检查构建上下文、最终镜像各层和 history 中均无标记、宿主依赖或 Electron。
- [x] 2. 执行 `node --test docker/selfhost/tests/images.test.mjs`，确认缺少构建目标。夹具不得复用用户的 COMPOSE_FILE、COMPOSE_PROJECT_NAME 或 .env，操作前验证随机名称与资源标签。只清理本轮创建的资源，不做全局 prune。
- [x] 3. 根上下文按需复制 workspace 清单、锁文件、tsconfig、contracts 和 Agent 源码。固定兼容 Node 版本，用 pnpm 11.28.5 过滤工作区并冻结安装，单独准备可搬运的生产依赖树，验证 pnpm 符号链接完整。迁移层保留工具链、配置、schema 和 SQL，执行 `pnpm --filter agent db:migrate`，不在启动时生成迁移。运行层以 exec 形式启动 Node。
- [x] 4. 重跑步骤 2。另用 `docker build -f docker/selfhost/agent.Dockerfile --target runtime .` 验证根上下文，检查镜像中无开发脚本及真实凭据，登记并清理本次新增镜像。双库迁移正例由 8.5 覆盖。
- [x] 5. 提交 `build(agent): 增加独立运行和迁移镜像`。

### Task 8.4：用 Caddy 分发 Web 并转发同源请求

**文件**　创建 `D/web.Dockerfile`、`D/Caddyfile`、`T/proxy.test.mjs`、`T/upstream.mjs`，按需补充 `.dockerignore`。读取 `apps/web/vite.config.ts`、`apps/web/src/routes/` 与 `B/server.ts` 对照路由。

**接口**　Caddy 运行时变量 `SITE_ADDRESS` 为本机公开 URL 或 `https://域名`。固定上游 `agent:4111`。测试替身运行在独立网络，响应状态、分块放行和上游关闭事件由测试控制。

- [x] 1. 在代理测试覆盖 `GET /settings` 同路径两种 Accept，text/html 返回入口，application/json 转发并保留 401。检查 `GET /chat/t1`、`GET /settings/models` 导航和 `POST /chat/personalAssistant`、`POST /settings/models` 请求体，含 OPTIONS、查询、Cookie、Set-Cookie、X-Expected-User-Id。列举设计中的全部 API 路径段，并断言 /readyz、/api、/studio、/admin、/settingsX、缺失资源、陌生 Host 均不能访问上游。
- [x] 2. 上游先发一块再等待测试信号，断言 `assert.equal(firstChunkSeenBeforeRelease, true)`，另一次取消读取后上游收到 close。运行 `node --test docker/selfhost/tests/proxy.test.mjs`，预期缺少 web 构建目标。
- [x] 3. 过滤构建 web，复制 out 到 Caddy 镜像。显式按设计顺序分流，避免指令重排，精确匹配路径段。静态资源只读，代理不改写路径，覆盖不可信转发头，SSE 保持逐块和断开传播。不得启用会吞掉取消的代理设置。
- [x] 4. 重跑步骤 2，容器内分别对两种站点执行 `caddy validate --config /etc/caddy/Caddyfile`。确认真实前端资源加载，停止替身后 API 为 5xx 且首页可用。
- [x] 5. 提交 `feat(web): 用 Caddy 提供同源页面与流式代理`。

### Task 8.5：隔离三套 Compose 并验证冷启动

**文件**　将原 `compose.yaml` 中本地数据库编排移到 `compose.db.yaml`，重写根 `compose.yaml`，新增 `compose.https.yaml`、`D/.env.example`、`T/compose.test.mjs`、`T/boot.test.mjs`。修改根 `package.json`、`apps/agent/src/db/postgres.integration.ts` 和 `docs/operations/local-development.md`。共用 `docker/postgres/init.sql`。

**接口**　服务 `postgres`、`migrate`、`agent`、`web`，项目 `feynman-learn-partner-selfhost`。从模板生成独立根 .env。基础文件固定回环 URL，HTTPS 文件由同一 SELFHOST_DOMAIN 生成 SITE_ADDRESS、BACKEND_BASE_URL 及公开 origin，附加 Desktop 来源。禁止用开发 VITE 变量决定服务地址。

- [x] 1. 表驱动解析 `docker compose config --format json`，只在内存断言名称、实际卷名、网络、发布端口、构建目标、依赖条件和环境键集合。覆盖未设密钥报错、缺域名、残留开发变量、两个模式、`pnpm db:compose` 和 `pnpm db:test:compose`。断言 `assert.deepEqual(publishedServices, ['web'])`，域名模式无 8080。
- [x] 2. 用隔离副本写入合成 .env，为 boot 测试加入正常启动、强制迁移失败、重复启动、关注册、观测不可用与恢复。运行 `node --test --test-concurrency=1 docker/selfhost/tests/{compose,boot}.test.mjs`，确认现状只有数据库且项目名冲突。
- [x] 3. 开发、测试命令显式加 `-f compose.db.yaml`，保留原项目名、5432/5433、测试 --env-file 和双库健康检查。验证旧卷名不变。手册明确部署应使用独立克隆，旧根目录不要直接执行自托管命令。
- [x] 4. 按设计配置三组独立密码、两条容器内连接串、密钥、注册及观测开关。使用必填插值，模板无可用默认密码。区分 postgres、业务迁移、Agent、Web 可见变量。增加 pgdata 与 Caddy data/config 命名卷。web 与 agent 共用前端网络，agent、migrate 和 postgres 共用内部数据网络。域名覆盖用 !override 替换端口并切换站点。只允许合法 DNS 主机名进入 Caddy 配置，测试带路径、空格和换行的非法输入。模板记录 Compose 文件分隔符和证书先决条件。
- [x] 5. 用业务角色 TCP 查询作数据库健康条件；迁移服务单次运行，Agent 依赖 service_completed_successfully，内部 Node 探测 /readyz，web 等待 service_healthy。配置合理的启动宽限、重试和关停时间。迁移失败时断言未启动 web 和 agent，修正后原卷可启动。模拟只有观测域不可用，业务能完成就绪。
- [x] 6. 重跑步骤 2、`pnpm db:test:up`、`pnpm test:db`。在隔离项目执行 `docker compose up -d --build` 和 `docker compose ps -a`。确认迁移退出 0，匿名会话 200/null。关闭注册时通过 `docker compose exec agent node dist/first-user.mjs` 交互建号，密码不回显，复跑拒绝，登录通过。另用合成项目验证临时开放注册与重新关闭。
- [x] 7. 提交 `feat(deploy): 编排自托管服务并隔离开发测试数据库`。

### Task 8.6：验证真实反代、Web 与打包 Desktop

**文件**　新增 `apps/agent/scripts/selfhost.smoke.mjs`、`T/provider.mjs`、`T/compose.smoke.yaml`，修改 `apps/agent/package.json`。参考 `B/client.smoke.mjs` 与 `B/providers.ts`。保持旧 smoke:client 独立。

**接口**　`pnpm --filter agent smoke:selfhost` 启动临时项目，`SELFHOST_SMOKE_MODE=http|https` 选择入口。HTTPS 模式另读 `SELFHOST_SMOKE_DOMAIN` 与指向测试证书、私钥的 `SELFHOST_SMOKE_CERT`、`SELFHOST_SMOKE_KEY` 路径。输出到 `.superpowers/phase8/<run>/result.json`，字段为 mode、origin、版本、检查结果、未验原因和清理状态，省略密钥、原始请求体和 Cookie。

- [x] 1. 先写断言，验证浏览器与 Desktop 的实际请求 origin，`assert.equal(new URL(origin).port, '')` 仅用于 HTTPS。断言登录后读取本人身份、刷新和重启保持会话、撤销或退出后不可再读、跨用户读取失败。停 Agent 时显示离线提示，重启后重试恢复。
- [x] 2. 通过仅限测试的 Compose 覆盖将合成供应商放进容器网络，另设测试用 BACKEND_DEEPSEEK_BASE_URL。供应商可延迟末块、检测断连并记录不含密钥的计数。不能把宿主 127.0.0.1 当作容器内供应商。先禁用上游或使用错误服务地址运行，确认测试能定位不可达并以非零退出。
- [x] 3. 使用临时 Chromium 配置与真实 Electron 包。分别在隔离副本用 `VITE_BACKEND_BASE_URL="$origin" pnpm package:desktop` 构建，核对 app://mastra-shell，加载真实静态 Web。测试账户添加模型与搜索配置，写入非空会话和知识文档。验证 SSE 首块早于末块、取消后上游关闭且同线程可再次执行。检查 API 的非法 Origin 被拒绝、Host 不匹配不可访问、Cookie 属性符合设计、Studio 和探针不可达。
- [x] 4. 执行 `SELFHOST_SMOKE_MODE=http pnpm --filter agent smoke:selfhost`，验证两端实际登录与 SSE 行为一致。
- [ ] 4a. 用户确认保留 HTTPS 双端待验（#7 M2）。在具备受信证书的隔离环境中运行 `SELFHOST_SMOKE_MODE=https pnpm --filter agent smoke:selfhost`，保留正式域名覆盖的 443 与内部 4111，测试覆盖只换用受信证书和合成供应商。检查 HTTP 跳转、HTTPS 不带显式端口、Caddy 卷重建后仍在、两端实际登录与 SSE 行为一致。
- [x] 5. 信任链或打包环境缺失时将 S3 标为未验并保留 #7 M2。禁止忽略证书错误、修改日常系统信任或以开发 Electron 替代安装包。将测试证书结果与真实 ACME 签发和续期记录分开。
- [x] 6. 提交 `test(deploy): 验证反代下双端登录与流式会话`。

### Task 8.7：同卷重建和新卷恢复演练

**文件**　新增 `D/backup.sh`、`D/restore.sh`、`B/verify-restore.ts`、`T/recovery.test.mjs`。修改 `apps/agent/scripts/build-backend.mjs`、`T/fixture.mjs`、`apps/agent/scripts/selfhost.smoke.mjs`。复用 `B/credentials.ts`、`apps/agent/src/db/schema.ts`。

**接口**　从部署根目录执行 `sh docker/selfhost/backup.sh SOURCE_PROJECT NEW_DIR` 和 `sh docker/selfhost/restore.sh NEW_PROJECT BACKUP_DIR`。目录为仓库外绝对路径。前者要求已停写的源，后者只接受全新项目，成功后仅 postgres 运行。两者失败非零。运行层新增 `node dist/verify-restore.mjs`，提供 `fingerprint` 与 `check` 两种只读模式，前者输出构建标识与密钥指纹，后者通过标准输入接收清单，仅报告校验状态与计数。

- [x] 1. 夹具先写两账户、消息、知识文档、两个用途的加密凭据及合成观测标记。记录容器 ID、卷名和有效会话。执行 `docker compose up -d --force-recreate`，检查 ID 变化、卷名不变、迁移成功、会话有效、能读取并新增数据。再备份，备份后撤销该会话。
- [x] 2. 增加独立目标测试和负例。断言 `assert.notEqual(sourceVolume, restoredVolume)`，目标旧 Cookie 无效，重新登录后业务数据一致。对缺文件、校验和错误、对调两库、错误密钥、活跃写入者、同名项目及已有卷断言拒绝，失败后源数据与服务可用。运行 `node --test docker/selfhost/tests/recovery.test.mjs`，确认缺失备份命令。
- [x] 3. 备份脚本校验目标目录不存在、项目标签与服务状态，拒绝残留项目覆盖变量造成的目标偏移。停写操作由操作者先执行 `docker compose stop web agent`，核实迁移已退出且双库无其他写入连接。设置 umask 077，使用 `docker compose -p "$source" exec -T postgres pg_dump -Fc -U "$role" -d "$db"` 分别写临时文件。两份成功并校验归档目录后才原子发布清单与文件。清单含源项目、PG 主版本、固定库名、UTC 时间、两份文件 SHA-256 和 fingerprint 输出。构建时将 backend.mjs、锁文件与按路径排序的迁移文件摘要合成为构建标识。用源端停机前相同镜像和配置分别计算两把高熵密钥的 SHA-256，禁止输出密钥。交付物存于受限加密介质，密钥另存。
- [x] 4. 恢复脚本拒绝非 17 或应用版本不匹配、非预定文件、错误摘要、已有项目或同名卷。只启动新项目 postgres，核对卷标签与两库均空。分别执行 `pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$role" -d "$db"`，验证角色、跨库拒绝及清单。部分成功仍阻止发布，保留目标供诊断，禁止在原卷上清库。
- [x] 5. 在目标用相同源码构建或载入同版本镜像。先用 fingerprint 比对构建标识和密钥，再允许导入。导入后执行 `docker compose -p "$target" run --rm -T --no-deps agent node dist/verify-restore.mjs check < "$backup/manifest.json"` 核验清单和全部密文。模型用 userId、model、connectionId，搜索用 userId、search、userId 调用 createCredentials().open。无凭据也要校验密钥指纹。核验后由恢复脚本仅在新目标事务内清空 auth.session 和 auth.verification。入口须等核验成功后由操作员按原版本显式指定 `-p "$target"` 启动。
- [x] 6. 重跑步骤 2，启动隔离目标并重新登录，验证两库标记、原凭据可调用替身、新写入及权限隔离。关闭目标再启动源，检查原卷及数据。核对本轮资源清单并清理，禁止全局清理或删除已有卷。
- [x] 7. 提交 `feat(deploy): 支持双库离线备份与隔离恢复验证`。

### Task 8.8：运行手册、全量验收和分支审查

**文件**　新增 `docs/operations/self-hosting.md`，更新 `docs/operations/local-development.md`、`docs/operations/observability.md`、`docs/superpowers/specs/2026-12-16-feynman-learn-partner-architecture-design.md`、`docs/superpowers/progress/feynman-learn-partner.md` 及本计划。

**本地验收**　2026-12-17，macOS ARM64，Docker Compose 5.4.0，PostgreSQL 17。按原命令启动干净副本并通过交互首账户验证。开发环境与回环 HTTP 双端已验，HTTPS 双端按用户决定保留待验。见[回归结果](../progress/feynman-learn-partner.md#本地回归)。

**审查补充**　同一任务修复整分支审查发现。增加停机源密钥变更、连接池耗尽、短认证密钥、观测关闭后的实际记忆写入、宿主环境变量隔离和恢复后搜索调用测试。回归中遇到同一 span 多条记录被统一赋时造成的主键冲突，调整测试夹具，仅平移时间。

**接口**　手册给部署者提供从配置到恢复的可复制命令。进度只保留版本、S1–S5 结论、证据位置和未验项。

- [x] 1. 在隔离临时目录用 `git archive HEAD` 导出已提交源码。以首次部署者身份从现有文档查找启动步骤，记录缺少的配置、命令、预期结果与失败恢复步骤。手册必须能在没有宿主 Node、pnpm、node_modules、.env 和旧卷时完成部署。
- [x] 2. 写明 Compose 版本、独立目录与项目名、配置生成、密钥分存、可信成员范围、关闭注册建号、双模式切换、Desktop 重新构建、探活与错误定位。补充停写备份、恢复前校验、错密钥与版本回退、丢失卷后全端重登、证书和空间管理。标注不可公开 Studio、数据库、管理路由，生产观测仍需 R02。
- [x] 3. 从空环境逐条照手册执行 S1、S2、S4，核对 8.6 的 S3。使用原命令 `docker compose up -d --build`，不能依靠隐藏脚本补配置。仅在隔离主机空闲且项目名未占用时验证默认名称。检查模板与构建上下文、镜像历史、日志和清单无合成敏感标记。
- [x] 4. 串行运行以下回归。8.6 的两种 smoke 结果必须对应本次候选版本，若相关代码有调整需重跑。确认测试没有误动开发卷，隔离环境中复查 `pnpm dev` 以及分终端 `pnpm dev:backend`、`pnpm dev:desktop` 热更新和登录。

```sh
pnpm typecheck
pnpm test
VITE_BACKEND_BASE_URL=http://127.0.0.1:4111 pnpm build
pnpm db:test:up
pnpm test:db
pnpm --filter agent test:mastra-pg
pnpm --filter agent test:identity
pnpm --filter agent test:backend
pnpm --filter agent smoke:built
# Agent 重构后，原独立身份冒烟由 test:identity 和 smoke:client 覆盖。
pnpm --filter agent smoke:client
node --test --test-concurrency=1 docker/selfhost/tests/*.test.mjs
```

- [x] 5. 按本轮清单核对临时项目、容器、网络、卷、镜像、临时安装包、合成备份、证书和浏览器目录已清理，保留脱敏报告。原测试项目若已存在则恢复原运行状态。以实际计数记录 S1–S5，单列未执行项，HTTPS 双端未通过时保持 #7 M2 开放。
- [x] 6. 核对 `git diff b2eb199...HEAD` 及末项工作区和暂存区，独立审查配置隔离、凭据、迁移、断流、恢复与测试清理。修复后重跑受影响用例，检查文档链接和 `git diff --check`。进度不提前标为合入或部署。
- [x] 7. 提交 `fix(deploy): 加固自托管备份与就绪检查并补齐验收手册`，核对 `git status -sb` 及 `git log --oneline b2eb199..HEAD`。

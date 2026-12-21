# 同一目录运行本地开发与 Docker 自托管实现计划

> **面向代理式工作者** 使用 superpowers:executing-plans 在当前分支内联执行，按复选框推进。每个 Task 完成后独立提交。

**目标** 开发者在同一个项目目录中独立初始化、启停、登录和维护开发与自托管环境。

**架构** 初始化脚本按模式选择唯一目标。Shell 入口负责隔离宿主进程变量，Compose 负责解析文件和编排资源，维护脚本显式指定项目和编排文件。开发入口向 Better Auth 传入独立的 Cookie 前缀。

**技术栈** Node.js 24、pnpm 11.28.5、POSIX sh、Docker Compose v2（需支持现有 `!override`）、PostgreSQL 17、TypeScript、Better Auth 1.7.30、node:test、Playwright。

**规格** [同目录环境隔离设计](../specs/2026-12-21-selfhost-env-isolation-design.md)

## 执行说明

- 命令测试在临时目录只复制真实的包管理器版本和命令，避免 pnpm 在无依赖的测试目录自动安装开发工具。
- 恢复测试用当前契约支持的 `high` 代替已移除的 `standard`，保留原有数据、指纹和会话断言。
- 浏览器验收使用两个随机命名的 Compose 项目、临时凭据和动态回环端口，避免占用已有环境。Chromium 的同一上下文打开两个标签页，分别注册、生成聊天和文档，验证跨环境访问被拒绝、刷新和退出互不影响、自托管重建后会话和文档仍可用。默认项目名、端口和 HTTPS 组合另由 Compose 配置测试验证。

## 全局约束

- 在 `feat/selfhost-env-isolation` 执行。只做首次部署路径，删除旧自托管密码别名和迁移逻辑。保留同一环境的幂等补齐、显式关闭注册、初始密钥保护及恢复校验。
- 开发只初始化 `.env`，自托管只初始化 `.env.selfhost`。不读真实配置做测试，不把完整 Compose 渲染结果、Cookie、密码或密钥写进日志。测试使用临时目录和生成值。
- 保留 `feynman-learn-partner`、`feynman-learn-partner-test`、`feynman-learn-partner-selfhost` 及对应卷。开发 Web、Agent、数据库默认端口分别为 3000、4111、5432，测试库 5433。自托管仅 Web 默认发布 `127.0.0.1:8080`。
- Docker 集成用例复用 `docker/selfhost/tests/fixture.mjs` 的 `withProject`，仅清理其随机项目。认证集成只用现有受校验的测试库。禁止对真实项目执行清卷、恢复或测试写入。
- L2 调整，不新增包、业务模块、数据库变更或架构例外。开发代码可依赖生产入口，生产代码不得导入 dev。保持前端、Dockerfile、开发 Compose、HTTPS 覆盖文件和现有忽略规则不变。

## 审查重点

1. 两种初始化顺序及重复调用都应保留另一文件的字节和时间戳，目标为符号链接时停止（Task 1）。
2. 开发终端导出密码、项目名或覆盖文件后启动，自托管仍使用自己的项目和配置，文件内 HTTPS 仍生效（Task 2）。
3. 只有开发文件，或模式值为 0、重复、缺失时，快捷命令应在调用 Docker 前失败（Task 2）。
4. 同一主机两个端口共用 Cookie 存储时，退出或刷新任一端不得破坏另一端的会话（Task 4）。
5. 维护文件路径含空格或密钥不匹配时，预检须使用与实际恢复相同的文件，错误密钥不得创建业务卷（Task 3）。

---

## 文件与依赖

| 任务 | 文件 | 职责 |
| --- | --- | --- |
| 1 | `scripts/env-init.mjs`、`scripts/env-init.test.mjs`、`.env.example`、`docker/selfhost/.env.example` | 按模式初始化，统一模板说明 |
| 2 | `package.json`、`compose.yaml`、新增 `docker/selfhost/environment.sh`、`docker/selfhost/compose.sh` | 公开命令、共用配置检查和环境清理、必填插值 |
| 2 | `docker/selfhost/tests/compose.test.mjs`、`docker/selfhost/tests/images.test.mjs`、新增 `docker/selfhost/tests/entrypoint.test.mjs` | 编排、构建上下文与命令参数验证 |
| 3 | `docker/selfhost/database.sh`、`docker/selfhost/restore.sh`、`docker/selfhost/tests/entrypoint.test.mjs`、`docker/selfhost/tests/recovery.test.mjs` | 维护命令与预检复用同一环境，`backup.sh` 继续调用共享函数 |
| 4 | `apps/agent/dev/backend.ts`、`apps/agent/src/main.ts`、`apps/agent/src/auth/auth.ts`、`apps/agent/src/api/server.ts` | 开发启动参数、Cookie 策略和 OpenAPI |
| 4 | `apps/agent/tests/integration/auth/session.integration.ts`、`apps/agent/tests/integration/api/openapi.integration.ts` | 会话与文档一致性测试 |
| 5 | `README.md`、新增 `docker/selfhost/tests/coexistence.test.mjs` | 操作指南和两项目并行验收 |

### Task 1：分离配置文件与初始化流程

**文件** `scripts/env-init.mjs`、`scripts/env-init.test.mjs`、`.env.example`、`docker/selfhost/.env.example`。**接口** `node scripts/env-init.mjs [--selfhost]`，成功时输出目标文件名和补齐项数或无需更新，失败退出非零。

- [x] **1. 写失败测试。** fixture 暴露 `path` 和 `selfhostPath`，允许分别预置两份内容。替换“拒绝并存”和旧密码迁移测试，保留拼错参数、注释、连接串、重复键和符号链接测试。

  ```js
  test('两种顺序分别生成独立配置且重复运行不写盘', t => {
    // 每种顺序使用新的临时目录，读取两份文件并用 parseEnv 解析
    assert.equal(host.SELFHOST_MODE, '1')
    assert.equal(host.DATABASE_URL, undefined)
    assert.equal(dev.SELFHOST_MODE, undefined)
    for (const key of keys) assert.notEqual(dev[key], host[key])
    assert.deepEqual(snapshotAfter, snapshotBefore)
  })
  ```

  `keys` 覆盖三个数据库密码和两个后端密钥。快照含原文、mtime 和权限，POSIX 新文件权限为 0600。另测 `BACKEND_REGISTRATION_OPEN=false`、已有密钥、CRLF、错误标记、非空但缺标记、重复标记和两个目标分别为链接时的原文保护。
- [x] **2. 确认红灯。** `node --test scripts/env-init.test.mjs` 应暴露缺失 `.env.selfhost` 或拒绝同目录初始化。
- [x] **3. 实现单一目标。** 参数通过后计算 `const target = selfhost ? '.env.selfhost' : '.env'`。模板、lstat、读入、校验、临时文件、rename 和消息统一使用选定路径。删除 `legacy`、`migrate` 和旧变量重命名。新建或空白使用模板，其余按模式检查。自托管要求唯一的 `SELFHOST_MODE=1`，忽略空行、注释和行尾 CR，拒绝其他活动标记赋值。开发拒绝含标记的文件。保留开发密码占位符替换、随机值生成和原子写入。同步两个模板的路径、权限及无 Node.js 操作。
- [x] **4. 验证。** 重跑步骤 2，全部通过。`git check-ignore -v .env .env.selfhost` 应分别匹配现有规则。
- [x] **5. 提交。** `git add scripts/env-init.mjs scripts/env-init.test.mjs .env.example docker/selfhost/.env.example && git commit -m "feat(env): 分离开发与自托管初始化文件"`

### Task 2：统一自托管命令并隔离宿主变量

**文件** `package.json`、`compose.yaml`、`docker/selfhost/{environment,compose}.sh` 和 `docker/selfhost/tests/{entrypoint,compose,images}.test.mjs`。**接口** `sh docker/selfhost/compose.sh <子命令> [参数...]` 与 `pnpm selfhost:compose <子命令> [参数...]` 等价。共享函数 `prepare_selfhost_env FILE` 修改当前脚本环境，失败返回非零，不输出配置内容。

- [x] **1. 写失败测试。** 在临时根复制所需脚本、package.json、两个 Compose 文件和模板，保留相对路径，创建空的构建目录占位。用 PATH 前置的假 docker 记录 argv 与冲突变量是否存在，逐条执行规格中的七个 Compose 命令，检查参数边界、退出码和 `logs -f agent`。另测 `selfhost:init` 只创建自托管文件。移除 compose 测试中旧变量可替代正式密码的断言，改测三项正式密码各自缺失时即使存在旧别名也失败。

  ```js
  assert.deepEqual(argv, ['compose', '--env-file', '.env.selfhost', 'up', '-d', '--build', '--wait'])
  assert.equal(calledWithInvalidMode, false)
  assert.equal(cfg.name, 'feynman-learn-partner-selfhost')
  assert.equal(cfg.services.agent.environment.BACKEND_BASE_URL, 'https://learn.example')
  ```

  另用真实 `config --format json` 在临时目录解析两套 HTTP/HTTPS 样例。注入不同的开发密码、密钥、注册开关、`COMPOSE_PROJECT_NAME`、`COMPOSE_FILE` 和 `SELFHOST_ENV_FILE`，仅在内存比对。覆盖缺文件、仅有开发文件、缺少/重复标记、值为 0、含命令替换文本不会执行。将 `.env.selfhost` 加入 images 测试的敏感文件样例。
- [x] **2. 确认红灯。** `node --test docker/selfhost/tests/{entrypoint,compose}.test.mjs` 应报告命令入口缺失或旧密码仍被采用。
- [x] **3. 实现共用检查。** 新增 POSIX `environment.sh`，函数接受一个已选文件，检查可读普通文件及与 Task 1 一致的唯一模式行，拒绝文件内设置 `COMPOSE_PROJECT_NAME`。只扫描标记和项目名，不用 source 或 eval 执行配置。清除进程中的 `POSTGRES_PASSWORD`、`APP_DB_PASSWORD`、`OBSERVABILITY_DB_PASSWORD`、`BACKEND_SECRET`、`BACKEND_ENCRYPTION_KEY`、`BACKEND_REGISTRATION_OPEN`、`BACKEND_OBSERVABILITY_ENABLED`、`SELFHOST_MODE`、`SELFHOST_DOMAIN`、`COMPOSE_FILE`、`COMPOSE_PROJECT_NAME`、`COMPOSE_PROFILES`、`COMPOSE_ENV_FILES`、`COMPOSE_DISABLE_ENV_FILE` 和 `COMPOSE_PATH_SEPARATOR`。保留 Docker 上下文。
- [x] **4. 接入命令。** 新增 `compose.sh`，使用 `set -eu`，加载共享函数并传固定文件 `.env.selfhost`，只接受以子命令开头的参数，最后 `exec docker compose --env-file .env.selfhost "$@"`。不固定 `-f`，保留文件内 HTTPS 组合。package.json 的 `selfhost:init` 调用 `pnpm env:init --selfhost`，其余完全按规格命令表复用 `selfhost:compose`。移除 compose.yaml 的三种旧密码回退，使用正式变量的必填插值，`x-selfhost` 缺标记时提示 `pnpm selfhost:init` 和 `--env-file .env.selfhost`。
- [x] **5. 验证。** `node --test --test-concurrency=1 docker/selfhost/tests/{entrypoint,compose,images,boot,proxy}.test.mjs` 全部通过，确认运行中仅 Web 发布端口且迁移失败会阻止应用启动。
- [x] **6. 提交。** `git add package.json compose.yaml docker/selfhost/{environment,compose}.sh docker/selfhost/tests/{entrypoint,compose,images}.test.mjs && git commit -m "feat(selfhost): 统一 Compose 入口并隔离开发变量"`

### Task 3：让备份、预检与恢复使用同一文件

**文件** `docker/selfhost/{database,restore}.sh`、`docker/selfhost/tests/{entrypoint,recovery}.test.mjs`。**接口** 保持 `sh docker/selfhost/{backup,restore}.sh PROJECT ABSOLUTE_DIR` 两个位置参数。共享 `dc_file FILE [ARGS...]` 显式指定 Compose 文件，`dc [ARGS...]` 固定转给 `dc_file compose.yaml`。

- [x] **1. 写失败测试。** 在入口测试中用假 docker 分别记录默认路径、含空格的 `SELFHOST_ENV_FILE` 和终端冲突值下的调用。恢复用临时清单和两个样例 dump，在假预检处返回失败，确认未执行 postgres up。复用现有 recovery 集成用例，在错误密钥预检后补充卷不存在断言。

  ```js
  assert.deepEqual(preflightArgs.slice(0, 7), ['compose', '-p', project, '--env-file', expectedFile, '-f', 'docker/selfhost/preflight.yaml'])
  assert.equal(calls.some(args => args.includes('up')), false)
  assert.throws(() => docker('volume', 'inspect', target.name + '_pgdata'))
  ```

- [x] **2. 确认红灯。** `node --test docker/selfhost/tests/entrypoint.test.mjs` 显示维护路径仍指向 `.env`。
- [x] **3. 实现。** 在 database.sh 检查根目录、项目名和备份目录后，解析一次 `env_file=${SELFHOST_ENV_FILE:-.env.selfhost}`，调用 `prepare_selfhost_env "$env_file"`。由 `dc_file` 引用 `"$project"`、`"$env_file"`、指定文件及其余参数。restore.sh 的独立 Compose 调用改用 `dc_file docker/selfhost/preflight.yaml`，保留 stdin 清单管道和网络限制。核对 backup.sh 已走 `dc`，保留停止容器的指纹来源、空项目保护和恢复后会话清理。
- [x] **4. 验证。** `node --test --test-concurrency=1 docker/selfhost/tests/{entrypoint,recovery}.test.mjs` 全部通过。确认损坏备份、错误密钥及已占用目标分别失败，正确备份恢复后旧会话失效。
- [x] **5. 提交。** `git add docker/selfhost/{database,restore}.sh docker/selfhost/tests/{entrypoint,recovery}.test.mjs && git commit -m "fix(selfhost): 统一备份恢复与预检的配置来源"`

### Task 4：隔离开发登录状态并同步 OpenAPI

**文件** `apps/agent/dev/backend.ts`、`apps/agent/src/{main,auth/auth,api/server}.ts`、`apps/agent/tests/integration/{auth/session,api/openapi}.integration.ts`。**接口** `AuthOptions.cookiePrefix?: 'feynman-dev'`，由 `BackendOptions` 继承。`type StartupOptions = Pick<BackendOptions, 'mountApiDocs' | 'cookiePrefix'>`。`main(env: NodeJS.ProcessEnv, options: StartupOptions = {}): Promise<void>` 和 `runBackendCli(options: StartupOptions = {}): void`。无参调用保留默认认证行为。

- [x] **1. 写失败测试。** 在 session.integration.ts 中用 `startFixture(true)` 取得默认服务器、测试池和清理能力，另起不同回环端口的开发服务器，使用独立 secret 与前缀。两端共用一个 Playwright `request.newContext()`，每次使用绝对 URL 和对应 Origin，分别注册随机账号并将邮箱加入 fixture 的清理集合。用 `/identity` 验证，退出带上对应 `X-Expected-User-Id`。先退出开发端，再登录并退出默认端，分别验证另一端仍在线。保留原有 Cookie 属性断言，关闭额外服务和上下文后再释放池。

  ```ts
  assert.equal(devName, 'feynman-dev.session_token')
  assert.equal(hostName, 'better-auth.session_token')
  assert.equal((await client.get(devUrl + '/identity')).status(), 401)
  assert.equal((await (await client.get(hostUrl + '/identity')).json()).userId, hostId)
  ```

  在 openapi.integration.ts 的开发选项中显式传前缀，用 `assert.equal(spec.components.securitySchemes.session.name, 'feynman-dev.session_token')` 验证。另保留未传前缀的默认 HTTP 名称验证和非回环文档禁用测试。
- [x] **2. 确认红灯。** 先查 `pnpm db:test:compose ps`，若未启动，用 `pnpm db:test:up` 准备受保护的测试库。运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/auth/session.integration.ts tests/integration/api/openapi.integration.ts`，预期同名 Cookie 或固定文档名称导致失败。
- [x] **3. 实现参数传递。** dev/backend.ts 调用 `runBackendCli({ mountApiDocs, cookiePrefix: 'feynman-dev' })`。在 main.ts 将第二参数改为上述对象，传给 startBackend，保持 `main(process.env)` 和 `runBackendCli()` 可用。仅在传入前缀时设置 Better Auth 的 `advanced.cookiePrefix`，保留其余安全属性和注册策略。不要依据文档是否挂载判断环境。
- [x] **4. 对齐文档名称。** 在 auth.ts 导出 `sessionCookieName(auth: ReturnType<typeof createAuth>): string`，使用 `better-auth/cookies` 的 `getCookies(auth.options).sessionToken.name`。server.ts 在注册 session 安全方案前创建一次 auth，替换固定字符串。保持相同认证实例供中间件与路由使用。
- [x] **5. 验证。** 重跑步骤 2 的测试并执行 `pnpm typecheck:agent`、`pnpm --filter agent test:identity` 和 `pnpm --filter agent test:backend`。预期全部通过，两端刷新、退出互不影响。仅在本次自行启动测试库时用 `pnpm db:test:down` 收尾。
- [x] **6. 提交。** `git add apps/agent/dev/backend.ts apps/agent/src/{main,auth/auth,api/server}.ts apps/agent/tests/integration/{auth/session,api/openapi}.integration.ts && git commit -m "fix(auth): 隔离开发会话并同步接口文档中的 Cookie 名称"`

### Task 5：双环境并行验收与操作指南

**文件** 新增 `docker/selfhost/tests/coexistence.test.mjs`，修改 `README.md`。**接口** 复用 `withProject(t, callback)`、`settings(extra)`、`setup(project, values)`、`project.compose(...args)`。本任务是跨环境回归验证，复用前四项交付物，不增加运行时入口。

- [x] **1. 编写并行测试。** 使用嵌套的 `withProject` 分配两个随机项目。开发侧写临时凭据，指定根 `compose.db.yaml` 和临时覆盖 `ports: !override ["127.0.0.1::5432"]`。自托管侧用 `setup(host, settings())` 获取动态 Web 端口。通过各自 `compose('exec','-T','postgres',...)` 在业务库的独立测试表写入不同标记，用 `psql -v ON_ERROR_STOP=1 -At` 查询。按 boot 测试从 `host.compose('port', 'web', '8080')` 取得地址，访问 Web 代理的 `/auth/get-session`，未登录应返回 200 和 JSON null。

  ```js
  assert.notEqual(devVolume, hostVolume)
  assert.equal(readMarker(dev), 'dev')
  assert.equal(readMarker(host), 'selfhost')
  dev.compose('down')
  const response = await fetch(hostSessionUrl)
  assert.equal(response.status, 200)
  assert.equal(await response.json(), null)
  assert.equal(readMarker(host), 'selfhost')
  ```

- [x] **2. 验证反向停机和重建。** 重新启动开发库，停止自托管项目，确认开发查询仍成功。自托管执行 `up -d --build --wait` 后重新解析动态端口，确认健康、卷名和标记均保留。仅允许 fixture 清理自己创建的资源。
- [x] **3. 更新 README。** 改写 Docker 自托管、注册开关、密钥丢失与恢复段落。列出规格中的八个命令、两个地址、无 Node.js 路径、原生 CLI 的终端变量前提及 HTTPS 设置。区分 `restart`、`up`、`build`，说明当前源码会进入构建、开发首次重新登录、两份文件分开加密备份。说明离线备份前先 `pnpm selfhost:compose stop web agent`，保留 postgres 和已停止的 agent，恢复仅允许空目标。删除独立目录要求，保留开发及测试数据库原有操作。
- [x] **4. 自动验收。** 运行 `node --test --test-concurrency=1 scripts/env-init.test.mjs docker/selfhost/tests/*.test.mjs`、`pnpm typecheck:agent` 和 `git diff --check`。预期全部通过，无遗留本次测试的随机项目。核对模板与 README 示例使用相同的文件名和命令。
- [x] **5. 浏览器验收。** 在隔离的测试主机或 Docker 上下文中，确认三个固定项目名均未占用，使用同一份测试源码和新生成的两份配置，按规格启动两端。用同一浏览器配置文件的两个标签页分别注册，在各端创建不同标题的对话和知识库文档，验证互不可见。刷新、退出一端、重启另一端并重新构建，确认剩余会话及各自数据。停止本次启动的服务，记录结果与未覆盖项，不记录凭据。环境不具备时明确标记未验证，不借用现有部署。
- [x] **6. 提交。** `git add README.md docker/selfhost/tests/coexistence.test.mjs && git commit -m "test(selfhost): 验证双环境并行运行并更新操作指南"`

# 同一目录运行本地开发与 Docker 自托管

**日期** 2026-12-21 · **范围** 首次自托管部署 · [实现计划](../plans/2026-12-21-selfhost-env-isolation.md)

## 使用场景

开发者在同一个 Git 工作目录中运行开发版，同时保留一套可长期使用的本机 Docker 服务。开发时修改源码、重启后端、切换登录账号或停止开发数据库，都不应打断自托管会话。开发者决定何时把当前代码构建进自托管镜像。

目前两个初始化模式都写根目录的 `.env`，Compose 默认也从这里取值。数据库已有独立的 Compose 项目和卷。另一个冲突来自浏览器，同一主机的不同端口可以收到同名 Cookie，后登录的环境可能覆盖先前的会话。

## 方案

| 做法 | 收益 | 代价 |
| --- | --- | --- |
| 使用独立项目副本 | 两份配置天然分开 | 需要同步代码，同主机 Cookie 仍可能冲突 |
| 同一目录，每次手动传 `--env-file` | 命令改动少 | 容易漏传，终端导出的同名变量可能覆盖文件值，登录冲突仍在 |
| **同一目录，独立配置、统一自托管入口和独立 Cookie 名** | 一份代码，两套环境可并行使用 | 增加命令入口，开发用户首次切换后需重新登录 |

采用第三种。用户确认尚无旧部署。移除现有旧密码别名和迁移分支，不扫描、改名、搬运或合并旧文件。不提供从旧自托管 `.env` 升级的路径。新部署的重复初始化、数据持久化、备份和恢复仍须可靠。

## 用户操作

在仓库根目录执行。以下两组操作顺序可交换，第一次开发前按 README 安装依赖。

| 操作 | 本地开发 | Docker 自托管 |
| --- | --- | --- |
| 初始化 | `pnpm env:init` | `pnpm selfhost:init`，等价于 `pnpm env:init --selfhost` |
| 首次启动 | `pnpm db:up`、`pnpm db:migrate`、`pnpm dev` | `pnpm selfhost:build` |
| 浏览器地址 | `http://127.0.0.1:3000` | `http://127.0.0.1:8080` |
| 停止 | 退出开发进程，执行 `pnpm db:down` | `pnpm selfhost:down`，保留卷 |
| 再次启动 | `pnpm db:up`、`pnpm dev` | `pnpm selfhost:up` |

### 自托管命令

| pnpm 后缀（均以 `selfhost:` 开头） | Compose 参数 | 语义 |
| --- | --- | --- |
| `compose` | 透传子命令和参数 | 例如 `pnpm selfhost:compose logs --tail 50 agent` |
| `build` | `up -d --build --wait` | 从当前构建上下文构建，包含未提交的源码变更，运行迁移并等待健康 |
| `up` | `up -d --wait` | 启动或应用配置变更，不强制重新构建 |
| `down` | `down` | 删除该项目的容器和网络，保留数据 |
| `restart` | `restart agent web` | 仅重启应用层，不重跑迁移，不重载环境文件 |
| `ps` | `ps` | 查看状态 |
| `logs` | `logs -f` | 跟踪日志，可追加服务名 |

没有 Node.js 时，复制 `docker/selfhost/.env.example` 为 `.env.selfhost`，设置权限 0600，按模板填写五个独立随机值。提供相同的 POSIX Shell 入口 `sh docker/selfhost/compose.sh up -d --build --wait`。保留原生 Docker CLI 路径 `docker compose --env-file .env.selfhost up -d --build --wait`，直接调用时须自行清除终端中冲突的配置和 Compose 控制变量，确认项目和文件选择。普通 `docker compose up` 不作为自托管入口。

## 配置与生命周期

### 文件所有权

| 模式 | 模板 | 唯一读写目标 | 特有配置 |
| --- | --- | --- | --- |
| 开发 | `.env.example` | `.env` | 开发端口、两个数据库连接串、前端地址 |
| 自托管 | `docker/selfhost/.env.example` | `.env.selfhost` | `SELFHOST_MODE=1`、默认关闭观测、可选域名和 HTTPS 覆盖文件 |

初始化从参数一次确定路径。非普通文件、参数错误和模式冲突时停止，错误只给文件名或变量名。新建或空文件从对应模板生成。非空自托管文件要求明确的模式标记，开发文件拒绝自托管标记。保留注释、换行、显式的注册设置和非空凭据。沿用已有占位符处理、输出回读校验和同目录 0600 临时文件原子替换。内容无变化不写盘。

两套环境分别生成三个 24 字节十六进制数据库密码、32 字节十六进制 `BACKEND_SECRET` 和 32 字节 Base64 `BACKEND_ENCRYPTION_KEY`。开发模式继续填充两个 URL，自托管由 Compose 使用服务名 `postgres` 拼接。两个文件都不进入 Git、Docker 构建上下文、日志或数据库备份。已使用的卷需配套保存当时的加密配置副本，重新生成凭据无法恢复原密钥。

### Compose 选择与进程环境

普通自托管入口固定选择根目录 `.env.selfhost`，从项目根目录运行。启动子进程前清除终端导出的同名密码、密钥、模式、功能开关、域名和可能改变项目、文件选择的 Compose 变量。保留 PATH、HOME、Docker 连接和凭据配置。Shell 只检查模式标记，禁止把配置当作脚本执行。文件缺失、模式缺失、重复或值不为 1 时，在运行 Docker 前失败。模板使用独占一行的 `SELFHOST_MODE=1`。

由 Compose 解析指定文件。普通入口沿用根 `compose.yaml` 的项目名和文件内可选的 `COMPOSE_FILE`、`SELFHOST_DOMAIN`，使本机 HTTP 和域名 HTTPS 都可用。模板不允许覆盖项目名。Compose 本身用必填插值拒绝缺少标记、密码或密钥的输入；精确模式检查由初始化和 Shell 入口承担。原生 CLI 绕过入口检查。不要把 `env_file` 加入服务并向所有容器分发整份配置。

| 项目名 | PostgreSQL 宿主端口 | 数据卷 |
| --- | --- | --- |
| `feynman-learn-partner` | 默认 5432 | `feynman-learn-partner_pgdata` |
| `feynman-learn-partner-test` | 5433 | `feynman-learn-partner-test_pgdata` |
| `feynman-learn-partner-selfhost` | 无，容器内 5432 | `feynman-learn-partner-selfhost_pgdata` |

保持开发及测试命令、网络、Caddy 卷、迁移顺序和端口映射。自托管仅 Web 发布端口，默认绑定 `127.0.0.1:8080`。不向自托管镜像挂载工作目录。共享源码意味着重新构建时要确认当前分支及未提交改动。

### 备份与恢复

`database.sh` 统一选择 `${SELFHOST_ENV_FILE:-.env.selfhost}`，允许维护脚本显式指定受保护的独立文件。备份、恢复、构建和恢复预检共用相同的配置选择与环境清理。沿用显式项目参数和固定的 `-f compose.yaml` 或 `-f docker/selfhost/preflight.yaml`，避免 HTTPS 覆盖文件改变维护流程。普通启动不继承此维护专用覆盖。

保留开发和测试项目拒绝规则、源容器与卷归属校验、离线备份、空目标检查、校验和与密钥指纹检查。恢复预检失败不得创建业务卷。成功恢复后仍只运行 PostgreSQL，清除已恢复的会话。备份前停止应用容器并保留容器和数据库，不能用 `down` 代替。

### 同一浏览器的登录状态

仅由 `apps/agent/dev/backend.ts` 显式传入 `cookiePrefix: 'feynman-dev'`。普通启动和自托管保持 Better Auth 默认值。开发入口通过启动参数向认证模块传值，独立于文档开关、端口、监听地址和 `NODE_ENV`。不新增用户需要维护的环境变量。

本机 HTTP 下分别使用 `feynman-dev.session_token` 和 `better-auth.session_token`。让 Better Auth 管理整组 Cookie 及 HTTPS 前缀，保留 Secure、HttpOnly、SameSite、来源校验和用户身份检查。OpenAPI 的 session 安全方案从同一认证配置推导真实名称。不同端口仍可能同时收到两个 Cookie，隔离目标是各自只认、只清理自己的会话，不把端口当作 Cookie 的安全边界。

## 范围和验收

本次属于现有模块内的 L2 接口调整。复用现有脚本、Better Auth 和测试设施，不新增依赖或架构例外。不涉及数据库结构、前端页面、业务 API、桌面端、镜像结构或多套自托管实例编排。

1. 两种顺序初始化都成功。重复执行不改另一个文件，不改变现有密钥。缺失自托管配置时拒绝借用开发配置。
2. 在终端预置冲突值，受保护的自托管入口仍选择正确凭据、项目与 HTTP/HTTPS 文件。开发、测试和自托管卷名互异。
3. 同一浏览器分别登录两个不同账号，刷新和退出其中一端不影响另一端。各端只显示本环境的用户、聊天和知识库数据。
4. 分别停止、启动两套服务，另一端保持可用。自托管重新构建后仍能访问原数据。
5. 使用默认文件和显式维护文件分别核对预检选择。错误密钥拒绝恢复，正确配置可完成离线备份和新卷恢复。
6. 两个文件均被 Git 和构建上下文排除。验证只使用临时凭据、专用测试库和隔离 Docker 项目。

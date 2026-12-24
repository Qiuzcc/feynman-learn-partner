# 本地开发、本地自托管与云端部署的环境隔离

**先看客户端连接哪个后端，再看后端连接哪个数据库。** 默认情况下，三套环境的账号和数据各自独立。

## 配置从哪里加载

实线表示生成或读取配置，虚线表示安装后的客户端请求。打包命令见[桌面端发布指南](../../README.md#自动打包和发布桌面端)。

```mermaid
flowchart LR
    subgraph dev["本地开发"]
        D0[".env.example"] -->|pnpm env:init| D1[".env"]
        D1 --> D2["Web、后端、Desktop 开发"]
    end
    subgraph self["自托管"]
        S0["docker/selfhost/.env.example"] -->|pnpm selfhost:init| S1[".env.selfhost"]
        S1 --> S2["Docker Compose 服务"]
        S1 -->|pnpm package:desktop| S3["自托管 Desktop"]
        S3 -.-> S2
    end
    subgraph cloud["云端生产"]
        P0["docker/production/.env.example"] -->|pnpm production:init| P1["ECS 上的 /opt/feynman/.env.production"]
        P1 --> P2["ECS 上的 Web 和后端"]
    end
    subgraph ci["GitHub Actions"]
        G0["Actions Variables"] -->|desktop.yml| G1["官方 Desktop"]
    end
    G1 -.-> P2
    classDef config fill:#e0f2fe,stroke:#0284c7,color:#0c4a6e
    class D1,S1,P1,G0 config
```

## 三套环境对照

| 项目           | 本地开发                | 本地自托管                       | 云端部署                    |
| -------------- | ----------------------- | -------------------------------- | --------------------------- |
| Web 入口       | `http://127.0.0.1:3000` | `http://127.0.0.1:8080`          | 启用 HTTPS 后使用应用域名   |
| API 入口       | `http://127.0.0.1:4111` | Web 同源，由 Caddy 转发          | Web 同源，由 Caddy 转发     |
| Compose 项目名 | `feynman-learn-partner` | `feynman-learn-partner-selfhost` | `feynman-production`        |
| 数据库地址     | `127.0.0.1:5432`        | 容器内网 `postgres:5432`         | 生产配置指定的 RDS 内网地址 |
| 部署模式       | `dev`                   | `selfhost`                       | `cloud`                     |

这里列出的是默认配置。启动步骤见 [README 快速开始](../../README.md#快速开始)和[云端部署指南](cloud-deployment.md)。

## 数据库如何隔离

### 环境之间使用不同的数据库实例

开发和自托管都使用名为 `pgdata` 的卷。Docker Compose 会把项目名加在卷名前面，因此同一台机器上的两套 PostgreSQL 实际挂载不同的卷。

| 环境                                      | 数据保存位置                            | 哪个操作会执行迁移                                                                         |
| ----------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------ |
| [本地开发](../../compose.db.yaml)         | `feynman-learn-partner_pgdata`          | `pnpm db:migrate` 使用开发配置中的 `DATABASE_URL`                                          |
| [本地自托管](../../compose.yaml)          | `feynman-learn-partner-selfhost_pgdata` | 启动时由 `migrate` 容器连接同一项目内的 PostgreSQL，成功后才启动后端                       |
| [云端部署](../../compose.production.yaml) | RDS，独立于 ECS 容器和发布目录          | [发布脚本](../../docker/production/release.sh)按发布范围运行迁移容器，目标为 `RDS_APP_URL` |

开发数据库只将端口发布到本机回环地址。自托管数据库位于内部网络，不向宿主机发布端口。两个实例可以同时运行。`pnpm db:down` 和 `pnpm selfhost:down` 分别停止各自的服务并保留数据卷。[共存测试](../../docker/selfhost/tests/coexistence.test.mjs)会往两套数据库写入不同标记，再分别停止、重建并检查数据。

本地自托管和云端部署还分别使用各自项目下的 `caddy_data` 和 `caddy_config` 卷保存 Caddy 的运行数据与配置。重建 Web 容器时可以继续使用这些卷。

**重新克隆代码不会自动创建独立数据库。** [开发命令](../../package.json)和自托管配置都指定了固定的 Compose 项目名。在同一个 Docker 环境下，两份源码运行相同模式时会指向同名项目和卷。新生成的密码也不会重置已有卷中的数据库账号。

### 每套环境内再分业务库和观测库

- `feynman_app` 保存账号和登录会话、用户设置、对话与记忆、知识文档、复述报告、游客工作区和额度记录。
- `feynman_observability` 保存 Mastra 的链路、指标和日志。关闭采集后，后端仍要求提供观测库连接地址。

本地两个实例分别执行[初始化 SQL](../../docker/postgres/init.sql)，为两个库创建各自的登录角色。云端在 RDS 上单独准备这两个库和账号。[后端连接池](../../apps/agent/src/db/pools.ts)会比较规范化后的主机、端口和库名，拒绝业务库与观测库指向同一目标。表和 Schema 的划分见[架构文档](architecture.md#数据存储)。

这项检查只比较当前后端的两个连接。[迁移脚本](../../apps/agent/src/db/migration-url.ts)也只要求目标库名为 `feynman_app`，无法据此区分开发库与生产库。如果手动把开发连接串改成可访问的 RDS 地址，开发操作就可能修改云端数据。执行迁移前应核对主机、端口和库名。

## 配置和密钥如何隔离

### 哪些操作会影响配置

- **切换开发文件。** `DEV_ENV_FILE` 只影响开发进程。`pnpm db:up` 和 `pnpm db:migrate` 仍使用默认配置，迁移前单独核对目标库。[启动脚本](../../scripts/telemetry-env.mjs)会从 Web 和 Desktop 的环境中移除后端凭据。
- **启动自托管服务。** [启动前检查](../../docker/selfhost/environment.sh)要求唯一的 `SELFHOST_MODE=1`，禁止覆盖项目名，并清除可能覆盖密码、后端密钥和监控配置的终端变量。
- **发布与回退。** [生产初始化](../../docker/production/init.py)不会覆盖已有文件。[发布脚本](../../docker/production/deploy.sh)不上传本地环境文件。回退代码不会还原 ECS 配置或 RDS 数据。

### 配置和密钥分别保存在哪里

三套环境首次初始化时分别生成认证密钥和加密密钥。两把密钥都保存在对应的运行配置中。恢复业务数据时，应同时找回与数据库配套的配置文件。

| 配置                          | 保存位置                                                                                          | 切换或恢复环境时的影响                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 个人模型、搜索和语音服务      | 当前业务库，API Key 等凭据由后端[加密保存](../../apps/agent/src/services/settings/credentials.ts) | 其他环境的同邮箱账号需单独配置。恢复原库时需保留原 `BACKEND_ENCRYPTION_KEY` 才能解密已有凭据         |
| 登录会话                      | 业务库与客户端 Cookie，后端使用 `BACKEND_SECRET` 验证身份                                         | 更换认证密钥可能导致已有会话失效                                                                     |
| 注册开关、游客服务和额度上限  | 各环境的运行配置                                                                                  | 仅影响对应后端。实际用量记录在各自的业务库，详见[游客体验配置](guest-experience.md)                  |
| Mastra 观测和服务端、Web 监控 | 各环境的运行配置                                                                                  | Mastra 采集默认在开发环境开启，自托管和云端关闭。云监控三处默认均关闭，详见[监控配置](monitoring.md) |

**外部服务的用量和数据是否分开，取决于接入的资源。** 例如，两套环境复用同一个模型 API Key 时，应用各自统计游客额度，但供应商可能从同一账户扣费。若监控数据上报到同一应用，[Web RUM](../../apps/web/src/lib/rum-policy.ts) 和[后端 APM](../../apps/agent/src/observability/arms.ts) 都会把自托管和云端标记为 `prod`，可以用 `deployment_mode` 区分 `selfhost` 和 `cloud`。需要独立计费或分开管理访问权限时，应分别配置外部服务资源。

## 登录状态和客户端存储如何隔离

### 开发与自托管可以同时登录

浏览器按协议、主机和端口区分站点存储。开发页的 `3000` 和自托管页的 `8080` 属于不同来源，各自保存主题、字号和 IndexedDB 缓存。[工作区存储](../../apps/web/src/lib/storage/workspace-storage.ts)还会用后端来源、用户 ID 和记录类型组合成键，分别记住上次打开的对话和设置页。

Cookie 不按端口隔离。为了让同一浏览器同时访问本机两套服务，[开发后端](../../apps/agent/dev/backend.ts)显式使用 `feynman-dev` 前缀，自托管保留 [Better Auth 默认前缀](../../apps/agent/src/auth/auth.ts)。在默认本机 HTTP 地址下，两套会话 Cookie 分别名为 `feynman-dev.session_token` 和 `better-auth.session_token`。[会话集成测试](../../apps/agent/tests/integration/auth/session.integration.ts)覆盖了同时登录和分别退出的情况。

[桌面端](../../apps/desktop/electron/service.ts)按后端来源创建独立的持久化会话分区。桌面端和浏览器连接同一个后端、登录同一账号时，可以访问相同的业务数据，登录状态各自管理。

### 云端 SSH 验收会复用本机地址

按[云端部署指南](cloud-deployment.md)建立 SSH 隧道后，浏览器访问的仍是 `http://127.0.0.1:8080`，请求却会转发到 ECS。此时有两个容易混淆的现象。

1. **端口冲突。** 本地自托管和 SSH 隧道都需要监听本机的 `8080`。先用 `pnpm selfhost:down` 停止自托管，验收结束后关闭隧道再启动自托管。
2. **浏览器状态复用。** 同一浏览器配置文件会沿用该地址的站点存储，两套服务的同名 Cookie 也可能互相覆盖。建议用独立浏览器配置文件或新的隐私窗口验收。启用正式 HTTPS 域名后需重新登录，云端数据仍保存在原来的 RDS 中。

## 如何核对当前环境

如果看到的账号或对话与预期不符，先检查请求去向，再检查数据库。以下操作无需打印完整连接串或密钥。

1. 在浏览器开发者工具的 Network 面板找到 `/auth/get-session`，核对请求的协议、主机和端口。开发 Web 的后端地址由 [`VITE_BACKEND_BASE_URL`](../../apps/web/src/lib/config.ts) 指定，容器版 Web 默认使用页面来源。若地址为本机 `8080`，还需确认是否正在使用 SSH 隧道。
2. 在项目根目录查看两个本地项目的容器和卷。自托管命令需要已初始化的 `.env.selfhost`。

   ```bash
   pnpm db:compose ps
   pnpm selfhost:ps
   docker volume ls --filter label=com.docker.compose.volume=pgdata
   ```

3. 如果复用了已有数据卷或恢复了备份，确认数据库密码、认证密钥和加密密钥来自同一套环境。重新初始化只能生成新值，无法找回旧密钥。自托管的[备份脚本](../../docker/selfhost/backup.sh)导出两个数据库和校验清单，仍需另行加密备份 `.env.selfhost`。[恢复脚本](../../docker/selfhost/restore.sh)拒绝覆盖已有项目或数据卷，恢复后会清除旧会话和验证记录。

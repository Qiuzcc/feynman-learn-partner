# Phase 8 · 单机自托管设计

2026-12-17 · 方案 A 已确认 · 基线 `b2eb199` · [总体设计](2026-12-16-feynman-learn-partner-architecture-design.md) · [执行计划](../plans/2026-12-17-phase-8-self-hosting.md) · [进度与生效决策](../progress/feynman-learn-partner.md)

## 目标与边界

让只有 Docker 和 Compose 的单机从干净克隆启动整套服务。配置后运行 `docker compose up -d --build`，浏览器打开同源 Web，已按该地址打包的 Desktop 连接同一账户。重建后数据仍在，丢失数据卷后可从新系统备份恢复。用标准 HTTPS 端口验证 #7 M2。

范围限单机、单 Agent 实例和 PostgreSQL 17。保留开发热更新与隔离测试。不引入旧数据导入、宿主机网关模式、云数据库、横向扩容、自动备份调度或 Desktop 在线改址。本轮架构升级到此结束，云部署另行规划。部署命令与配置以[自托管手册](../../operations/self-hosting.md)为准。

**信任范围**　仅面向部署者和可信成员。模型连接测试与推理使用成员提供的服务地址，可能访问 Agent 所在网络。域名用于 HTTPS 接入，默认关闭注册。只在受控访问环境临时开放注册，建号后关闭并重建 Agent。面向不受信任公众的注册、模型地址出站策略和网络隔离评估另行设计。

## 方案

| 方案 | 取舍 |
| --- | --- |
| **A · 内置 Caddy（已选）** | 一个入口分发静态文件、终止 TLS 并转发流。无域名也能本机试用，独立部署只维护一套代理规则。 |
| B · 既有网关 | 适合已有证书和路由管理的主机。干净环境需额外安装、配置并验证网关。 |
| C · 双模式 | 兼容两类主机，但要同时维护转发头、证书和登录测试矩阵。 |

```text
浏览器 ─┐
        ├── web / Caddy ── 静态文件（apps/web/out）
Desktop ┘       └──────── agent:4111 ──┬── feynman_app
                                     └── feynman_observability
                          migrate ──────── feynman_app
                           两库位于同一个 postgres:5432 实例
```

## 启动与配置

1. 独立部署目录中复制 `docker/selfhost/.env.example` 为根 `.env`，权限 0600。生成三个独立随机数据库密码、认证密钥与加密密钥。默认关闭注册和观测。无须安装宿主 Node、pnpm 或先手工建库。已有开发目录不要覆盖 `.env`，也不要复用开发卷。
2. 默认仅发布 `127.0.0.1:8080:8080`，入口固定为 `http://127.0.0.1:8080`。域名模式在同一份配置中指定 `COMPOSE_FILE=compose.yaml:compose.https.yaml`（Linux/macOS）和 `SELFHOST_DOMAIN`，值为单个 DNS 主机名。覆盖文件用 `!override` 替换端口，仅发布 TCP 80/443，HTTP 跳转 HTTPS。要求 Docker Compose ≥ 2.24.4、可解析域名和可达端口。Caddy 持久化 /data、/config，证书签发失败须排查，绝不退回公开 HTTP。测试域名使用独立受信测试证书。
3. 根 `compose.yaml` 固定默认项目名 `feynman-learn-partner-selfhost`。这是对总体设计项目名的细化，现有 `feynman-learn-partner` 已占用开发卷。开发和测试脚本显式选择 `compose.db.yaml`，保留原项目、pgdata 卷及回环 5432/5433。三者不共享网络或卷。自托管仅 web 发布端口，postgres 仅接数据网络，agent 接代理与数据网络且可访问供应商，web 不接数据网络。
4. `postgres` 空卷沿用 `docker/postgres/init.sql` 创建两库和独立角色。通过 TCP 验证业务库可用后，`migrate` 以业务角色执行已有 Drizzle 迁移，退出 0 才启动 `agent`。Mastra 按现有逻辑初始化自身存储。内部 `GET /readyz` 用有时限的业务查询返回 200/503，不返回诊断详情。通过后启动 `web`。依赖条件用于首次启动，运行中需独立检查健康。观测不可用不阻断业务。迁移失败时保留卷和脱敏错误，修正后重试。升级先备份并停旧 web/agent，禁止新旧版本并行写入。
5. `docker compose ps -a` 核实迁移结果与长驻服务健康，再探测 `/auth/get-session`。匿名应为 200 和 null，登录另验。重启保留密钥和卷。普通停机用 `docker compose down`，不删卷。

| 自托管输入 | 使用规则 |
| --- | --- |
| `SELFHOST_POSTGRES_PASSWORD`、`SELFHOST_APP_PASSWORD`、`SELFHOST_OBS_PASSWORD` | 各用 `openssl rand -hex 24`。分别映射到既有初始化变量，用后两者构造容器内固定角色的连接串。管理员密码仅 postgres 可见，migrate 仅取业务连接串。修改变量不会轮换已有卷的角色密码。 |
| `BACKEND_SECRET`、`BACKEND_ENCRYPTION_KEY` | 分别用 `openssl rand -hex 32` 和 `openssl rand -base64 32`。持久保存，单独备份。缺失或格式错误即停止，错误仅报告字段。 |
| `BACKEND_REGISTRATION_OPEN=false` | 只显式接受 true/false。关注册时首次运行 `docker compose exec agent node dist/first-user.mjs`，在 TTY 输入邮箱、昵称和隐藏密码。复用首用户事务锁与真实业务配置，禁止调用依赖 5433 的测试入口。非交互、注册开放或已有账户均拒绝。 |
| `BACKEND_OBSERVABILITY_ENABLED=false` | 自托管默认不初始化观测域、不挂载导出器或清理器，不将信号写入业务库。开发和测试维持原行为。仅合成验收或目标环境通过 [R02](../../operations/observability.md#观测访问复核r02) 后显式开启，保留降级、脱敏与容量策略。 |

两个多阶段 Dockerfile 以仓库根为上下文，使用固定版本 Node、pnpm 11.28.5 和冻结锁文件，按工作区依赖安装，排除 Electron。Agent 运行层包含打包入口及外部生产依赖，迁移层另含 drizzle-kit、配置和 SQL。Web 构建不注入 `VITE_BACKEND_BASE_URL`，最终仅含 Caddy、配置和静态产物。构建上下文排除 .env、数据、日志、备份、宿主依赖、构建产物和 Git 历史。禁止将凭据作为构建参数或打印解析后的 Compose 配置。使用合成标记检查镜像和日志。

## 请求与身份边界

- **监听**。新增成对的 `BACKEND_LISTEN_HOST`、`BACKEND_LISTEN_PORT`，容器显式设置 `0.0.0.0` 和 `4111`。只接受回环 IPv4 或该通配地址及 1–65535 的十进制整数。缺一项即失败。两项都省略时保留本机 `127.0.0.1` 和 URL 显式非零非默认端口规则。显式监听时 `BACKEND_BASE_URL` 可用 `https://域名`，拒绝端口 0、非回环 HTTP、凭据、路径、查询和片段。认证及返回地址始终取公开 origin，不从请求头推导。
- **来源**。按模式派生同一公开地址供 Caddy、`BACKEND_BASE_URL` 和 `BACKEND_ORIGINS` 使用。后者只含该 origin 与 `app://mastra-shell`。保留 Better Auth、携带凭据请求和 Secure、HttpOnly、SameSite=None。Web 默认同源，Desktop 在构建时指定 `VITE_BACKEND_BASE_URL`。本机 HTTP 仅限回环，若客户端拒收 Cookie 须记录阻塞，禁止调低 Cookie 要求或跳过证书验证。
- **分流顺序**。先拒绝未知 Host、内部探针、管理及 Studio 路径。仅已知页面的 GET/HEAD 且 Accept 含 text/html 才回退到 index.html，覆盖首页、知识库、聊天线程和设置子页。其余按完整路径段代理 auth、identity、settings、knowledge-docs、conversations、chat、context、suggestions，保留方法、路径、查询、Origin、Cookie、Set-Cookie 和业务头。后端继续执行白名单与用户归属校验。静态文件按存在性返回，其余 404。避免刷新 `/settings/models` 和 `/chat/:threadId` 被当成 API，也避免匿名 API 返回 HTML。
- **流**。保留 SSE 类型和逐块转发，不缓存、聚合或压缩流。客户端取消须传到上游。用可控延迟供应商证明首块在末块生成前到达，断开后释放执行租约。上游停机返回 5xx，静态页仍可加载和重试。

## 重建、备份与恢复

**重建**保留同一卷和密钥，强制重建服务后检查容器 ID 改变、重复迁移成功、原账户与文档正文可读、凭据可用。**恢复**必须另建项目和空卷，不能以原卷重挂代替。

1. 停入口和 Agent，确认无迁移、无其他写入者，仅保留数据库。用容器内 PostgreSQL 17 工具对两库分别执行 `pg_dump -Fc`，以对应角色导出完整数据库，包含迁移历史、Mastra 和记忆。两份都成功才生成带应用构建标识、数据库版本、时间、文件校验和与两把高熵应用密钥指纹的清单。受限目录离线加密保存，认证及凭据密钥分开保管，证书卷按独立私钥资料管理。
2. 校验清单、版本和独立保存的密钥，另建隔离项目，避免与源端口冲突。只启动 postgres，在初始化后的空双库中按各自角色 `pg_restore --exit-on-error --single-transaction --no-owner --no-acl`。拒绝非空目标、错误库、损坏文件。任一失败隔离本次目标，不覆盖源或对外发布部分恢复。
3. 保持入口关闭，校验两库归属、跨库拒绝及业务密文可解密。恢复到新卷时清空目标库的 `auth.session`、`auth.verification`，要求所有设备重新登录，防止备份后撤销的会话再次生效。同卷重建保留有效会话。
4. 运行同版本迁移和服务。确认旧 Cookie 无效、新登录成功、历史消息、知识文档、模型和搜索凭据、观测标记及新写入。错密钥须在开放入口前发现，不能靠空设置蒙混过关。恢复失败仍可启动原项目。正常升级若已更改 schema，使用升级前备份与匹配版本在新卷回退。

## 放行证据

| 编号 | 可判定结果 |
| --- | --- |
| S1 冷启动 | 干净克隆仅配置后按约定命令成功。三环境隔离，迁移失败不放行业务，关闭注册能安全创建唯一首账户。 |
| S2 反代 | 页面刷新、接口状态、静态 404、恶意来源拒绝、私有入口不可达、SSE 逐块与取消、断线恢复通过。 |
| S3 双端 / #7 M2 | 分别实测回环 HTTP 和标准 443 HTTPS。Chromium 与实际打包 Electron 可登录、刷新、退出、重连，容器内始终监听 4111。记录证书信任方式。无可信环境则保留未验项，不关闭 M2。 |
| S4 持久化 | 同卷重建与独立空卷双库恢复均通过，含错误密钥、损坏备份、非空目标负例。 |
| S5 隔离与回归 | 观测关闭、开启及断库降级均通过。原开发、数据库、双端回归通过。临时镜像、卷、容器、测试证书及数据按本轮清单清理，保留脱敏结果。 |

自签测试不证明公开 ACME 签发成功。未在真实域名验证签发、续期或完成生产 R02 时分别标注，不据此宣称上线。镜像补丁版本、内部函数拆分和测试框架细节由执行者按锁文件和目标平台决定。

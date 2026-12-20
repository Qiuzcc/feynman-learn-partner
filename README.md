# 费曼学习搭档

基于 Mastra 的学习助手，支持对话、费曼复述、知识库和知识文档生成。Web 和 Electron 桌面端共用同一个后端。

开发前端或后端，请从[本地开发](#本地开发)开始。想用 Docker 运行整套服务，请直接看 [Docker 自托管](#docker-自托管)。

首次使用复述时，先在知识库导入 Markdown，再配置默认模型和语音识别。旧版用户升级前请先阅读[费曼复述使用与部署](docs/operations/retelling.md)，了解工作记忆切换、清理和回退边界。

## 项目架构

项目用 pnpm 工作区管理三个应用和一个共享包。浏览器和 Electron 桌面端复用同一套 React 界面。两端通过 HTTP 调用独立运行的 Node.js 后端，通过 WebSocket 传输实时复述音频和字幕。后端访问 PostgreSQL 并调用语音识别、模型和搜索服务。

```mermaid
flowchart TD
  Browser["浏览器"] --> UI["React 界面 · apps/web"]
  Desktop["Electron · apps/desktop"] --> UI
  UI -->|HTTP 和 WebSocket| API["Hono API · apps/agent"]
  API --> Auth["Better Auth 认证与会话"]
  API --> Services["对话、文档与设置服务"]
  API --> Runtime["Mastra 助手与工作流"]
  Auth --> AppDB[("业务库 feynman_app")]
  Services --> AppDB
  Services --> Speech["语音识别服务"]
  Runtime -->|记忆和工作流状态| AppDB
  Runtime -->|启用观测时| ObsDB[("观测库 feynman_observability")]
  Runtime --> Providers["模型与搜索服务"]
```

### 代码入口

| 模块                                     | 职责                                                                                  | 从哪里开始看                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [apps/web](apps/web)                     | 页面路由、登录、聊天、知识库和设置界面                                                | [React 入口](apps/web/src/main.tsx)、[功能模块](apps/web/src/features)                                                |
| [apps/desktop](apps/desktop)             | 管理 Electron 窗口、导航和会话。开发时加载 Vite 页面，打包后加载随应用分发的 Web 资源 | [主进程](apps/desktop/electron/main.ts)                                                                               |
| [apps/agent](apps/agent)                 | 读取配置、启动 HTTP 服务、校验身份，组织业务逻辑和 AI 调用                            | [启动入口](apps/agent/src/main.ts)、[API 路由注册](apps/agent/src/api/server.ts)、[业务服务](apps/agent/src/services) |
| [packages/contracts](packages/contracts) | 定义前后端共用的对话、上下文、知识文档和设置数据结构                                  | [公共导出](packages/contracts/src/index.ts)                                                                           |

### Web 源码导航

从打开页面到发送消息，可以按以下顺序阅读 [Web 源码](apps/web/src)。

1. [应用入口](apps/web/src/app/app.tsx) 通过 [AppProviders](apps/web/src/app/providers/app-providers.tsx) 挂载主题、字号和登录会话。[SessionProvider](apps/web/src/features/auth/session-provider.tsx) 负责核验身份，向已登录用户提供当前工作区范围。
2. [根路由](apps/web/src/routes/__root.tsx) 交给 [WorkspaceGate](apps/web/src/app/workspace/workspace-gate.tsx) 处理游客访问、登录跳转和工作区切换。复核身份时暂时隐藏私有界面，同一工作区恢复后保留未提交的编辑。
3. [WorkspaceProviders](apps/web/src/app/providers/workspace-providers.tsx) 组装私有页面。[WorkspaceScope](apps/web/src/components/workspace/workspace-scope.tsx) 提供服务地址、用户 ID、工作区实例标识和取消信号。[工作区请求](apps/web/src/lib/http/workspace-fetch.ts) 使用这些信息校验身份，[位置存储](apps/web/src/lib/storage/workspace-storage.ts) 按服务和用户隔离。
4. [ConversationsProvider](apps/web/src/features/chat/conversations/conversations-provider.tsx) 协调列表、草稿、导航和会话操作，通过 [ConversationsContext](apps/web/src/features/chat/conversations/conversations-context.ts) 向侧栏和聊天页面提供状态。[ChatRuntimeHost](apps/web/src/features/chat/runtime/chat-runtime-host.tsx) 独立于页面挂载，切换页面时可以继续生成回复。

新增页面时，在 [routes](apps/web/src/routes) 注册路由，业务组件和测试放在对应的 [features](apps/web/src/features) 目录。知识库、知识文档和设置等私有页面通过 `useWorkspaceScope()` 获取工作区，游客也能访问的页面可用 `useOptionalWorkspaceScope()`。需要读写聊天会话时再调用 `useConversations()`。

### 一条消息如何得到回复

1. 在[聊天页面](apps/web/src/features/chat/pages/chat-page.tsx) 首次发送草稿时，[草稿逻辑](apps/web/src/features/chat/conversations/use-draft-conversation.ts) 创建会话。[聊天传输层](apps/web/src/features/chat/runtime/chat-transport.ts) 将消息和会话标识发送到 `/chat/personalAssistant`。自托管时，[Caddy](docker/selfhost/Caddyfile) 提供 Web 静态文件并把 API 请求转发给后端。
2. [访问控制中间件](apps/agent/src/api/middleware/access.ts) 校验登录身份。[聊天路由](apps/agent/src/api/routes/chat.ts) 确认会话属于当前用户，再由[运行时](apps/agent/src/runtime/runtime.ts) 读取该会话绑定的模型配置。
3. [个人助手](apps/agent/src/mastra/agents/personal-assistant.ts) 结合对话记忆调用模型，按需使用联网搜索或网页抓取工具。后端将回复分段发回界面，用户可以边生成边阅读。

当用户从对话生成知识文档时，后端会启动独立的[知识文档工作流](apps/agent/src/mastra/workflows/knowledge-doc.ts)，读取会话记忆、生成内容，再通过[文档服务](apps/agent/src/services/document) 保存结果。

### 数据存储

同一个 PostgreSQL 实例中有两个数据库，各自使用独立的账号和[连接池](apps/agent/src/db/pools.ts)。

- **业务库 `feynman_app`** 保存用户、会话和业务数据。`pnpm db:migrate` 管理由 [Drizzle](apps/agent/src/db/schema.ts) 定义的 `auth` 和 `app` 两个 schema。Mastra 在后端启动时初始化 `mastra` schema，保存对话记忆和工作流状态。
- **观测库 `feynman_observability`** 保存链路追踪、指标和日志。[后端初始化逻辑](apps/agent/src/runtime/mastra.ts) 根据配置启用采集和定期清理。关闭采集后，后端仍要求提供观测库连接地址。

## 本地开发

建议使用 Node.js 24 和项目指定的 pnpm 11.28.5。安装并启动 Docker，确认 `docker compose version` 可用。以下命令均在项目根目录执行。

### 首次启动

以下步骤适用于新数据库。**如果要复用已有数据库，请先恢复原来的 `.env`。** 如果文件已丢失，请先查看[密钥丢失与恢复](#密钥丢失与恢复)。

```bash
pnpm install
pnpm env:init
pnpm db:up
pnpm db:migrate
pnpm dev
```

`pnpm env:init` 根据 [.env.example](.env.example) 创建或补齐根目录的 `.env`，自动生成数据库密码和后端密钥，并填入连接串中的密码占位符。重复执行会保留已填写的值。首次初始化后，请将 `.env` 加密备份到项目目录之外，不要提交到 Git。

`pnpm db:up` 通过 Docker 启动 PostgreSQL 17。`pnpm dev` 在本机同时启动后端和 Web 前端，数据库迁移需要单独执行。

| 服务         | 默认地址                                                     |
| ------------ | ------------------------------------------------------------ |
| Web          | [http://127.0.0.1:3000](http://127.0.0.1:3000)               |
| 后端就绪检查 | [http://127.0.0.1:4111/readyz](http://127.0.0.1:4111/readyz) |
| PostgreSQL   | `127.0.0.1:5432`                                             |

打开 Web 页面注册账号。登录后，在设置中添加模型并填写供应商提供的 API Key，然后在「会话配置」中选择默认模型。如需联网搜索，在设置中单独配置 DeepSeek 联网搜索。

### 日常启动与停止

```bash
pnpm db:up
pnpm dev
```

如果更新代码后有新的数据库迁移，在启动 `pnpm dev` 前执行 `pnpm db:migrate`。

按 `Ctrl+C` 停止前后端。执行 `pnpm db:down` 停止并移除数据库容器，保留数据卷。

### 使用 Mastra Studio 查看本地数据

在项目根目录运行以下命令。两个服务可在不同终端同时启动，分别按 `Ctrl+C` 停止。

| 命令              | 连接变量                     | 查看入口                                                                                                             |
| ----------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pnpm studio:obs` | `OBSERVABILITY_DATABASE_URL` | [Traces](http://127.0.0.1:4198/traces)、[Metrics](http://127.0.0.1:4198/metrics)、[Logs](http://127.0.0.1:4198/logs) |
| `pnpm studio:app` | `DATABASE_URL`               | [业务会话（只读）](http://127.0.0.1:4199/agents/personalAssistant/session/new)                                       |

首次使用时先启动数据库和后端，让后端创建各库的 `mastra` 表。在 Web 或桌面端发送一条消息后，打开业务 Studio，在 Agent 的会话列表中选择历史会话查看消息。这个 Agent 只读取 Memory，不调用模型，也不能发送消息或删除会话。知识文档、复述报告等自定义业务表请用下方的 Drizzle Studio 查看。

观测 Studio 的 Agents 列表为空是正常现象。没有新链路时，检查时间范围、数据库地址和后端的 `BACKEND_OBSERVABILITY_ENABLED`（本地开发默认开启）。

两个服务优先读取进程中的对应连接变量，默认从项目根目录的 `.env` 补充。若后端使用了 `DEV_ENV_FILE`，启动 Studio 时也要指定同一个文件。数据库运行期间，后端停止后仍可查看历史记录。

两个服务只监听 `127.0.0.1`，仅供本机只读查看。业务会话列表默认包含所有用户，观测记录也可能包含请求内容，请勿对外转发端口。

### 使用 Drizzle Studio 查看数据库

启动本地数据库后，在项目根目录运行对应命令，打开终端输出的链接。两个服务只监听本机，可以在不同终端同时运行。

| 命令                 | 数据库 | 连接变量                     | 本机端口 |
| -------------------- | ------ | ---------------------------- | -------- |
| `pnpm db:studio`     | 业务库 | `DATABASE_URL`               | 4983     |
| `pnpm db:studio:obs` | 观测库 | `OBSERVABILITY_DATABASE_URL` | 4984     |

首次查看业务表前先执行 `pnpm db:migrate`。观测表由后端启用观测功能后创建。Studio 可以修改数据，查看完毕后按 `Ctrl+C` 停止对应服务。

### 桌面端开发

完成首次数据库初始化并确保 PostgreSQL 正在运行。先停止已有的 `pnpm dev`，再分别在两个终端执行以下命令。

```bash
# 终端 1
pnpm dev:backend
```

```bash
# 终端 2
pnpm dev:desktop
```

`pnpm dev:desktop` 会启动占用 3000 端口的前端开发服务器和 Electron。首次使用时也可以先在 Web 端完成注册和模型配置。

## Docker 自托管

使用独立的项目副本作为部署目录，避免和本地开发共用 `.env`。新部署在该目录的根目录执行以下命令。恢复已有部署前，请先查看[密钥丢失与恢复](#密钥丢失与恢复)。

```bash
pnpm env:init --selfhost
docker compose up -d --build --wait
```

没有安装 Node.js 和 pnpm 的主机也可以将 [docker/selfhost/.env.example](docker/selfhost/.env.example) 复制为根目录的 `.env`，按模板说明填写三个密码和两个密钥，再执行上面的 Docker 命令。保留 `SELFHOST_MODE=1`，并限制 `.env` 仅文件所有者可读写。

Compose 会启动 PostgreSQL、执行迁移，再启动后端和 Web。自托管默认开放注册，关闭观测数据采集。首个用户和后续用户都可以通过网页注册。

在部署主机打开 [http://127.0.0.1:8080](http://127.0.0.1:8080) 注册或登录。默认仅允许本机访问。如需通过域名访问，按模板说明配置 `COMPOSE_FILE` 和 `SELFHOST_DOMAIN`，确认域名解析正确且 TCP 80、443 端口可达，再运行 `docker compose up -d --wait`。

使用 `docker compose ps` 查看服务状态，使用 `docker compose logs -f agent` 查看后端日志。执行 `docker compose down` 停止服务并保留数据卷。

## 暂停和恢复注册

默认允许新用户注册。如果要临时暂停注册，在项目根目录的 `.env` 中设置 `BACKEND_REGISTRATION_OPEN=false`。用户点击「立即注册」后会看到暂停提示，已有账号仍可登录和使用。

修改后需要重新加载后端配置。

- 本地开发时，停止并重新运行 `pnpm dev` 或 `pnpm dev:backend`。
- Docker 自托管时，在部署目录运行 `docker compose up -d --wait`，让 Compose 按新环境变量重建服务。

恢复注册时，将该变量改为 `true` 或移除，再按上述方式重新加载。旧部署中显式设置的 `false` 会保留，运行 `pnpm env:init --selfhost` 不会将其改为 `true`。

## 密钥丢失与恢复

**丢失 `.env` 不会删除数据库中的数据，但重新运行 `pnpm env:init` 无法找回原来的密钥。** 两种初始化模式都会为缺失的密钥生成新值。若要继续使用原数据库，先从对应环境的备份恢复 `.env`，再启动服务。不要删除数据库卷。

| 丢失的配置                                     | 影响与处理                                                                                                                                                                   |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKEND_ENCRYPTION_KEY`                       | 原密钥永久丢失后，无法解密已保存的模型、语音识别和联网搜索 API Key。数据库备份中的密文也无法还原。使用新密钥后，需要重新配置受影响的连接，必要时向供应商申请新的 API Key。   |
| `BACKEND_SECRET`                               | 更换后，原有登录 Cookie 的签名无法通过验证，用户需要重新登录。账号和密码不会因此被删除。                                                                                     |
| `APP_DB_PASSWORD`、`OBSERVABILITY_DB_PASSWORD` | 对应的业务库或观测库连接会因密码不匹配而失败。恢复原密码，或由数据库管理员重置对应账号的密码。本地开发还需同步更新 `DATABASE_URL` 和 `OBSERVABILITY_DATABASE_URL` 中的密码。 |
| `POSTGRES_PASSWORD`                            | 无法再用原密码登录 PostgreSQL 管理员账号。应用使用独立账号，管理员密码丢失本身不影响已有应用连接。修改 `.env` 不会重置已有数据卷中的密码。                                   |

**自托管备份需单独保管密钥。** [备份脚本](docker/selfhost/backup.sh) 只在清单中记录两个后端密钥的指纹，不包含密钥原文或 `.env`。任一密钥与备份时的值不符，[恢复脚本](docker/selfhost/restore.sh) 都会在预检阶段停止。请为每份数据库备份保留对应版本的加密 `.env` 备份。

## 常用检查

在 VS Code 中打开仓库根目录，安装工作区推荐的 Prettier 扩展即可在保存时自动格式化。运行 `pnpm install` 时，Husky 会安装 Git 钩子。提交前，lint-staged 仅格式化已暂存的文件，部分暂存的文件会保留未暂存的修改。

| 命令                                    | 用途                                   |
| --------------------------------------- | -------------------------------------- |
| `pnpm --filter web check:deps`          | 检查 Web 文件、模块和聊天目录依赖方向  |
| `pnpm test`                             | 依次运行后端、Web 和桌面端测试         |
| `node --test scripts/env-init.test.mjs` | 验证两种环境配置的初始化和迁移         |
| `pnpm typecheck`                        | 检查共享契约和各应用的 TypeScript 类型 |
| `pnpm format`                           | 格式化整个项目                         |
| `pnpm format:check`                     | 检查代码格式                           |
| `pnpm build`                            | 构建后端和 Web                         |

## 常见问题

- **数据库端口被占用**。在 `.env` 中设置 `POSTGRES_PORT`，并同步修改 `DATABASE_URL` 和 `OBSERVABILITY_DATABASE_URL` 的端口，再运行 `pnpm db:up`。初始化脚本会保留已填写的连接串。
- **浏览器请求返回 403**。检查页面来源是否在 `BACKEND_ORIGINS` 中。协议、主机名和端口都要匹配，多个来源用英文逗号分隔。修改后重启开发服务。
- **数据库密码验证失败**。检查两个连接串中的密码是否与数据库账号一致。已有数据卷会保留初始化时的密码，编辑 `.env` 不会重置数据库密码。

## 许可证

[MIT](LICENSE)

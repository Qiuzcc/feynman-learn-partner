# 统一业务后端的 Hono 入口，独立保留本地 Studio

已在 `refactor/hono-better-auth` 实施，基线为 `main@a75d55a`。本次将 Better Auth 直接挂载到 `OpenAPIHono`，移除业务进程中的 `MastraServer`、内层 Hono 和通配转发。Mastra Core 继续在进程内提供 AI 能力。两个本地 Studio 仍由开发者单独启动。

**影响评估为中等风险。** 除本文外共修改 7 个文件，涉及 2 个生产源码文件、2 个依赖文件和 3 个测试文件。相比仅迁移认证路由的方案，新增了生产依赖调整、未匹配请求处理和完整启动链路的验证。无需迁移数据或更新客户端。

## 目标架构

```text
业务进程
  @hono/node-server → OpenAPIHono
    ├─ CORS、Origin 校验、HTTP 观测、可选开发文档
    ├─ 公开接口、游客接口
    └─ mountAccessControl
         ├─ GET /auth/*、POST /auth/* → Better Auth
         ├─ /identity、设置、知识库、复述等业务路由
         ├─ 聊天、会话、工作流 → Mastra Core、Memory、Workflow
         └─ 未匹配请求 → Hono 默认 404

独立开发进程
  pnpm studio:obs → 127.0.0.1:4198 → 只读观测数据
  pnpm studio:app → 127.0.0.1:4199 → 只读业务会话和消息
```

图中按职责分组。实际注册时保持已有业务路由的相对顺序。Studio 使用自己的 Mastra 实例和数据库连接，无需业务后端转发 HTTP 请求。

### 为什么可以移除业务 MastraServer

- 迁移前的 [server.ts](../../apps/agent/src/api/server.ts) 仅把两条认证通配路由传给 Mastra。其余内置 HTTP 接口位于 `/api` 下，已被[访问白名单](../../apps/agent/src/api/middleware/access.ts)拦截。业务后端已有测试明确要求 `/api/agents` 和 `/studio` 返回 404。
- [聊天](../../apps/agent/src/api/routes/chat.ts)直接调用 `handleChatStream({ mastra: deps.mastra, … })`。会话读写使用 `backend.memory`，知识库工作流使用 `backend.workflow` 和 `backend.workflows`。这些对象由 [createBackendStorage](../../apps/agent/src/runtime/mastra.ts) 创建，使用它们的路由已经挂在业务 Hono 上。
- 当前版本的 `MastraServer.init()` 负责 HTTP 上下文、中间件、服务端策略检查和路由注册。业务 Mastra 未配置额外的 HTTP 授权策略。删除它会停止这些适配器行为，业务侧继续由 Hono 和 Better Auth 校验身份。保留 Mastra Core 的请求上下文、存储初始化、观测导出和工作流恢复逻辑。

## 实施设计

### 1. 在应用工厂中直接挂载 Better Auth

在 `createBackendApp` 原来构造 `apiRoutes` 的位置注册处理器，复用已创建的 `auth`。

```ts
app.on(['GET', 'POST'], '/auth/*', c => auth.handler(c.req.raw))
```

以下顺序和行为必须保持。

- [公开路由](../../apps/agent/src/api/routes/system.routes.ts)中的 `GET /auth/registration-status` 先于白名单和通配符处理，继续返回 `{ open }` 与 `Cache-Control: no-store`。[游客路由](../../apps/agent/src/api/routes/guest.routes.ts)通过 `POST /guest-sessions` 调用 `auth.api.signInAnonymous`，禁止直接访问 `POST /auth/sign-in/anonymous`。
- 在 `mountAccessControl` 执行后注册通配符。仅放行现有 9 个 Better Auth 操作。保留账户写入和游客切换时的 `X-Expected-User-Id` 校验、切换失败时清除新 Cookie、退出成功后清理游客工作区等响应后处理。登录和注册仍允许无会话访问。
- 保留原始 Request、完整的 `/auth` 路径和原始 Response，不预读请求体或合并多条 `Set-Cookie`。预检交给 CORS。[认证配置](../../apps/agent/src/auth/auth.ts)的密钥、前缀、来源、插件、钩子和适配器均保持原样。[身份解析](../../apps/agent/src/auth/identity.ts)继续使用同一实例的 `auth.api.getSession`。

### 2. 移除业务 HTTP 适配器

在 `startBackend` 中删除以下代码及相应的 `Hono`、`MastraServer` 导入。

```diff
- const routes = new Hono()
- await new MastraServer({ app: routes, mastra: backend.mastra }).init()
- app.all('*', c => routes.fetch(c.req.raw))
```

保留 `serve({ fetch: app.fetch, websocket: { server: streams.server }, … })`，继续由同一个 Node 服务监听 HTTP 和 WebSocket。无需新增兜底代理或手写全局 404。区分两类未匹配请求：

- 白名单外的请求继续由访问控制提前拒绝，例如已登录用户访问 `GET /api/agents` 或 `GET /studio`，返回空体 404。
- 对于允许前缀下未注册的路径，例如 `GET /settings/unknown`，先完成原身份校验，校验通过后由业务 Hono 返回默认 404。未登录和身份不匹配仍分别得到 401 和 409。

`createBackendApp()` 可独立测试认证 HTTP 请求。完整服务仍需在运行时和工作流初始化后监听端口。保留工作流重试、游客清理、流连接关闭、执行停止和观测关闭顺序。此次不拆分启动生命周期。

### 3. 独立保留本地 Studio

保留 [Studio 项目](../../apps/agent/dev/studio-local/service.ts)、根目录和 agent 的启动脚本，以及 [Studio 集成测试](../../apps/agent/tests/integration/observability/local-studio.integration.ts)。开发者继续使用 `pnpm studio:obs` 和 `pnpm studio:app` 启动两个仅监听回环地址的进程。观测入口允许白名单中的 POST 查询和聚合，业务入口只读会话和消息。继续拒绝跨来源请求、写入和删除，Studio 初始化不得建表。

业务源码移除适配器后，仓库仍有 Studio 测试直接导入 `@mastra/hono` 并创建 `MastraServer`。因此保留版本 `1.7.31`，将该包移到 agent 的 `devDependencies`。保留 `hono`、`@hono/node-server`、`@hono/zod-openapi`、Mastra Core 和 AI SDK 的生产依赖。无需修改 Studio 的 `ServerConfig`。

## 文件与风险评估

| 文件                                                                                                | 改动                                                                                                                                | 风险与验证重点                                                                                                                            |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| [src/api/server.ts](../../apps/agent/src/api/server.ts)                                             | 直接挂载认证，移除 `registerApiRoute`、内层 Hono 和兜底。工厂返回 `{ app, auth, requireOwner }`，启动时以第二参数传入存储选项。     | 中。认证中间件顺序、多条 Cookie、未知路径、SSE 和 WebSocket。                                                                             |
| [src/runtime/mastra.ts](../../apps/agent/src/runtime/mastra.ts)                                     | 删除 `ApiRoute` 和 `server: { apiRoutes }`，签名改为 `createBackendStorage(pools: BackendPools, options?: BackendStorageOptions)`。 | 中。保留单参数初始化和全部运行时选项。                                                                                                    |
| [apps/agent/package.json](../../apps/agent/package.json)                                            | 将 `@mastra/hono` 移入开发依赖。                                                                                                    | 中。生产环境仅安装生产依赖，开发环境仍需运行 Studio 测试。                                                                                |
| [pnpm-lock.yaml](../../pnpm-lock.yaml)                                                              | 用仓库指定的 pnpm 同步 agent 依赖归属，不升级版本。                                                                                 | 低。复核锁文件差异与冻结安装。                                                                                                            |
| [observability.integration.ts](../../apps/agent/tests/integration/api/observability.integration.ts) | 将 `createBackendStorage(pools, [], options)` 改为 `createBackendStorage(pools, options)`。                                         | 低。确认关闭观测有效。[execution.integration.ts](../../apps/agent/tests/integration/api/execution.integration.ts) 的 5 处单参数调用不变。 |
| [openapi.integration.ts](../../apps/agent/tests/integration/api/openapi.integration.ts)             | 在 `excluded` 精确加入两条认证通配路由并单独断言各注册一次，不按前缀排除。                                                          | 低。保留注册状态、46 个文档操作、41 个身份头和 9 个并发控制头断言。                                                                       |
| [server.integration.ts](../../apps/agent/tests/integration/api/server.integration.ts)               | 增加工厂认证测试和完整服务的未知路径测试。                                                                                          | 中。覆盖白名单拒绝和认证通过后真正落入 Hono 默认 404 的两条路径。                                                                         |

**只需回归的部分** 包括 Web、桌面端、共享契约、反向代理、部署配置、数据库、独立 Studio、[HTTP 观测](../../apps/agent/src/api/http-telemetry.ts)和业务路由。无需改动这些模块的接口或配置。继续避免将认证请求体、Cookie 和凭据写入日志。

## 设计阶段验证

使用与基线相同的本地 agent 源码和依赖进行进程内对照。原路径启用 Mastra 自定义路由和内层转发，目标路径直接向应用工厂返回的 Hono 注册认证处理器，未创建内层 Hono 或初始化 `MastraServer`。两组都使用实际的访问控制中间件。

| 场景                                                                 | 两组结果                                                                                                                                            |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 关闭注册时查询注册状态、无 Cookie 查询会话                           | 分别为 200 且返回 `{ open: false }`、200 且返回 `null`，缓存头一致                                                                                  |
| 空对象登录、直接匿名登录、错误方法 GET 登录                          | 分别为 400、404、404                                                                                                                                |
| 登录预检、非信任来源查询会话                                         | 分别为 204、403，跨域响应头一致                                                                                                                     |
| 注册、读取会话、错误身份退出、本人退出、重新登录                     | 依次为 200、200、409、200、200。各响应的 `Set-Cookie` 数量依次为 1、0、0、3、1，忽略动态值和过期时间后属性一致。退出后原 Cookie 查询会话返回 `null` |
| 会员访问 `/api/agents`、`/studio`                                    | 均为空体 404                                                                                                                                        |
| 携带匹配身份访问 `/settings/unknown`、`/conversations/unknown/probe` | 均为 404，响应体为 `404 Not Found`                                                                                                                  |

另用 esbuild 在内存中模拟两处生产源码变更，检查 `src/main.ts` 打包后的直接外部导入。目标产物移除了 `@mastra/hono` 和 `@mastra/core/server`，保留 AI SDK、Core、Memory、Observability 和 PostgreSQL 相关导入。

会员场景使用 Better Auth 内存适配器和模拟会员查询。内存构建仅验证入口的导入关系。实际迁移后的验证见下文回归记录。

## 实施验收

1. 先添加工厂测试。用测试库和完整 baseURL 调用 `app.request`，不启动业务服务或 Studio。无 Cookie 的 `GET /auth/get-session` 应返回 200 和 `null`，空对象的 `POST /auth/sign-in/email` 应返回 400 和 `VALIDATION_ERROR`。旧工厂两项预期均为 404。
2. 先迁移认证并删除 `apiRoutes` 传参，再移除内层服务和转发，最后调整依赖和锁文件。检查 `apps/agent/src` 无 `@mastra/hono`、`MastraServer`、`registerApiRoute` 和 `routes.fetch` 残留。保留 Studio 测试中的直接导入。
3. 在更新锁文件后的 worktree 根目录按顺序运行。数据库用项目专用测试容器。集成测试会占用 4198 等端口，手动启动 Studio 的检查安排在测试结束后。

   ```sh
   pnpm install --frozen-lockfile
   pnpm --filter agent typecheck
   pnpm --filter agent rpc:types
   pnpm db:test:up
   pnpm --filter agent test:identity
   pnpm --filter agent test:backend
   pnpm --filter agent test:mastra-pg
   pnpm --filter agent smoke:built
   ```

4. 逐项验收下列行为。

   | 验收面             | 通过条件                                                                                                                                                                                                                                                                    |
   | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | 认证与身份         | 重用相同数据库、密钥、主机和 Cookie 前缀后，旧会话可继续读取。改密、会话撤销、退出、开发与自托管 Cookie 隔离正常。旧窗口写入返回 409，游客切换事务失败不下发新 Cookie 且旧会话有效。                                                                                        |
   | HTTP 与文档        | 复核上表的认证、预检及两类 404。补测未登录和身份不匹配的未知业务路径。OpenAPI 保留注册状态，排除认证通配符。                                                                                                                                                                |
   | Mastra Core 与业务 | 聊天 SSE 可输出和取消，会话可读写，知识库工作流可执行和恢复，复述 WebSocket 能升级及关闭。开启观测时可写入数据，关闭时不初始化观测存储，进程能正常退出。                                                                                                                    |
   | 本地 Studio        | 两个命令可独立启动。观测入口能查询观测数据且看不到业务会话。业务入口能读取会话和消息。跨来源请求返回 403，禁止的写操作返回 405，初始化不建表。                                                                                                                              |
   | 生产构建           | `smoke:built` 覆盖 `dist/backend.mjs` 和 `dist/bootstrap.mjs`。另按 [agent.Dockerfile](../../docker/selfhost/agent.Dockerfile) 构建 runtime 镜像，在隔离测试环境验证两种启动入口、就绪探针和会话读取。生产阶段采用 `--prod --frozen-lockfile`，必须确认运行时无需开发依赖。 |

## 回归记录

全仓类型检查、RPC 类型生成、冻结锁文件安装、变更文件格式检查和 `git diff --check` 通过。新增的工厂和路由清单测试在迁移前均失败，迁移后均通过。

| 测试范围            | 结果                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `pnpm test`         | Agent 339、Web 1,110、Desktop 75 项通过                                                                           |
| PostgreSQL 集成测试 | 数据库 1、身份 10、后端 99、Mastra 与观测 25 项通过，均无跳过                                                     |
| 会话兼容与 OpenAPI  | 隔离测试库中，旧后端签发的 Cookie 在新后端可读取同一用户。Scalar 浏览器测试通过，覆盖真实注册、身份头与 If-Match  |
| 构建与生产镜像      | `smoke:built` 通过。仅含生产依赖的镜像中无法直接解析 `@mastra/hono`，两个入口均通过就绪、无会话查询和受限路径检查 |
| 独立 Studio         | 分别启动两个 CLI 入口，观测查询与业务会话列表均返回 200，跨来源请求返回 403，禁止的写操作返回 405。两进程正常关闭 |

**双端冒烟测试已修复并通过。** 初次回归时，`main@a75d55a` 快照和重构分支都在等待游客按钮时超时。旧代理未转发 `/guest-sessions`，旧断言也假设游客没有身份。[修复后的脚本](../../apps/agent/tests/smoke/client.smoke.mjs)转发游客与公共服务请求，模拟 Caddy 为 Web 设置固定测试来源地址，使其与直连的 Electron 分别受游客建号限额约束。

`pnpm --filter agent smoke:client` 在两套隔离服务上完成 V1–V6。Chromium 和打包后的 Electron 均验证了游客与会员的请求归属、取消登录保留草稿、身份切换清空草稿、改密撤销、换户隔离、流式中断、文档恢复与退出重试。另验证了桌面离线重连和 DMG 内容，归档依赖仅允许桌面使用的两个 RUM 包。全程使用本地模拟服务，无意外外部请求。

## 回退

若只有依赖归属导致生产镜像启动失败，可先恢复 `@mastra/hono` 的生产依赖声明及对应锁文件，重新构建验证。若出现认证异常、业务能力失效或额外接口暴露，整体回退业务入口、工厂签名、依赖与配套测试，重新部署上一版本。恢复旧转发时同时恢复认证自定义路由，避免重复注册或丢失入口。独立 Studio 保持原样，无需回滚数据库或轮换密钥。

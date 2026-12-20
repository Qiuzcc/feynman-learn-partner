# 服务端 HTTP 契约、Hono RPC 与自动生成的 API 文档

**状态**　设计草案，待确认。2026-12-20 基于 `main@fdb8425` 更新，工作分支 `feat/api-docs`。本稿取代原先的 hono-openapi 描述中间件方案。见[实施计划](../plans/2026-12-20-api-docs.md)。

## 要解决的问题

目前 `packages/contracts` 手写部分接口类型，Agent 路由另写 Zod，Web 再拼路径、方法和请求体，并通过 `request<T>` 断言响应。比如复述 PATCH 类型允许只传 revision，实际校验还要求 mode 或 edits。修改一个接口时，三处可能不同步。

改造后，在服务端改动普通 HTTP 接口的一处定义，Web 类型检查应能定位不兼容调用，开发文档也随之更新。举例来说，把收藏的 `favorite` 从布尔值误改成字符串，原前端调用必须在编译期失败。若服务实际返回错误类型，后端在发出 JSON 前拒绝它。跨字段约束依旧由运行时校验和契约测试保障。

## 已确认的四条原则

1. **HTTP 接口由服务端定义一次。** 方法、路径、参数、请求体、按状态码区分的响应与说明都归 Agent。服务端用 Zod 定义数据，`@hono/zod-openapi` 的 `createRoute` 和 `OpenAPIHono` 同时用于实际注册和生成规范。
2. **Web 通过 Hono RPC 获得类型。** `hc` 提供调用，`InferRequestType` 和 `InferResponseType` 提供类型别名。禁止手写相同的 HTTP DTO、复制路由表或通过 `as T` 恢复丢失的推导。
3. **共享包只保留跨端运行时需要的值和协议。** 包括公共常量、已有跨端纯函数及其最小输入、复述 WebSocket 帧 Schema 和推导类型。仅供 HTTP 使用的模型逐组退出共享包。
4. **OpenAPI 由服务端同一份路由声明自动生成。** 不维护第二份 YAML、手写 paths 或独立文档 Schema。Scalar 读取这份规范。

## 不可变边界：聊天 SSE 完全保持现状

`POST /chat/:agentId`（实际仅 `personalAssistant`）保留现有 Hono 注册、请求 Schema、校验与错误、鉴权顺序、流建立、事件、取消和收尾。保留 `handleChatStream`、`createUIMessageStreamResponse`、Web `AssistantChatTransport`、现有 URL 和 `workspaceFetch` 行为。**不接入 RPC，不用 `$url()`，不生成该操作的文档，不增加请求或响应中间件，不改流事件类型。**

`apps/agent/src/api/routes/chat.ts` 同时承载三个普通 JSON 操作。允许调整这三项各自的处理、导入和注册段，保留 SSE 注册原文及共用 handler、解析器、错误映射、`streamChat` 和压缩生命周期实现。`ContextUsage` 等纯类型可换来源，不改变运行时代码。`apps/web/src/features/chat/runtime/chat-transport.ts` 保持零差异。严禁把 JSON 校验挂在全局 `*` 上。测试和差异审查只要发现聊天流行为改变即不得合入。

## 范围与数量

原有 43 个项目自有 HTTP 操作中排除 1 个聊天 SSE，纳入 **42 个**。按方法与路径组合计数，路径中的花括号表示参数。Web 迁移现有调用，无须给健康探针增加 UI。

| 分组 | 数量 | 方法与路径 |
| --- | ---: | --- |
| 服务与身份 | 3 | `GET /readyz`、`GET /auth/registration-status`、`GET /identity` |
| 设置 | 9 | `GET /settings`、`GET/PUT /settings/speech`、`POST /settings/models`、`PUT/DELETE /settings/models/{id}`、`PUT /settings/web-search`、`PUT /settings/workflow-models`、`PUT /settings/conversation-defaults` |
| 会话 | 8 | `GET/POST /conversations`、`GET/PATCH/DELETE /conversations/{threadId}`，其下 `GET messages`、`POST forks`、`PUT model-config` |
| 上下文与建议 | 3 | `GET /context/usage`、`POST /context/compact`、`POST /suggestions/welcome` |
| 知识文档 | 6 | `GET /knowledge-docs`、`POST /knowledge-docs/import`、`PATCH/DELETE /knowledge-docs/{id}`，其下 `POST visit`、`PATCH favorite` |
| 知识工作流 | 6 | `GET/POST /knowledge-docs/runs`、`GET /knowledge-docs/runs/{runId}`，其下 `POST cancel`、`POST resume`、`PATCH draft` |
| 复述 | 7 | `POST /retellings`、`GET /retellings/overview`、`GET /retellings/history`、`GET/PATCH /retellings/{id}`，其下 `POST reports`、`POST finish` |

单独处理 `/retellings/:id/stream`，只用 RPC 连接和共享帧契约，不计为 HTTP GET。Mastra SDK、内置 API、Studio、Better Auth 托管的 `/auth/*` 保持现状。项目自己实现的注册状态和身份查询归上表。保留原白名单，不开放 `/api/agents` 或 `/studio`。不变更数据库、桌面容器、界面或业务流程。

## 架构与归属

```mermaid
flowchart LR
  S["Agent 端 Zod 模型"] --> R["实际注册的 OpenAPIHono 路由"]
  R --> O["OpenAPI 3.1.0"] --> D["本地 Scalar"]
  R --> T["仅类型的 RPC 入口"] --> W["Web hc 客户端"]
  P["共享运行时值与复述帧协议"] --> S
  P --> W
  V["复述升级路由"] --> T
```

| 位置 | 持有的定义与依赖 |
| --- | --- |
| `apps/agent/src/schemas/` | 仅放服务与 API 同时需要的服务端数据 Schema、枚举和推导类型。只依赖 Zod、必要的基础类型与共享运行时值，禁止反向引用 routes、services、db、Mastra 实例或 Web。纯 HTTP 包裹和状态码留给路由 |
| `apps/agent/src/api/routes/` | 每组在 `*.routes.ts` 声明 HTTP 操作，原模块绑定 handler。使用字面量路径和方法，链式注册，保留每次返回的具体类型。输入用 `z.input`，解析后的服务参数用 `z.output`，避免 transform、query 字符串和默认值混淆 |
| `apps/agent/src/api/` | 组合路由、公共鉴权说明、响应校验与类型出口。保留早期 `createBackendApp` 和完整 `startBackend` 的初始化顺序，后挂载的接口进入同一个 OpenAPI 注册表。Mastra 兜底、聊天 SSE、文档页面不混入导出类型 |
| `apps/web/src/lib/http/` | 只在此导入服务端公开的 RPC 类型。按当前 Scope 创建客户端，复用工作区传输与错误解析。业务分组调用仍在各 `features/*/api.ts`，不持有全局用户态客户端。跨功能使用的类型别名可放在 lib，禁止 lib 引用 features |
| `packages/contracts` | 保留真正共用的值、函数与复述消息协议。不得导入 Agent、Web 或 RPC 声明。`StreamEvent.stopped.session` 需要完整会话快照，因此快照由帧协议定义一次，HTTP Schema 引用该结构。HTTP 专属详情、查询、请求、包裹和状态码仍归服务端 |

**类型交付建议。** 从真实路由工厂的返回值导出 `AppType` 和单独的 `StreamAppType`，以声明文件供 Web 的 `import type` 读取。使用工作区内受限的类型入口，产物可重建、不入库。开发时监听，独立 typecheck 前自动刷新，冷启动和修改后都要通过验证。Web 运行时只引用 `hono/client` 及必要的共享值，不能打包 Agent、数据库、密钥配置、Mastra、Scalar 或服务端 Schema。只导出路由契约，不暴露 handler 内部依赖。保留当前 Docker Web 构建无需复制后端实现的特性。

**取舍。** 原方案可以少改 handler，但要额外维护响应描述。全量共享 HTTP Schema 又会增加一条前端类型来源。本方案需要改造吞掉返回类型的 `Promise<Response>` 包装和挂载函数，换取路径、请求、成功及失败响应的统一推导。Hono 客户端只提供静态保证。全局中间件的错误不会自动出现在每条路由类型里，须从同一组公共响应声明合并。参考 [Hono RPC](https://hono.dev/docs/guides/rpc)、[Zod OpenAPI](https://hono.dev/examples/zod-openapi) 和 [WebSocket Helper](https://hono.dev/docs/helpers/websocket)。

## 行为约束

### 输入、鉴权与兼容性

- 保留 CORS、Origin、白名单、会话、身份头、归属检查和请求校验的既有先后次序。公开 GET 为 `/readyz` 和 `/auth/registration-status`，`/identity` 只需会话。其余 39 项需 Cookie 与 `X-Expected-User-Id`。身份头由 `workspaceFetch` 注入，禁止组件自行构造身份。保留 401、403、404、409、503 与各自空体或 JSON 语义。
- `/identity` 从 `registerApiRoute` 移到外层鉴权之后，仅保留一个处理入口，继续调用 `requireOwner`。公开注册状态仍优先于 `/auth/*`，不改变 Better Auth。
- Zod 失败按原模块映射，不能让默认校验错误改变 HTTP 协议。先验证缺少 Content-Type、非法 JSON、身份错误叠加非法输入等既有行为。导入仅在确认 UTF-8 原始字节后解析 JSON，避免自动解析先消费流。版本头必须保留双引号。文本 ID 的路径编码只执行一次。
- HTTP 调用保留 Scope 取消、会话切换、401 与 `identity_changed`、信号合并、凭据、禁止重定向、现有错误类和 `results/code`。设置版本冲突 409 不触发登出。非工作区调用使用单独客户端，保留 `no-store`。Web 不再自写接口类型，保留现有必要的业务检查。

### 响应

建议在所有环境校验迁移范围内的普通 JSON 成功体和业务 JSON 错误体。校验源为对应操作和状态码声明的同一个 Schema，在序列化前执行一次。保留既有全局访问控制的短路响应，用集成测试核对其形状。空体、204、二进制、升级、SSE 与第三方响应不走校验。Web 默认只用 RPC 静态类型，不重复解析完整 Schema。

输出不合约时不发原数据，返回固定的脱敏 500，日志只含操作 ID、状态和安全字段路径。禁止被现有捕获 ZodError 的分支错误转换成 400，也不能被身份中间件误报为 503。写操作可能已成功，不自动重试。敏感输出严格限定公开字段，测试大消息页和长文档的校验成本。若性能需要例外，单独提供数据确认。

### WebSocket

`$ws({ param: { id } })` 只替换连接地址拼接，保留 Node 的 `upgradeWebSocket`、Origin、Cookie、原始路径及小写 UUID、无查询串、首帧 `expectedUserId`、中途会话复核。共享 Zod 校验 `start/stop` 和 `ready/partial/confirmed/stopped/error`，接收方按帧解析。保留状态机、计时、取消、断开封存和错误码。PCM16 音频不经 JSON，保留服务端 3200 字节上限、非空偶数字节和前端 64000 字节积压限制。

### 开发文档

`pnpm dev` 或 `pnpm dev:backend` 仅在监听 `127.0.0.1` 且配置本机 HTTP 同端口时，提供匿名只读 `GET /docs`、`GET /docs/scalar.js`、`GET /openapi.json`。保留 Origin 检查并核对 Host，按精确路径注册，拒绝 Upgrade 与写方法，响应 `no-store`。普通入口、构建产物、自托管和 `0.0.0.0` 不挂载。Scalar 使用本地资源、固定同源规范与相对服务器 `/`，不向外部发送请求。

每个操作包含稳定唯一 operationId、中文分组、摘要、参数限制、真实状态、响应结构和脱敏示例。说明难以表达的 refine 约束。文档不含实际配置或用户数据，打开时不发起业务调用。页面提示试调写操作会改变本地数据、模型调用可能收费。登录后查 `/identity`，把 userId 填入身份头，设置写操作还需 `If-Match`。复述 WS 用单独协议说明。规范按完整注册表懒生成，按实例缓存成功结果，失败可重试，源码重启后刷新。

## 验收、迁移与回退

- 按模块纵向迁移，每组同时完成服务端、Web、文档和旧类型清理。冻结迁移前的真实请求与响应行为，分组提交。共享包先加协议，再移除最后一个使用者已经迁移的 HTTP 类型。
- 在无预生成文件的工作区运行类型检查。错误路径、方法、请求体、错误状态下读取成功字段应触发类型错误。规范与独立路由基线双向一致，共 42 项，无聊天、升级、文档自身、Mastra 和托管认证路径。
- 验证现有认证、跨账户、版本冲突、UTF-8、工作流、SSE、WebSocket 集成测试，Web 依赖检查、类型、lint、测试和生产构建。浏览器验证本地文档同源与登录试调。审查运行包及迁移前后协议差异。
- 单组失败时，前后端和对应旧类型一起回退。文档端点可单独停止注入。无数据库迁移，不需要切换线上 URL。

**待确认的实现选择**　四项原则及聊天排除已确定。新增 Agent Schema 层、Web 仅类型依赖、共享包引入 Zod、身份路由迁移、普通 JSON 全环境出站校验、开发文档匿名访问属于本稿的架构提案。确认后按计划内联执行，不额外创建 worktree。

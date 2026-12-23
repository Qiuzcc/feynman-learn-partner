# 项目架构设计

费曼学习搭档把一次学习过程串联在三个可以独立保存的对象上。**对话**记录探索问题的过程，**知识文档**沉淀经过确认的内容，**复述会话**记录用户针对某一版文档的讲解与评估。用户也可以从导入 Markdown 开始，直接进入复述。

[返回项目架构图](../../README.md#项目架构) · [Web 前端架构](#web-前端架构) · [对话与记忆](#对话与记忆) · [知识文档生成](#知识文档生成) · [费曼复述](#费曼复述) · [数据存储](#数据存储)

## 运行边界

项目用 pnpm 工作区管理三个应用和一个共享包。浏览器和 Electron 各自运行同一套 React 界面。Hono API、业务服务、Mastra 智能体和工作流运行在同一个 Node.js 后端进程中，可以一起部署和调试。

| 模块           | 负责什么                                                 | 代码入口                                                                                                                            |
| -------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Web            | 页面路由、用户工作区、流式消息展示、文档编辑、录音与报告 | [React 入口](../../apps/web/src/main.tsx)、[功能目录](../../apps/web/src/features)                                                  |
| Electron       | 窗口和导航、后端地址、会话隔离、麦克风权限与桌面资源加载 | [主进程](../../apps/desktop/electron/main.ts)、[应用协议](../../apps/desktop/electron/app-protocol.ts)                              |
| API 与业务服务 | 校验身份和资源归属，管理会话、文档、复述及服务配置       | [后端入口](../../apps/agent/src/main.ts)、[路由装配](../../apps/agent/src/api/server.ts)、[业务服务](../../apps/agent/src/services) |
| AI 运行时      | 为当前请求选择模型与工具，组装记忆、智能体和工作流       | [请求运行时](../../apps/agent/src/runtime/runtime.ts)、[Mastra 初始化](../../apps/agent/src/runtime/mastra.ts)                      |
| 共享契约       | 在前后端复用业务类型、运行时常量和消息校验规则           | [公共导出](../../packages/contracts/src/index.ts)                                                                                   |

### 两端如何共用界面

浏览器直接访问 Web 应用。Electron 开发时加载 Vite 页面，打包后通过 `app://mastra-shell` 加载随安装包分发的 Web 资源。桌面端也需要连接后端。两端连到同一实例并登录同一账号时，读取同一份会话、知识文档和报告。

### 身份和数据隔离

[Better Auth](../../apps/agent/src/auth/auth.ts) 管理登录会话与匿名身份。访客首次发起聊天或进入知识库、复述功能时，客户端按需申请[游客工作区](../../apps/agent/src/api/routes/guest.routes.ts)。后端从会话解析出用户 ID、记忆资源 ID 和身份类型，并检查匿名工作区是否仍有效。

[工作区请求](../../apps/web/src/lib/http/workspace-fetch.ts) 携带会话 Cookie 和 `X-Expected-User-Id`。后端以会话确定实际身份，再与客户端预期身份比对。若用户在另一个标签页切换账号，旧页面的请求可能收到 `409 identity_changed`，前端会重新核验身份。工作区切换时，旧工作区的取消信号会终止尚未完成的请求。

登录用户使用个人配置，服务凭据由后端[加密保存](../../apps/agent/src/services/settings/credentials.ts)。游客使用部署者配置的服务，受个人和全站额度限制。游客记录不会自动合并到个人账号。详见[游客体验配置指南](guest-experience.md)。

## Web 前端架构

Web 应用由 Vite 构建，使用 React、TypeScript 和 TanStack Router。代码按功能组织，状态按需要保留的时间分配给页面、工作区或整个应用。例如，用户从聊天页切换到知识库时，页面会替换，当前工作区里的对话仍能继续生成。

### 模块与依赖方向

| 模块                                                                 | 职责                                                           | 依赖边界                                                                 |
| -------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [app](../../apps/web/src/app) 和 [routes](../../apps/web/src/routes) | 组装应用、路由、工作区和跨功能交互                             | 可以组合多个功能，负责把路由参数和导航回调交给页面                       |
| [features](../../apps/web/src/features)                              | 按认证、聊天、文档生成、知识库、复述和设置组织页面、状态及请求 | 功能模块不能反向导入应用入口或路由文件，其他功能不能直接依赖聊天内部实现 |
| [components](../../apps/web/src/components)                          | 复用界面控件、Markdown 编辑与渲染、工作区布局和上下文          | 共享组件不能依赖具体业务模块或应用入口                                   |
| [lib](../../apps/web/src/lib)                                        | 封装服务地址、HTTP 客户端、存储和诊断等通用能力                | 通过参数接收工作区等上下文，避免依赖上层页面                             |

例如，知识文档生成需要当前聊天的会话 ID。[KnowledgeDocBridge](../../apps/web/src/features/chat/integrations/knowledge-doc-bridge.tsx) 从聊天上下文读取 `loadedThreadId`，把已保存的会话 ID 传给文档模块，同时提供打开文档面板的回调。文档模块只处理任务和审阅状态，无需知道侧栏选择了哪个会话。

### 从应用启动到页面显示

下图展示主要组件的职责和挂载关系，省略了主题、布局等中间组件。用户获得工作区后，页面内容与跨页面任务共享同一份身份上下文。

```mermaid
flowchart TB
    App["App · 全局设置与登录会话"] --> Router["TanStack Router · 匹配路由"]
    Router --> Gate["WorkspaceGate · 核验身份"]
    Gate -->|尚无工作区| Guest["访客首页或登录提示"]
    Gate -->|匿名或个人工作区就绪| Workspace["WorkspaceProviders"]
    Workspace --> Tasks["聊天运行时 · 文档任务 · 复述评估"]
    Workspace --> Shell["AppShell · 侧栏与内容区"]
    Shell --> Outlet["Outlet · 当前路由页面"]
    Tasks -.->|显示当前会话| Outlet
```

1. [main.tsx](../../apps/web/src/main.tsx) 创建 React 根节点，在 Strict Mode 下挂载 [App](../../apps/web/src/app/app.tsx)。[AppProviders](../../apps/web/src/app/providers/app-providers.tsx) 提供主题、字号和登录会话，路由切换时这些设置保持有效。
2. [路由器](../../apps/web/src/app/router.tsx) 使用 Hash History。浏览器和桌面端都通过 `#` 后的路径导航，例如 `#/knowledge/文档ID`。Vite 的 TanStack Router 插件根据 `src/routes` 下的文件生成 `routeTree.gen.ts`。
3. [根路由](../../apps/web/src/routes/__root.tsx) 将入口交给 [WorkspaceGate](../../apps/web/src/app/workspace/workspace-gate.tsx)。它结合已匹配的路径和登录状态，决定是否创建游客工作区、提示登录或挂载已有工作区。仅打开首页时可以先展示访客界面。
4. 工作区就绪后，[WorkspaceProviders](../../apps/web/src/app/providers/workspace-providers.tsx) 组装会话、文档和评估功能。[AppShell](../../apps/web/src/app/app-shell.tsx) 保留侧栏，通过 `Outlet` 替换当前页面。窄屏下侧栏改为抽屉。

### 工作区与状态生命周期

[登录会话](../../apps/web/src/features/auth/session.ts)负责确定当前用户。[工作区生命周期](../../apps/web/src/app/workspace/use-workspace-lifecycle.ts)负责协调身份变化、导航和草稿交接。工作区使用 [Scope](../../apps/web/src/lib/workspace.ts) 传递后端地址、身份类型、用户 ID、实例编号 `epoch` 和取消信号。

| 状态范围           | 示例                                         | 何时保留或重建                                                                                                                             |
| ------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 整个应用           | 主题、字号、登录状态                         | 切换路由时保留，由全局 Provider 管理                                                                                                       |
| 当前工作区         | 会话列表、正在生成的回复、文档任务和复述评估 | 同一工作区内可跨页存在。身份变化后以新的 `epoch` 重新挂载                                                                                  |
| 当前页面或资源     | 编辑器界面、复述录音、弹窗                   | 由页面管理，离开页面或切换资源时按需清理                                                                                                   |
| 浏览器中的导航记录 | 上次选中的会话、上次打开的设置页             | [存储模块](../../apps/web/src/lib/storage/workspace-storage.ts)按后端地址、用户 ID 和用途区分，分别写入 `localStorage` 和 `sessionStorage` |

重新核验身份期间，前端暂时隐藏原工作区并禁止交互。同一身份通过核验后，可以继续使用已挂载的界面和未提交的编辑。切换账号或退出时，旧工作区的 `AbortSignal` 会触发取消，新工作区重新创建自己的状态。

需要身份的页面通过 [useWorkspaceScope](../../apps/web/src/components/workspace/workspace-scope.tsx) 获取当前作用域。访客也能打开的页面可以用 `useOptionalWorkspaceScope` 处理尚无工作区的情况。工作区内的普通 HTTP 请求经 [workspaceClient](../../apps/web/src/lib/http/rpc.ts) 和 [workspaceFetch](../../apps/web/src/lib/http/workspace-fetch.ts) 发送，后者合并调用方与工作区的取消信号。身份校验规则见[身份和数据隔离](#身份和数据隔离)。

### 跨页面任务如何运行

**聊天可以在后台继续生成。** [ConversationsProvider](../../apps/web/src/features/chat/conversations/conversations-provider.tsx) 协调会话列表、草稿、导航和运行状态。[ChatRuntimeHost](../../apps/web/src/features/chat/runtime/chat-runtime-host.tsx) 为当前会话和仍在生成的会话保留运行实例。每个 [ConversationRuntimeSlot](../../apps/web/src/features/chat/runtime/conversation-runtime-slot.tsx) 持有自己的 assistant-ui 和 AI SDK 运行时，通过 React Portal 将聊天界面渲染到[聊天页面](../../apps/web/src/features/chat/pages/chat-page.tsx)提供的容器中。切到知识库时，聊天页面可以卸载，正在接收回复的实例仍然保留。

**录音在离开页面前收尾。** [复述会话路由](../../apps/web/src/app/retelling-session-route.tsx) 在连接、录音、结束录音或保存期间拦截导航，等待 `room.drain()` 完成。收尾失败时保留当前页面。提交评估后，[AssessmentProvider](../../apps/web/src/features/retelling/assessment-provider.tsx) 在工作区内跟踪结果，用户可以离开录音页等待报告。

### 页面加载与预加载

[页面加载器](../../apps/web/src/app/page-loaders.ts)通过动态导入拆分聊天、知识库、复述、设置等页面。[createAsyncView](../../apps/web/src/components/ui/async-view.tsx) 复用加载结果，提供加载提示和失败重试。以[知识文档详情路由](../../apps/web/src/routes/knowledge/$documentId.tsx)为例，进入页面时会并行准备详情页和 Markdown 编辑器，并用 `documentId` 作为组件的 `key`，切换文档时重建页面状态。

首屏就绪后，[WorkspacePreload](../../apps/web/src/app/workspace/workspace-preload.tsx) 启动[空闲预加载队列](../../apps/web/src/app/workspace/idle-preload.ts)。队列每批最多加载两个模块，页面隐藏、离线、开启节省流量模式或工作区被遮挡时暂停调度。预加载只准备代码，业务数据由实际挂载的页面请求。

### 如何新增页面

1. 在对应的 `features/<功能>` 中实现页面、请求和测试。只在该页面使用的状态留在页面内，需要跨页运行的任务由工作区持有。
2. 在 `src/routes` 注册文件路由，在 `app/page-loaders.ts` 声明需要按需加载的入口。由路由读取路径参数并传给页面，路由树由工具生成。
3. 在项目根目录运行 `pnpm --filter web check:deps` 和 `pnpm typecheck:web`。前者按[依赖规则](../../apps/web/scripts/architecture/rules.mjs)检查非法引用和循环依赖，后者生成后端 RPC 类型并校验前端类型。

## 通信方式

| 场景                             | 传输方式                          | 客户端如何获得结果                               |
| -------------------------------- | --------------------------------- | ------------------------------------------------ |
| 设置、会话列表、知识库、评估报告 | HTTP 请求与响应                   | Hono RPC 客户端读取结果                          |
| AI 对话                          | HTTP 流式响应                     | 同一次请求持续返回消息片段和工具事件             |
| 知识文档生成                     | HTTP 创建任务、查询状态和提交确认 | 以 `runId` 跟踪进度，跨越两次人工审阅            |
| 实时复述                         | WebSocket                         | 发送二进制音频帧，接收临时字幕和已确认的转写片段 |

普通接口由后端[导出 Hono 路由类型](../../apps/agent/src/api/rpc.ts)，前端[创建类型化客户端](../../apps/web/src/lib/http/rpc.ts)。`pnpm dev` 会生成并持续更新 RPC 类型。复述的控制消息和事件还通过[共享 Zod 契约](../../packages/contracts/src/retelling-stream.ts)校验实际内容。

本地开发后端启动后，可通过[交互式 API 文档](http://127.0.0.1:4111/docs)查看普通 HTTP 接口。聊天流和复述 WebSocket 的交互顺序见下文。

## 对话与记忆

1. **建立会话。** 用户在新对话中首次发送消息时，[草稿逻辑](../../apps/web/src/features/chat/conversations/use-draft-conversation.ts)创建会话，取得 `threadId`。[聊天传输层](../../apps/web/src/features/chat/runtime/chat-transport.ts)将消息和会话标识发往 `POST /chat/personalAssistant`。
2. **确定执行上下文。** [聊天路由](../../apps/agent/src/api/routes/chat.ts)检查会话归属，解析会话绑定的模型，并申请该会话的执行权。如果同一会话正在执行冲突任务，后端会拒绝并发写入。知识文档生成尚未结束时，也不能继续在原会话中发起普通聊天。
3. **生成回复。** [个人助手](../../apps/agent/src/mastra/agents/personal-assistant.ts)结合对话记忆调用模型，按需使用联网搜索和网页抓取工具。后端通过 AI SDK 消息流返回结果，客户端边接收边渲染。
4. **保留上下文。** [记忆配置](../../apps/agent/src/mastra/memory/memory.ts)把对话上下文限制在当前会话，并将用户资料和学习进度放在用户级工作记忆中。这样，新会话可以利用学习进度，无需加载其他会话的完整消息。

[执行服务](../../apps/agent/src/services/execution/execution.ts)通过可续期的租约和执行代次控制写入。任务失去执行权后，旧任务不能继续用过期的代次写入新一轮结果。

## 知识文档生成

用户可以[直接导入 Markdown](../../apps/agent/src/api/routes/documents.ts)，也可以从会话启动 [Mastra 知识文档工作流](../../apps/agent/src/mastra/workflows/knowledge-doc.ts)。直接导入无需经过模型生成和审阅。

```mermaid
flowchart LR
    History["读取会话"] --> Outline["生成大纲"]
    Outline --> Review1["审阅大纲"]
    Review1 -->|确认| Draft["生成正文"]
    Draft --> Review2["审阅正文"]
    Review2 -->|保存| Library[("知识库")]
```

客户端通过 `POST /knowledge-docs/runs` 提交 `threadId`，拿到 `runId` 后[轮询任务状态](../../apps/web/src/features/knowledge-doc/use-knowledge-doc-run.ts)。登录用户可为大纲和正文分别选择模型。未单独配置时，两个阶段沿用会话模型。

工作流在大纲和正文生成后分别暂停。用户编辑时可用 `PATCH /knowledge-docs/runs/{runId}/draft` 保存草稿，确认时通过 `POST /knowledge-docs/runs/{runId}/resume` 继续。只有确认保存后，[文档服务](../../apps/agent/src/services/document/documents.ts)才将结果写入知识库。

任务进度与最终文档分开存储。后端启动时会检查未结束的任务，由[工作流服务](../../apps/agent/src/services/document/workflow.ts)核对业务记录与 Mastra 执行状态。排查“生成后找不到文档”时，可先根据 `runId` 判断任务是否仍在等待确认、已取消或已失败。

## 费曼复述

复述包含录音、评估和结束三个步骤。停止录音后仍可校对转写、继续讲解或重新评估。用户明确结束复述后，系统才把最终报告中的学习进度写入工作记忆。

```mermaid
sequenceDiagram
    participant UI as Web 或桌面端
    participant API as Node.js 后端
    participant ASR as 语音识别
    participant Model as 大模型
    UI->>API: HTTP 创建复述会话
    API-->>UI: 会话 ID、文档快照和版本
    UI->>API: WebSocket 连接并发送 start
    API->>ASR: 建立识别流
    API-->>UI: ready
    loop 录音期间
        UI->>API: PCM 音频帧
        API->>ASR: 转发音频
        ASR-->>API: 识别结果
        API-->>UI: partial 临时字幕或 confirmed 确认片段
    end
    UI->>API: stop
    API-->>UI: stopped 和当前会话
    UI->>API: HTTP 请求评估当前转写
    API->>Model: 文档、转写和已有评估信息
    Model-->>API: 结构化评估
    API-->>UI: 已保存的本轮报告
    UI->>API: HTTP 确认结束并指定最终报告
    API-->>UI: 结束结果与学习进度同步状态
```

- **录音与转写。** 客户端通过 `POST /retellings` 创建会话，再连接 `/retellings/{id}/stream`。[音频采集模块](../../apps/web/src/features/retelling/audio)将音频转换为 16 kHz、16 位 PCM。[流处理路由](../../apps/agent/src/api/routes/retelling-stream.ts)校验身份和会话版本，连接[语音识别服务](../../apps/agent/src/services/speech)，并将确认后的片段保存到数据库。
- **生成报告。** `POST /retellings/{id}/reports` 由[报告服务](../../apps/agent/src/services/retelling/reports.ts)处理。它取得默认模型，结合文档快照、当前转写和已有报告进行[结构化评估](../../apps/agent/src/services/retelling/assessment.ts)。保存前会重新检查转写版本，避免把旧录音的评估结果用于新内容。
- **结束与同步。** `POST /retellings/{id}/finish` 要求最新报告与文档、转写版本一致。[结束服务](../../apps/agent/src/services/retelling/finish.ts)先记录最终报告和结束时间，再[同步学习进度](../../apps/agent/src/services/retelling/progress.ts)。如果同步失败，已完成的复述仍然保留，可重试同步。

工作记忆按文档保留最近五篇的学习进度，每篇只记录最新的完成摘要。用户回顾历轮评估时，系统从业务库读取完整报告，因此工作记忆中的数量限制不会截断报告历史。

## 数据存储

后端使用[两个独立连接池](../../apps/agent/src/db/pools.ts)访问 PostgreSQL。业务库和观测库可以位于同一实例，但必须是不同的数据库。

| 数据库                  | Schema   | 保存内容                                                       | 维护方式                       |
| ----------------------- | -------- | -------------------------------------------------------------- | ------------------------------ |
| `feynman_app`           | `auth`   | 用户、账户、登录会话和验证信息                                 | Better Auth 读写，Drizzle 迁移 |
| `feynman_app`           | `app`    | 服务配置、执行状态、知识文档、复述片段与报告、游客工作区和额度 | 业务服务读写，Drizzle 迁移     |
| `feynman_app`           | `mastra` | 会话、消息、工作记忆和工作流执行状态                           | Mastra 存储适配器初始化        |
| `feynman_observability` | `mastra` | 可选的 Mastra 链路、指标和日志                                 | 启用观测时由后端初始化和清理   |

[业务表定义](../../apps/agent/src/db/schema.ts)和 [Mastra 存储配置](../../apps/agent/src/mastra/storage/postgres.ts)分别管理自己的数据。恢复业务时需要同时保留业务库中的三个 Schema 和与之配套的加密密钥。即使关闭观测采集，后端启动时也会校验观测库连接地址。

## 部署与监控

本地开发时，Vite 和 Node.js 后端分别监听 `3000` 和 `4111` 端口。Docker 部署时，[Caddy](../../docker/selfhost/Caddyfile)提供 Web 静态资源，并将业务 API 与复述 WebSocket 转发给后端。自托管使用 Compose 中的 PostgreSQL，云端部署连接外部 RDS。桌面端始终连接配置的服务地址。

- [快速开始](../../README.md#快速开始)介绍本地源码运行和 Docker 自托管。
- [云端部署指南](cloud-deployment.md)说明镜像构建、数据库迁移、发布和回退。
- [监控配置与验证指南](monitoring.md)说明如何独立启用 Mastra 观测、Web 和桌面端 RUM、后端 APM。

# Web 源码结构重构

日期 2026-12-18 · 状态为已确认 · 基线为 `574972c`

## 目标与范围

这次重构要让开发者能够独立修改知识库、知识文档和模型设置，无需了解聊天运行时。同时让登录状态切换、会话创建和消息渲染各有明确的代码入口。重构以保持现有用户行为为验收前提。

范围以 `apps/web/src` 为主，包含对应测试。仅在共享入口移动时同步更新 Vite 和 Electron 的引用。保持现有页面、Hash 路由、HTTP 接口、共享契约、存储键和数据库结构。继续使用 React Context、Hooks、TanStack Router 和 assistant-ui。此次不增加状态库、不重新设计界面、不改后端、不调整模型或知识文档生成策略。

## 现状与方案选择

当前最明显的耦合来自 `features/chat/conversations-provider.tsx`。登录会话已经创建了 `Scope`，根路由把它传给聊天 Provider，其他功能又通过聊天上下文取回它。以下五个文件从 `useConversations()` 中只读取 `scope`。

| 当前调用方（相对 apps/web/src）                    | 实际需要                                   |
| -------------------------------------------------- | ------------------------------------------ |
| `features/knowledge-base/knowledge-page.tsx`       | 列表查询和文档操作的用户范围               |
| `features/knowledge-base/document-page.tsx`        | 读取、编辑和保存文档时的身份及请求取消信号 |
| `features/knowledge-doc/knowledge-doc-context.tsx` | 生成任务和草稿计时器的生命周期             |
| `features/knowledge-doc/use-knowledge-doc-run.ts`  | 发起和跟踪当前用户的生成任务               |
| `features/settings/use-model-options.ts`           | 按当前工作区加载模型选项和默认配置         |

聊天模块本身需要模型选项和文档生成面板，因此与 `settings`、`knowledge-doc` 形成目录层面的双向依赖。知识库也因此必须挂载聊天上下文。根路由同时处理身份、导航、草稿和运行时挂载，进一步增加了隔离测试的成本。

| 方案                                           | 收益与代价                                                             |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| 只搬动文件                                     | 便于查找代码，保留了以上依赖和工作区生命周期问题                       |
| 保留功能模块，提取工作区上下文，分阶段拆分职责 | 直接解除反向依赖，允许每个阶段独立验证。需要同步迁移测试夹具和导入路径 |
| 重写全局状态管理                               | 需要重新定义会话、路由和请求取消的时序，变更范围超出当前问题           |

采用第二种方案。优先消除跨功能依赖，再按职责整理目录。文件长度只用于发现候选项，不设强制行数或文件数目标。

## 目标结构与依赖方向

下图中的箭头表示允许的源码依赖，省略了各层对基础库和共享契约的引用。

```mermaid
flowchart TD
  Routes["routes 页面入口"] --> Gate["app/workspace 应用协调"]
  Routes --> Pages["features 页面"]
  Gate --> Auth["auth"]
  Gate --> Chat["chat"]
  Gate --> Scope["共享 WorkspaceScope"]
  Pages --> Scope
  Chat --> Scope
  Chat --> Models["settings/models"]
  Chat --> Docs["knowledge-doc"]
  Models --> Scope
  Docs --> Scope
  KB["knowledge-base"] --> Scope
  Account["settings/account"] --> Auth
```

```text
apps/web/src/
├── app/
│   ├── app.tsx、router.tsx、app-shell.tsx、app-sidebar.tsx、offline-page.tsx
│   ├── providers/                 应用及已登录工作区的 Provider 组合
│   └── workspace/                 身份切换、导航、草稿交接
├── components/
│   ├── ui/、theme/、appearance/、markdown/
│   └── workspace/                 工作区布局、遮罩和共享 Scope 上下文
├── features/
│   ├── auth/                      会话状态、认证交互、游客首页
│   ├── chat/
│   │   ├── pages/                 聊天页、欢迎页
│   │   ├── components/            会话列表、历史分页、按钮等
│   │   ├── conversations/         会话状态、会话操作及 API
│   │   ├── runtime/               运行时注册、挂载、视图目标、消息传输
│   │   ├── messages/              消息处理、时间、操作、定位
│   │   ├── integrations/          聊天与知识文档的连接组件
│   │   └── assistant-ui/          聊天界面及适配组件
│   ├── knowledge-base/            已保存文档的查询、编辑与管理
│   ├── knowledge-doc/             从对话生成、预览和保存知识文档
│   └── settings/                  优先整理 account/ 和 models/
├── hooks/                         跨功能通用 Hooks
├── lib/                           无 React 依赖的请求、存储与配置
├── routes/                        文件路由、参数解析和页面选择
├── test/                          共享测试夹具
├── main.tsx、globals.css
└── routeTree.gen.ts               由路由工具生成
```

- `app` 组合功能模块，`routes` 声明路由。保留 `app/router.tsx` 加载生成路由树的入口，功能模块不得反向导入应用组装代码或具体路由文件。
- 允许聊天使用模型设置和文档生成能力，允许账号设置使用认证能力。知识库、文档生成和设置的生产代码不得导入聊天模块。新增跨功能协作优先通过明确的参数、回调或应用层组合完成。
- `components`、`hooks` 和 `lib` 不导入具体业务模块。通用 UI 放在 `components/ui`，业务专用 UI 随功能放置。测试跟随源码，跨页面测试可使用 `test/router.tsx`。无需为每个目录增加统一导出文件。

## 一、工作区与身份隔离（P0）

### 唯一的 Scope 来源

[Session](../../../apps/web/src/features/auth/session.ts) 继续负责创建、复用和释放 `Scope`。保留 `origin`、`userId`、`epoch`、`signal` 和 `onInvalid` 的含义。只有 Session 可以为工作区分配新世代或取消其请求。

在 `components/workspace/workspace-scope.tsx` 提供 `WorkspaceScopeProvider` 和 `useWorkspaceScope(): Scope`。Provider 接收已挂载工作区的原始 `scope` 引用，不复制对象、不新建 AbortController、不重复订阅身份状态。缺少 Provider 时严格 Hook 抛出可定位的错误。游客可访问的页面通过外层组件选择渲染分支，避免在游客树调用严格 Hook。

| 现有概念               | 职责                                       |
| ---------------------- | ------------------------------------------ |
| `useSession()`         | 登录状态、身份复核、退出                   |
| `useWorkspaceScope()`  | 当前已挂载用户的请求身份、取消和失效通知   |
| `useWorkspaceLayout()` | 侧栏、面板布局等界面状态                   |
| `useWorkspaceMasked()` | 重新验证期间隐藏通过 Portal 渲染的私有内容 |
| `useConversations()`   | 会话列表、当前会话、草稿、运行时和聊天操作 |

迁移上述五处调用方，以及聊天运行时、聊天路由等直接读取聊天上下文中 `scope` 的调用方。最终从 `ConversationsContextValue` 移除 `scope`，聊天 Provider 自身通过共享 Hook 获取它。纯函数和 API 仍显式接收 `Scope`。检查 `routes/index.tsx` 和 `app/app-shell.tsx` 中对聊天上下文的可选读取，仅判断工作区是否存在时使用工作区边界，保留实际依赖聊天操作的读取。

### 生命周期约束

| 状态变化                       | 必须保持的行为                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 首次校验、游客                 | 未确认身份前不挂载私有工作区，不加载会话、模型或文档。游客可访问的外观设置保持可用                                  |
| 首次验证成功                   | 以 Session 提供的 `scope.epoch` 为工作区子树的 key。只有登录态挂载工作区及聊天运行时                                |
| 同一用户重新验证、服务暂不可用 | 保留已挂载子树和未保存编辑。通过 `hidden`、`inert` 和 Portal 遮罩阻止查看或操作私有内容。验证恢复后继续使用同一实例 |
| 退出、身份失效或切换账号       | 旧 Scope 的请求和订阅失效，卸载旧工作区。迟到的响应、标题、流式片段和文档任务不能写入新用户状态                     |
| 桌面端离线、存储不可用         | 保留离线页面、重试和退出恢复路径，不能把故障误当作游客会话                                                          |

保留 `workspaceFetch` 的来源检查、`X-Expected-User-Id`、组合取消信号、401 和身份变化 409 的重新验证行为。禁止用普通请求绕开这些检查。

## 二、应用组装与认证（P1）

根路由保留 `createRootRoute` 注册，交给 `app/workspace/workspace-gate.tsx` 处理工作区显示、遮罩、重置和故障状态。将登录意图、受保护路径、回跳和焦点恢复归入 `use-auth-navigation.ts`。保留当前允许跳转的目标集合和公共路径规则。路由参数与已加载会话不匹配时继续隐藏旧内容并维持运行时挂载。

应用级主题、字号、Session 和 Router 的顺序不变。将登录后的组合集中到 `app/providers/workspace-providers.tsx`，下图仅展示需要保持的相对层级。

```text
SessionProvider → RouterProvider → WorkspaceGate → AuthContext
├── 游客、离线或重试界面及认证弹窗
└── 已挂载工作区（key = scope.epoch，支持遮罩）
    └── WorkspaceMask → WorkspaceScopeProvider → ConversationsProvider
        └── KnowledgeDocBridge → ChatRuntimeViewProvider
            ├── ChatRuntimeHost
            ├── DraftTransfer
            └── AppShell
```

将 `DraftTransfer` 移到 `app/workspace/draft-transfer.tsx`。游客输入保持在内存中，取消登录恢复焦点和草稿。登录后只有目标为 `/chat/new` 且目标运行时已就绪才转入草稿，最多一次，不自动发送或创建会话。保留原有欢迎建议跳过条件。

将 `AuthContext`、`AuthIntent` 和 `useAuth` 移到 `features/auth/auth-context.ts`，将 `PasswordField` 移到 `password-field.tsx`。登录弹窗和修改密码弹窗复用同一组件。保留暂停注册提示、返回登录、登录后复核身份和受保护深链接取消后的替换导航。

## 三、聊天模块（P1）

先移动文件及相邻测试，完成导入和 mock 路径调整后，再拆分内部逻辑。两类变更分别验证，便于回溯行为变化。

| 目标路径                | 现有文件或职责                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `pages/`、`components/` | 前者放 `chat-page`、`landing-page`。后者放 `assistant`、会话列表、新建按钮、历史分页和运行指示器                         |
| `conversations/`        | 会话 Provider、Context、分组和原 `chat/api.ts` 中的会话接口                                                              |
| `runtime/`              | `chat-runtime-host`、`chat-runtime-registry`、`chat-runtime-view-context`、`conversation-runtime-slot`、`chat-transport` |
| `messages/`             | `linear-thread`、`message-actions`、`message-rail`、`message-time`、`renderable-messages`                                |
| `integrations/`         | `knowledge-doc-bridge` 读取已加载的会话 ID，向文档功能传递 ID 和打开面板的回调。草稿传入空 ID                            |

### 会话状态的所有权

- `conversations-context.ts` 放置上下文、类型、读取 Hook 和草稿标识。Provider 负责组合各操作、维护单一状态来源和协调生命周期。
- `use-conversation-list` 管理列表加载和更新。标题预览、服务端标题和重命名都更新同一份列表。
- `use-conversation-navigation` 管理会话选择、历史加载、路由与上次位置恢复。区分 URL 想要访问的 ID 和已加载内容的 `loadedThreadId`，保留 ID 解码、访问失败回退及过期响应保护。
- `use-draft-conversation` 管理新对话、草稿模型选择和首次发送时的会话创建。按 `runtimeKey` 复用正在进行的创建请求，成功后替换 URL 和会话 ID，保持运行时实例，失败后允许重试。
- `use-conversation-actions` 管理删除、重命名、分支和模型更新。涉及运行中会话的操作继续经过统一的切换协调逻辑，保留停止、等待和超时处理。

运行时注册表继续管理运行实例、预留和释放，保持最多三个并发运行的限制。聊天传输仍发送最新消息、会话 ID 和必要的编辑信息。切换会话后后台回复继续归属原会话。禁止各 Hook 维护重复的活动会话 ID、列表或请求状态，避免在 Provider 内调用依赖该 Provider 的消费 Hook。

## 四、局部整理（P2）

- **聊天渲染**。先从 `thread.aui.tsx` 提取欢迎区与建议、输入及编辑框、用户消息和助手消息。保留 Thread 根组件及其上下文，子组件不回引根文件。验证滚动定位、编辑重发、流式渲染和停止生成。工具回退、文件与图片组件仅在存在明确职责边界时继续拆分。
- **设置**。将账号页与修改密码弹窗归入 `settings/account`，模型管理、添加模型和模型选项归入 `settings/models`。路由和设置布局保持不变。外观、会话、联网搜索暂保留单文件。保持已有模型缓存范围、失效通知和设置版本冲突处理。
- **公共能力**。将通用请求与工作区请求放在 `lib/http/`，工作区存储放在 `lib/storage/`。保留 `lib/workspace.ts` 作为无 React 依赖的 Scope 定义入口，`resolveServiceOrigin` 继续由 `lib/service-origin.mjs` 实现。迁移时检查 `apps/web/vite.config.ts`、`apps/desktop/electron/service.ts` 和桌面构建脚本，保持 Node.js 可直接加载的入口及类型声明。
- **文档功能**。保留知识库与文档生成两个独立模块。将 `knowledge-doc-exchange.tsx` 中可独立测试的展示部分逐步提取，任务订阅、取消和清理仍由现有上下文和 Hook 管理。

## 迁移顺序与验收

每个阶段结束后应能独立构建、测试和回退。先完成工作区隔离，再精简应用组装，然后整理聊天目录、拆分会话逻辑，最后按模块整理 P2。移动时同步更新别名、相对导入、测试 mock、示例和 README 中的有效路径。不手工修改 `routeTree.gen.ts`。历史设计文档保留当时的路径。

| 阶段              | 验收场景                                                                                                                     | 验证入口                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| P0 工作区         | 五个调用方可仅提供工作区范围和各自必要依赖进行测试，不再 mock 聊天 Provider。双向依赖消失，检查别名和相对导入                | 检查生产 import 图，运行知识库、文档、设置、工作区恢复测试                                                       |
| P1 应用与认证     | 访客输入、取消登录、登录恢复草稿、暂停注册、深链接、断网重试、同账号保留编辑、跨账号隔离                                     | `guest-flow`、`session`、`workspace-recovery` 与真实路由测试                                                     |
| P1 会话与运行时   | 首次发送只创建一次，创建失败可重试；快速切换无错位；第四个并发任务被限制；运行结束可再次发起；删除、分支、分页和文档面板正常 | `conversations-provider`、`chat-runtime-registry`、`chat-runtime-integration`、`chat-transport`、`workspace-run` |
| P2 界面与公共能力 | 模型选择、设置保存、消息编辑、滚动定位、文档生成与保存行为一致。Web 和桌面端都能解析服务地址                                 | 组件测试、Web 构建、桌面端测试与双端冒烟验证                                                                     |

以现有行为测试为基线，缺少关键场景时补充行为验证。测试随文件迁移，保留对真实路由树和工作区生命周期的覆盖，不以断言目录结构、组件名称或固定文案替代用户行为测试。

在仓库根目录执行以下检查。每阶段运行受影响的测试和类型检查，最终运行全量验证。

```bash
pnpm test:web
pnpm typecheck
pnpm test
pnpm --filter web build
git diff --check
```

双端冒烟脚本使用 macOS 打包流程，需在有图形会话的 Mac 上运行，准备好 Chromium、Electron 和 Docker，并确保 3101、3102 端口可用。使用 `pnpm db:test:up` 和 `pnpm --filter agent smoke:client`，不使用开发库或真实模型凭据。记录实际通过、未覆盖及受环境阻塞的场景。若出现跨账号数据残留、草稿重复发送、运行中会话丢失或桌面端无法启动，回退对应阶段并先恢复行为，再继续后续整理。

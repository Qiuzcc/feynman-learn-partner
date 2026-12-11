# Vite + TanStack Router + Hash History + src 业务分层设计

状态：已确认  
范围：`apps/web`  
关联应用：`apps/desktop`（只验收产物契约，不修改源码）、`apps/agent`（不修改）

## 1. 意图

当前 `apps/web` 已由 Next.js 迁移为 Vite SPA，但仍存在两类结构问题：

1. 路由集中声明在 `components/app/app-shell.tsx`，页面、应用外壳和 Provider 混在 `components/app`，路由结构与目录结构没有对应关系。
2. `components/chat` 同时包含应用布局、对话业务、知识文档生成业务；`lib/api.ts` 同时包含通用请求、会话 API 和 context API，模块边界主要依赖文件位置而不是实际职责。

本次改造采用 **Vite + TanStack Router + Hash History + src 业务分层**：

- 用 TanStack Router 官方文件路由表达 URL 与组件层级。
- 保留纯客户端 SPA 和 Hash History，不引入 SSR、TanStack Start 或新的服务端运行时。
- 将所有应用源码收敛到 `apps/web/src`。
- 按 `app / routes / features / components / lib` 划分组合层、路由层、业务层、共享 UI 和基础设施。
- 保持现有页面行为、URL、测试语义和桌面产物契约不变。

## 2. 现状与约束

### 2.1 当前路由

`components/app/app-shell.tsx` 当前同时承担：

- `HashRouter`。
- `ConversationsProvider`。
- 左侧会话栏与可调整分栏。
- 所有 `<Route>` 声明。
- 向每个页面重复传递 `sidebarCollapsed` 和 `onToggleSidebar`。

现有外部路由契约必须保留：

| 页面 | URL |
|---|---|
| 首屏解析 | `/#/` |
| 对话 | `/#/chat/<threadId>` |
| 知识库列表 | `/#/knowledge` |
| 知识库文档 | `/#/knowledge/<documentId>` |
| 设置 | `/#/settings` |
| 未匹配地址 | replace 到 `/#/` |

### 2.2 当前迁移面

生产代码中有 7 个文件直接引用 `react-router`，测试中有 9 个文件直接引用它，涉及：

- `HashRouter`、`Routes`、`Route`、`Navigate`。
- `MemoryRouter`。
- `Link`。
- `useNavigate`、`useLocation`、`useParams`。

主要风险集中在：

- `conversations-provider.tsx`：大量动态导航、replace、失败回退和草稿晋升。
- `app-shell.test.tsx`：覆盖会话切换、runtime 停止与等待、URL 回退、知识文档面板等关键行为，不能用更弱的 mock 替代。
- `knowledge-document-route.tsx`：依赖动态路由参数和编辑中的返回行为。

### 2.3 跨端约束

以下配置和契约不变：

- Vite `base: './'`。
- 构建输出 `apps/web/out`。
- `DESKTOP_BUILD=1` 与 `VITE_DESKTOP_BUILD` 的注入方式。
- dev/preview 使用 `127.0.0.1:3000` 和 `strictPort`。
- Electron 通过 `app://mastra-shell/index.html` 加载静态产物。
- desktop 只读取 `web/out`，不 import web 源码。
- web 继续通过 `window.__DESKTOP_CONFIG__` 或 `VITE_MASTRA_URL` 获取 Agent 地址。
- `apps/agent` 和 `apps/desktop` 原则上零改动。

## 3. 目标、非目标与反目标

### 3.1 目标

- 文件和目录直接表达路由结构。
- `src` 成为唯一应用源码根目录，`@` 指向 `src`。
- 路由文件保持薄，只负责路由声明、参数解析和组合。
- 业务组件、API、hooks 按领域归属到 `features`。
- 共享 UI 与业务组件分离，通用请求与业务 API 分离。
- 保留 Hash URL、浏览器前进后退、replace 和深链接行为。
- 保留会话 Provider 的生命周期以及 Assistant runtime 语义。
- 保留现有测试覆盖，并建立可复用的 TanStack Router 测试封装。
- `routeTree.gen.ts` 的生成、提交和格式化策略明确。

### 3.2 非目标

- 不引入 TanStack Start、SSR、SSG、Server Functions 或 React Server Components。
- 不把现有数据请求迁移为 route loader/action。
- 不引入 TanStack Query。
- 不实现 search-param schema、路由鉴权或新的页面功能。
- 首轮不启用 `autoCodeSplitting`，避免同时改变 chunk 和加载行为。
- 不做视觉 redesign，不调整现有布局尺寸和交互文案。
- 不重写 Assistant、知识文档工作流、知识库编辑逻辑。
- 不修改 Agent API 和 Electron 主进程。
- 不顺带清理与本次改造无关的未使用文件或历史文档。

### 3.3 反目标

即使构建通过，出现以下情况也视为改造失败：

- 为迁移路由而复制一套页面状态，导致 URL 与已加载会话不一致。
- 用简单快照或大量模块 mock 替换现有路由集成测试，造成行为覆盖下降。
- `components` 或 `lib` 反向依赖 `routes/app/features`。
- 同时保留两套生产 Router 或长期保留 React Router 兼容包装层。
- 改变桌面静态产物目录、资源路径或 Hash 地址形式。

## 4. 方案比较与选择

### 4.1 选中：Vite + TanStack Router

TanStack Router 官方提供：

- 文件路由和目录路由。
- Vite 插件及自动生成 route tree。
- `createHashHistory` 和 `createMemoryHistory`。
- 嵌套路由、根路由和 Outlet。
- 类型化路径、参数和导航。

它能在保留 Vite SPA 与桌面契约的前提下满足文件路由目标，因此选中。

### 4.2 备选：React Router + generouted

优点是保留现有 React Router API 的一部分，生产代码迁移量略小。

未选原因：文件路由依赖额外的第三方生成器，路由类型和嵌套布局能力不如 TanStack Router 的一体化方案，长期边界不够清晰。

### 4.3 备选：React Router Framework Mode + fs-routes

优点是使用 React Router 官方文件路由。

未选原因：官方 `fs-routes` 属于 Framework Mode，需要改变应用入口和构建方式；当前桌面端依赖 Hash History，迁移会扩大到桌面 history、静态资源和产物目录，超出本次目标。

## 5. 总体架构

组合关系：

```text
main.tsx
└── app/app.tsx
    ├── ThemeProvider
    └── RouterProvider（Hash History）
        └── routes/__root.tsx
            └── ConversationsProvider
                └── AppShell
                    ├── ThreadSidebar
                    └── WorkspaceLayoutContext.Provider
                        └── Outlet
                            └── 当前 routes/* 页面
                                └── features/* 业务页面
```

模块职责：

| 层级 | 职责 | 禁止事项 |
|---|---|---|
| `app` | 应用启动、Router 实例、全局 Provider、持久 AppShell | 不写具体知识库或知识文档业务 |
| `routes` | 文件路由、参数解析、重定向、路由到 feature 的组装 | 不直接发 API，不保存复杂业务状态 |
| `features` | 领域页面、业务组件、领域 hooks、API、类型和纯函数 | 不 import `app` 或 `routes` |
| `components` | 跨领域共享 UI、主题、workspace 部件、Markdown 编辑器 | 不 import `features/app/routes` |
| `lib` | 请求、配置、身份、通用工具 | 不依赖 React、Router 或上层模块 |
| `test` | 测试 setup、Router 测试工具和共享测试类型 | 不被生产模块引用 |

允许的特例：

- `routes/__root.tsx` 可以组合 `app/app-shell.tsx` 和 `features/chat/conversations-provider.tsx`。
- `app/app-shell.tsx` 可以使用 `features/chat/thread-sidebar.tsx`，因为会话栏是全局外壳的一部分。
- `features/chat` 可以单向使用 `features/knowledge-doc` 的公开模块；反向依赖禁止。
- 路由文件可以读取 `components/workspace/workspace-context.tsx`，再把值作为 props 传给 feature 页面，避免 feature 依赖组合层。

## 6. 目标目录

```text
apps/web/
├── index.html
├── components.json
├── eslint.config.mjs
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
└── src/
    ├── main.tsx
    ├── globals.css
    ├── routeTree.gen.ts
    │
    ├── app/
    │   ├── app.tsx
    │   ├── app.test.tsx
    │   ├── app-shell.tsx
    │   └── router.tsx
    │
    ├── routes/
    │   ├── __root.tsx
    │   ├── index.tsx
    │   ├── chat/
    │   │   └── $threadId.tsx
    │   ├── knowledge/
    │   │   ├── index.tsx
    │   │   └── $documentId.tsx
    │   ├── settings/
    │   │   └── index.tsx
    │   └── $.tsx
    │
    ├── features/
    │   ├── chat/
    │   │   ├── landing-page.tsx
    │   │   ├── chat-page.tsx
    │   │   ├── conversations-provider.tsx
    │   │   ├── assistant.tsx
    │   │   ├── thread-sidebar.tsx
    │   │   ├── history-paging.tsx
    │   │   ├── conversation-groups.ts
    │   │   ├── chat-transport.ts
    │   │   ├── renderable-messages.ts
    │   │   ├── api.ts
    │   │   └── assistant-ui/
    │   ├── knowledge-base/
    │   │   ├── knowledge-page.tsx
    │   │   ├── document-page.tsx
    │   │   ├── document-list.tsx
    │   │   ├── document-editor.tsx
    │   │   ├── confirm-dialog.tsx
    │   │   └── api.ts
    │   └── knowledge-doc/
    │       ├── knowledge-doc-context.tsx
    │       ├── knowledge-doc-exchange.tsx
    │       ├── knowledge-doc-panel.tsx
    │       ├── use-knowledge-doc-run.ts
    │       ├── knowledge-doc-preview.ts
    │       ├── knowledge-doc-steps.ts
    │       └── api.ts
    │
    ├── components/
    │   ├── ui/
    │   ├── theme/
    │   ├── markdown/
    │   │   └── markdown-editor.tsx
    │   └── workspace/
    │       ├── workspace-context.tsx
    │       ├── chat-header.tsx
    │       ├── panel-toggle.tsx
    │       ├── workspace-separator.tsx
    │       ├── workspace-layout-storage.ts
    │       └── placeholder.tsx
    │
    ├── hooks/
    ├── lib/
    │   ├── request.ts
    │   ├── config.ts
    │   ├── identity.ts
    │   └── utils.ts
    │
    └── test/
        ├── setup.ts
        └── router.tsx
```

说明：

- 测试文件继续与对应源文件就近放置，目录树未逐个展开；`routes` 例外，路由测试放在 `app` 或 `test`，避免被生成器扫描。
- `hooks` 只保留真正跨领域复用的 hooks；单用途 hooks 跟随调用方归入 feature。若没有跨领域 hooks，则不保留空目录。
- `components/workspace` 是跨页面共享的布局部件，不要求它成为无业务含义的设计系统。
- `ChatHeader` 的名称首轮保留，避免把文件移动和符号重命名混在同一改造中；后续可单独评估改为 `PageHeader`。

## 7. 路由设计

| 文件 | TanStack 路由 ID | 外部 URL | 渲染内容 |
|---|---|---|---|
| `routes/__root.tsx` | `__root` | 所有地址 | ConversationsProvider + AppShell + Outlet |
| `routes/index.tsx` | `/` | `/#/` | `features/chat/landing-page.tsx` |
| `routes/chat/$threadId.tsx` | `/chat/$threadId` | `/#/chat/<threadId>` | `features/chat/chat-page.tsx` |
| `routes/knowledge/index.tsx` | `/knowledge/` | `/#/knowledge` | `features/knowledge-base/knowledge-page.tsx` |
| `routes/knowledge/$documentId.tsx` | `/knowledge/$documentId` | `/#/knowledge/<documentId>` | `features/knowledge-base/document-page.tsx` |
| `routes/settings/index.tsx` | `/settings/` | `/#/settings` | 共享 Placeholder 的设置组合 |
| `routes/$.tsx` | `/$` | 其它地址 | `beforeLoad` 中 redirect 到 `/`，使用 replace |

规则：

- 不增加 `/knowledge` 父布局 route，因此列表和文档页仍然替换整个右侧内容区，不会同时渲染。
- `__root.tsx` 是唯一全局布局，所有页面共享会话 Provider 和 AppShell。
- 动态参数在路由文件中通过对应的 `Route.useParams()` 获取，再作为普通 prop 传给 feature 页面。
- `KnowledgeDocumentPage` 不再自行调用无路由上下文的通用 `useParams()`。
- `ChatPage` 继续从 `ConversationsProvider` 获取 `loadedThreadId`，不新增第二份 thread 状态。
- 未匹配路由在 `beforeLoad` 中重定向，避免先渲染无效页面再跳转。

## 8. 启动、Provider 与布局状态

### 8.1 Router 实例

`app/router.tsx` 负责：

- 导入生成的 `routeTree`。
- 创建一次 `createHashHistory()`。
- 创建模块级 `createRouter({ routeTree, history })`。
- 注册 TanStack Router 的 router 类型。

Router 不放入 React state，不在渲染过程中重复创建。

`app/app.tsx` 负责 `ThemeProvider + RouterProvider`。`main.tsx` 保持字体、全局 CSS、`#root` 检查和当前不启用 StrictMode 的决定不变。

### 8.2 Provider 位置

`ConversationsProvider` 使用 `useNavigate/useLocation`，必须位于 `RouterProvider` 内，因此放在 `routes/__root.tsx`，不能移到 `app/app.tsx` 的 RouterProvider 外层。

它在所有页面之上持续挂载，以下语义保持不变：

- 首屏选择最近会话或创建草稿会话。
- URL 表达目标会话，`loadedThreadId` 表达已加载内容。
- 生成中切换会话前 stop-and-settle。
- 切换失败时 replace 回已加载会话。
- 草稿首次发送后晋升为正式会话。
- 知识库和设置页只使用会话列表，不加载聊天消息。

### 8.3 Workspace UI Context

`components/workspace/workspace-context.tsx` 定义普通 React Context：

- `sidebarCollapsed: boolean`。
- `onToggleSidebar: () => void`。
- `useWorkspaceLayout()` 在缺少 Provider 时抛出明确错误。

AppShell 在右侧 Outlet 外提供该 Context。路由文件读取它并传给 feature 页面，现有页面 props 结构尽量保留。

不使用 TanStack route context 传递这些值，因为它们是实时 UI 状态，不是导航期间计算的 route data。

### 8.4 AppShell 精简

AppShell 删除：

- `HashRouter`。
- 集中式 `Routes/Route/Navigate`。
- 逐页传递的 AssistantComponent。
- 仅为旧 Next SSR 入口保留的 mounted guard。

AppShell 保留：

- 会话侧栏。
- 分栏尺寸、折叠和持久化。
- `WorkspaceLayoutContext.Provider`。
- 右侧 `Outlet`。

Vite 是纯客户端入口，移除旧 mounted guard 不改变当前首帧行为。

## 9. 业务文件归属

| 当前位置 | 目标位置 | 说明 |
|---|---|---|
| `components/app/app-shell.tsx` | `app/app-shell.tsx` + `routes/*` | 布局与路由声明分离 |
| `components/app/conversations-provider.tsx` | `features/chat/conversations-provider.tsx` | 会话领域状态 |
| `components/app/chat-route.tsx` | `features/chat/chat-page.tsx` | 页面逻辑，路由文件只做组装 |
| `components/app/knowledge-route.tsx` | `features/knowledge-base/knowledge-page.tsx` | 知识库列表页 |
| `components/app/knowledge-document-route.tsx` | `features/knowledge-base/document-page.tsx` | 文档详情页，documentId 改为显式 prop |
| `components/app/placeholder.tsx` | `components/workspace/placeholder.tsx` | 跨页面共享占位布局 |
| `components/app/settings-placeholder.tsx` | 合并到 `routes/settings/index.tsx` | 仅保留简单路由组合，不新建 settings feature |
| `components/chat/assistant*` | `features/chat/` | 对话运行时组合 |
| `components/chat/thread-sidebar.tsx` | `features/chat/thread-sidebar.tsx` | 会话领域组件，由 AppShell 使用 |
| `components/chat/history-paging.tsx` | `features/chat/` | 历史分页 |
| `components/chat/conversation-groups.ts` | `features/chat/` | 会话分组纯函数 |
| `components/chat/knowledge-doc-*` | `features/knowledge-doc/` | 知识文档生成领域 |
| `components/chat/use-knowledge-doc-run.ts` | `features/knowledge-doc/` | 知识文档 run hook |
| `components/chat/chat-header.tsx` | `components/workspace/chat-header.tsx` | 多页面共享列头 |
| `components/chat/panel-toggle.tsx` | `components/workspace/` | 布局部件 |
| `components/chat/workspace-*` | `components/workspace/` | 分栏与持久化 |
| `components/knowledge/*` | `features/knowledge-base/` | 知识库业务组件 |
| `components/knowledge-doc/markdown-editor.tsx` | `components/markdown/` | 被两个领域共享，上移 |
| `components/assistant-ui/*` | `features/chat/assistant-ui/` | 依赖聊天分页，属于聊天适配层 |
| `components/theme/*` | `components/theme/` | 共享主题能力 |
| `components/ui/*` | `components/ui/` | 基础 UI |
| `lib/api.ts` | `lib/request.ts` + `features/chat/api.ts` | 通用请求与会话/context API 分离 |
| `lib/chat-transport.ts` | `features/chat/chat-transport.ts` | 聊天传输 |
| `lib/renderable-messages.ts` | `features/chat/renderable-messages.ts` | 聊天消息纯函数 |
| `lib/knowledge-base-api.ts` | `features/knowledge-base/api.ts` | 知识库 API |
| `lib/knowledge-doc-api.ts` | `features/knowledge-doc/api.ts` | 知识文档 API |
| `lib/knowledge-doc-preview.ts` | `features/knowledge-doc/` | 领域纯函数 |
| `lib/knowledge-doc-steps.ts` | `features/knowledge-doc/` | 领域纯函数 |
| `lib/config.ts`、`identity.ts`、`utils.ts` | `lib/` | 保持基础设施层 |

`lib/request.ts` 保留当前状态码、错误体长度、204 和非法 JSON 行为。首轮只做机械提取，不顺手重命名错误类型或改变 API 返回结构。

## 10. 导航 API 迁移约定

| 场景 | 新约定 |
|---|---|
| 静态导航 | `navigate({ to: '/knowledge' })` |
| replace | `navigate({ to: '/', replace: true })` |
| 对话动态导航 | `to: '/chat/$threadId'` + `params: { threadId }` |
| 文档动态导航 | `to: '/knowledge/$documentId'` + `params: { documentId }` |
| 动态 Link | `Link` 使用同样的 `to + params` 形式 |
| 读取 pathname | 使用 TanStack location，保留现有 pathname 比较 |
| 浏览器后退测试 | 使用 router history 的 back，而不是 `navigate(-1)` |
| 路由参数 | 在具体路由模块通过 `Route.useParams()` 获取 |

注意：

- 迁移动态导航时移除手动 `encodeURIComponent`，由 Router 对 params 编码，避免双重编码。
- `ConversationsProvider` 首轮继续通过 pathname 和现有 `parseChatThreadId` 解析目标会话，不同时改写状态机。
- 保持当前“已在目标 URL 时不重复 push”的判断。
- 所有 replace 调用逐一核对，尤其是失败回退、删除会话和草稿晋升。
- 不为了少改调用点而自建 React Router 风格的 navigate 兼容层。

## 11. 构建与配置设计

### 11.1 依赖

新增：

- 生产依赖：`@tanstack/react-router`。
- 开发依赖：`@tanstack/router-plugin`。

全部 import 和测试迁移完成后删除：

- `react-router`。

不新增 TanStack Start、Router DevTools、Query 或 Node adapter。

### 11.2 Vite

`vite.config.ts` 增加 `tanstackRouter({ target: 'react' })`，放在 `@vitejs/plugin-react` 之前。

首轮不设置 `autoCodeSplitting: true`。其它配置保持原样：

- `base`。
- `envDir`。
- Tailwind 插件。
- server/preview。
- `build.outDir = 'out'`。
- desktop define。

### 11.3 生成文件

采用默认路径：

- 路由目录：`src/routes`。
- 生成文件：`src/routeTree.gen.ts`。
- 非路由同目录文件前缀：`-`。
- 路由集成测试放在 `app` 或 `test`，不在 `routes` 内放置 `*.test.*`；确需同目录的辅助文件必须使用 `-` 前缀。

`routeTree.gen.ts` 按官方建议提交到 git，作为运行时源码的一部分：

- 不加入 `.gitignore`。
- 加入 ESLint 全局忽略。
- 加入 Prettier 忽略。
- 不手工编辑。
- 路由文件变化后，通过 dev 或 build 重新生成，并在同一个 commit 中提交生成结果。
- clean checkout 下 test/typecheck 不依赖先启动 dev server。

### 11.4 src 与别名

- `index.html` 的入口改为 `/src/main.tsx`，同步更新主题注释中的源码路径。
- Vite 和 Vitest 的 `@` 都指向 `apps/web/src`。
- `tsconfig.json` 的 `@/*` 指向 `./src/*`。
- `vitest.setup.ts` 移到 `src/test/setup.ts`，更新 `setupFiles`。
- `components.json` 的 CSS 路径改为 `src/globals.css`。
- `@/components`、`@/lib`、`@/hooks` 等别名形式保留，减少 import churn。

Vitest 继续保留独立配置，不为了复用 Vite 配置而改变 `IS_DESKTOP` 的测试语义。已提交的 route tree 使测试不需要启动 Vite 文件路由插件。

## 12. 测试设计

### 12.1 统一测试 Router

在 `src/test/router.tsx` 提供两类辅助能力：

1. **真实 route tree**：用于 AppShell、Provider 和路由集成测试，使用实际 `routeTree` + 新的 `createMemoryHistory({ initialEntries })`。
2. **最小 route tree**：用于 Link、侧栏等隔离组件测试，只声明测试所需根路由和探针页面。

约束：

- 每个测试创建独立 Router 和 Memory History，不复用生产 Router 单例。
- 测试通过 `RouterProvider` 渲染，不再渲染 `MemoryRouter`。
- 初始导航和异步加载由 helper 统一处理，调用方继续使用 Testing Library 的 `findBy/waitFor` 观察 UI。
- helper 不 mock 业务 API，不改变现有 mock 的边界。

### 12.2 页面与集成测试

- `ChatPage` 保留可选 `AssistantComponent` 作为组件组合入口，便于页面单元测试。
- 生产路由文件不传该 prop，仍默认使用真实 Assistant。
- AppShell 全量集成测试通过 mock `features/chat/assistant` 注入 FakeAssistant，不把测试专用组件类型塞入 AppShell 或 root route。
- `app-shell.test.tsx` 使用真实 route tree，保留现有 URL、runtime、知识文档面板和失败回退断言。
- `conversations-provider.test.tsx` 使用带探针的最小路由树，继续覆盖外部导航、浏览器后退、replace 和草稿流程。
- `KnowledgeDocumentPage` 单元测试直接传 `documentId`；路由参数解析由真实 route tree 测试补足。
- 现有通过 `settleTimeoutMs` 缩短等待的 AppShell 集成用例改用 fake timers 推进默认超时，并为用户事件配置相应的 timer 推进方式；不为生产 root route 增加测试专用 props。

### 12.3 必须保留或补充的行为用例

- `/` 有会话、无会话、首屏失败三种路径。
- 直接访问 `/chat/new`、正式 threadId 和不存在的 threadId。
- 新建草稿、首次发送晋升正式 ID。
- 生成中切换、后退、删除时的 stop-and-settle 顺序。
- 切换失败后的 URL replace 和内容保持。
- 知识库列表、文档详情、设置页、未知地址重定向。
- 文档编辑中返回、保存后返回、放弃修改。
- 动态 documentId/threadId 的编码与解码，不发生双重编码。
- 从聊天页进入知识库再返回时，Provider 和侧栏状态不重建。
- 所有页面的侧栏折叠按钮仍可用。
- Hash History 下前进、后退、replace 不产生多余历史项。

## 13. 分阶段迁移与提交边界

Task 1～3 每个阶段完成后必须保持测试和构建可用，并各自独立 commit，避免把全部改动压成一次提交。Task 4 是验收阶段，没有代码变化时不制造空 commit；若产生修复，按缺陷独立提交。

### Task 1：引入 src 并平移现有源码

- 将 `main.tsx`、`app.tsx`、`globals.css`、`components`、`hooks`、`lib`、测试 setup 平移到 `src`。
- 更新入口、别名、Vitest 和 shadcn 配置。
- 暂不改路由库和内部业务边界。
- 使用 `git mv` 保留历史。

### Task 2：按业务领域重新归属模块

- 建立 `features/chat`、`features/knowledge-base`、`features/knowledge-doc`。
- 分离 workspace、Markdown、assistant-ui。
- 提取 `lib/request.ts`，业务 API 归入 feature。
- 只移动文件、调整 import 和必要的页面命名，不改变行为。

### Task 3：迁移 TanStack Router 和文件路由

- 添加依赖与 Vite 插件。
- 建立 Router、Hash History、根路由和全部页面路由。
- AppShell 改用 Outlet 和 Workspace UI Context。
- 迁移全部生产导航 API、动态 Link 和 params。
- 迁移测试 Router 与所有相关测试。
- 生成并提交 `routeTree.gen.ts`。
- 删除 `react-router` 依赖，不保留双 Router 兼容期。

### Task 4：跨端验收与收尾

- 运行完整验证链。
- 构建 Web 和 desktop 静态产物。
- 验证 Electron Hash 深链接、刷新、资源加载和 Agent 请求。
- 若发现路由迁移缺陷，先补回归测试再修复；不为通过验证改变桌面契约。

## 14. 验收标准

### 14.1 结构验收

- 除构建配置、`index.html` 等应用根文件外，应用源码全部位于 `apps/web/src`。
- `@` 在 TypeScript、Vite、Vitest 中一致指向 `src`。
- 路由结构与本设计第 7 节一致。
- `components/app` 不再存在，页面不再与共享组件混放。
- 生产代码和测试均无 `react-router` import，依赖已移除。
- `routeTree.gen.ts` 已生成并提交，未被手工修改。
- `apps/agent` 和 `apps/desktop` 无功能性 diff。

### 14.2 命令验收

至少执行并记录：

```text
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
pnpm --filter web build:desktop
pnpm test
pnpm typecheck
```

格式化只检查本次触碰的源码；生成文件按第 11.3 节排除，不顺带格式化历史文档。

### 14.3 运行验收

Web：

- 所有现有 URL 可直达、刷新和前进后退。
- 会话、知识库、文档和设置行为与迁移前一致。
- 无路由相关 console error、未处理 Promise rejection 或重复导航循环。

Desktop：

- `apps/web/out/index.html` 存在，资源仍使用相对路径。
- `app://mastra-shell/index.html#/chat/<id>`、`#/knowledge`、`#/knowledge/<id>`、`#/settings` 可用。
- 刷新深链接不会 404。
- `window.__DESKTOP_CONFIG__` 注入和 Agent HTTP 请求保持正常。
- desktop 资源打包脚本无需修改。

## 15. 风险与处理

| 风险 | 处理 |
|---|---|
| 动态参数被双重编码 | 统一使用 `to + params`，删除手动编码，增加特殊 ID 用例 |
| Provider 放到 Router 外导致 hook 报错 | 固定在 `__root.tsx`，由启动层级测试覆盖 |
| MemoryRouter 替换后测试语义变弱 | 集成测试使用真实 route tree，保留原断言，不只测试 helper |
| routeTree 未更新导致 clean checkout 失败 | 提交生成文件，路由与生成结果同 commit，最终执行 clean 验证 |
| 自动代码分割引入额外加载时序 | 首轮关闭，后续独立评估 |
| replace/back 语义差异产生历史循环 | 保留原行为测试，增加 Hash History 前进后退验收 |
| 业务分层形成循环依赖 | feature 不读取组合层 Context；路由文件读取后通过 props 下传 |
| AppShell 集成测试改造成本过高 | 只替换 Router 外壳和 Assistant mock 入口，不重写业务场景 |
| 平移与路由迁移互相污染 diff | src 平移、业务分层、路由迁移分三个独立 commit |

## 16. 实现者可决定的细节

以下事项不改变设计，可由实现者按现有代码风格处理：

- 测试 helper 的具体函数签名。
- feature 内是否增加少量 `components/hooks` 子目录；文件较少时优先平铺。
- Context value 的 memo 写法和测试探针结构。
- TanStack Router 依赖的兼容版本，以本次 lockfile 和实机验证为准。
- 路由模块中组件函数的局部命名。

以下事项不属于实现者自由决策：

- 改 Hash 为 Browser History。
- 启用 SSR、TanStack Start 或自动代码分割。
- 改桌面输出目录或资源协议。
- 把数据获取改为 loader/action。
- 保留两个路由库长期共存。
- 为通过测试而删除或弱化现有行为断言。

## 17. 设计确认后的下一步

本设计确认后，再编写逐文件实施计划。实施遵循 Inline Execution，不使用 worktree 或 subagent-driven-development；每个有代码变更的 Task 独立验证并提交一次。

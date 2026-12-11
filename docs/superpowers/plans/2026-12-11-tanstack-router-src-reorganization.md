# Vite + TanStack Router + Hash History + src 业务分层 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task（本项目规则指定 Inline Execution，不使用 subagent-driven-development / worktree）。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 apps/web 收敛到 src 分层，路由从 react-router 迁移到 TanStack Router 文件路由，同时保持 Hash URL、行为、测试与桌面产物契约不变。

**Architecture:** Vite 8 纯客户端 SPA；`createHashHistory + createRouter + RouterProvider`；`src/routes` 文件路由，`__root.tsx` 承载 `ConversationsProvider + AppShell`；右侧 Outlet 通过普通 React Context 传递侧栏状态，路由文件只做组装。先做 src 平移与业务分层，再原子迁移路由库。

**Tech Stack:** Vite 8、React 19、TypeScript、Vitest、Testing Library、TanStack Router（`@tanstack/react-router` + `@tanstack/router-plugin`）、react-resizable-panels、assistant-ui。

**Spec:** `docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md`

## Global Constraints

- 只改 `apps/web` 与根级配置文件；`apps/agent`、`apps/desktop` 保持零功能性 diff。
- 保留 Hash URL 契约：`/#/`、`/#/chat/<threadId>`、`/#/knowledge`、`/#/knowledge/<documentId>`、`/#/settings`，未知地址 replace 到 `/#/`。
- 保留 Vite `base: './'`、`build.outDir: 'out'`、`127.0.0.1:3000` strictPort、`DESKTOP_BUILD` define。
- 不引入 TanStack Start、SSR、TanStack Query、loader/action 数据加载、autoCodeSplitting。
- `routeTree.gen.ts` 提交进 git，加入 ESLint 全局忽略与根 `.prettierignore`，不手工编辑。
- 不保留 react-router 兼容层；全部生产与测试代码迁移完成后删除 `react-router` 依赖。
- 依赖方向：features 不 import app/routes；components/lib 不 import 上层；features/chat 可单向使用 features/knowledge-doc。
- 每个有代码变更的 Task 独立验证（`pnpm --filter web test` + `typecheck` + `lint`）并单独 commit；Task 4 无代码变化时不制造空 commit。
- 文件移动一律使用 `git mv` 保留历史。
- 提交前校验顺序：prettier 定向 check（仅本次触碰的源码）→ typecheck → test → lint。

## Review Focus

1. **编码后的深链接**：`documentId`/`threadId` 含空格、中文或 `%` 时，hash 直达不得双重编码或解码丢失。
2. **历史栈不膨胀**：replace 语义（失败回退、删除会话、草稿晋升）不得产生多余历史项；后退一次应回到上一个真实页面。
3. **跨页状态保持**：从聊天进入知识库再返回，Provider 与侧栏不重建，Assistant runtime 语义不变。
4. **未知地址**：任何未匹配 hash 立即 replace 到 `/`，不闪无效页面、不形成循环。
5. **干净 checkout**：不启动 dev server 时 `test` 与 `typecheck` 可用（routeTree.gen.ts 已提交且最新）。

以上五项分别由 Task 3 的回归用例和 Task 4 的运行验收覆盖。

## File Structure

- `src/app/router.tsx`：Hash History Router 实例与类型注册，唯一路由入口。
- `src/app/app.tsx`：ThemeProvider + RouterProvider。
- `src/app/app-shell.tsx`：会话侧栏 + 分栏 + WorkspaceLayoutProvider + Outlet，不含任何路由声明。
- `src/routes/__root.tsx`：ConversationsProvider + AppShell 全局布局。
- `src/routes/{index,chat/$threadId,knowledge/index,knowledge/$documentId,settings/index,$}.tsx`：薄路由组装。
- `src/features/chat/`：会话领域（provider、页面、Assistant、侧栏、历史分页、API、传输）。
- `src/features/knowledge-base/`：知识库列表/编辑领域。
- `src/features/knowledge-doc/`：知识文档生成领域。
- `src/components/workspace/`：跨页面布局部件与 workspace-context。
- `src/components/{ui,theme,markdown}/`：共享 UI、主题、Markdown 编辑器。
- `src/lib/{request,config,identity,utils}.ts`：基础设施。
- `src/test/{setup.ts,router.tsx}`：测试 setup 与 Router 测试工具。
- `src/routeTree.gen.ts`：生成文件，提交。

---

### Task 0: 记录设计产物

**Files:**
- Create: `docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md`
- Create: `docs/superpowers/plans/2026-12-11-tanstack-router-src-reorganization.md`

**Interfaces:**
- Produces: 无。

- [x] **Step 1: 核对设计文档状态**

Read `docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md`，确认首行标题下状态为 `已确认`。

- [x] **Step 2: 提交设计文档与计划**

```bash
git add docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md docs/superpowers/plans/2026-12-11-tanstack-router-src-reorganization.md
git commit -m "docs(web): add TanStack Router reorganization design and plan"
```

Expected: `git status --short` 干净。

---

### Task 1: 引入 src 并平移现有源码

**Files:**
- Move: `apps/web/main.tsx` → `apps/web/src/main.tsx`
- Move: `apps/web/app.tsx` → `apps/web/src/app.tsx`
- Move: `apps/web/app.test.tsx` → `apps/web/src/app.test.tsx`
- Move: `apps/web/globals.css` → `apps/web/src/globals.css`
- Move: `apps/web/vitest.setup.ts` → `apps/web/src/test/setup.ts`
- Move: `apps/web/components/` → `apps/web/src/components/`（整目录，含全部测试）
- Move: `apps/web/lib/` → `apps/web/src/lib/`
- Move: `apps/web/hooks/` → `apps/web/src/hooks/`
- Modify: `apps/web/index.html`、`apps/web/tsconfig.json`、`apps/web/vite.config.ts`、`apps/web/vitest.config.ts`、`apps/web/components.json`

**Interfaces:**
- Consumes: 无。
- Produces: `@` 别名在 TypeScript、Vite、Vitest 中均指向 `apps/web/src`；入口为 `/src/main.tsx`；测试 setup 为 `src/test/setup.ts`。目录相对导入保持不变，因此 Task 1 不需要改任何源码 import。

- [x] **Step 1: 平移文件**

```bash
cd apps/web
mkdir -p src/test
git mv main.tsx src/main.tsx
git mv app.tsx src/app.tsx
git mv app.test.tsx src/app.test.tsx
git mv globals.css src/globals.css
git mv vitest.setup.ts src/test/setup.ts
git mv components src/components
git mv lib src/lib
git mv hooks src/hooks
```

- [x] **Step 2: 更新入口与配置**

- `index.html`：`<script type="module" src="/main.tsx">` 改为 `/src/main.tsx`；主题注释中 `components/theme/theme-provider.tsx` 改为 `src/components/theme/theme-provider.tsx`。
- `tsconfig.json`：`"paths": { "@/*": ["./src/*"] }`。
- `vite.config.ts`：alias `'@'` 指向 `./src`（`fileURLToPath(new URL('./src', import.meta.url))`）。
- `vitest.config.ts`：alias `'@'` 指向 `./src`；`setupFiles` 改为 `['./src/test/setup.ts']`；同步两处 alias 的注释。
- `components.json`：`"css": "src/globals.css"`。

- [x] **Step 3: 验证**

```bash
pnpm exec prettier --check "apps/web/src/**/*.{ts,tsx}" "apps/web/*.{ts,tsx,mjs,json}" "apps/web/index.html"
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
```

Expected: Prettier 对本次触碰文件 0 差异；test 全绿、typecheck 0 错误、lint 0 errors / 存量 warning 不变。

- [x] **Step 4: 检查残留**

```bash
git status --short
```

Expected: 只有 Step 1/2 涉及的 rename 与配置修改，不存在新建的 `apps/web` 根级 `*.tsx`（根配置除外）。

- [x] **Step 5: Commit**

```bash
git add apps/web
git commit -m "refactor(web): move application source under src"
```

---

### Task 2: 按业务领域重新归属模块

**Files:**
- Move: `src/components/app/app-shell.tsx` → `src/app/app-shell.tsx`；同名测试 → `src/app/app-shell.test.tsx`
- Move: `src/app.tsx` → `src/app/app.tsx`；`src/app.test.tsx` → `src/app/app.test.tsx`
- Move: `src/components/app/chat-route.tsx` → `src/features/chat/chat-page.tsx`；测试同名
- Move: `src/components/app/knowledge-route.tsx` → `src/features/knowledge-base/knowledge-page.tsx`；测试同名
- Move: `src/components/app/knowledge-document-route.tsx` → `src/features/knowledge-base/document-page.tsx`；测试同名
- Move: `src/components/app/placeholder.tsx` → `src/components/workspace/placeholder.tsx`；`placeholders.test.tsx` 同行
- Move: `src/components/app/settings-placeholder.tsx` → `src/routes/settings/-settings-placeholder.tsx`（`-` 前缀保证 Task 3 不被生成器收录）
- Move: `src/components/app/conversations-provider.tsx` → `src/features/chat/conversations-provider.tsx`；测试同名
- Move: `src/components/chat/{assistant,assistant.test,assistant.slash.test,history-paging,history-paging.test,conversation-groups,conversation-groups.test,thread-sidebar,thread-sidebar.test}.tsx` → `src/features/chat/`
- Move: `src/components/chat/{knowledge-doc-context,knowledge-doc-exchange,knowledge-doc-panel,use-knowledge-doc-run}.ts(x)` 及同名测试 → `src/features/knowledge-doc/`
- Move: `src/components/chat/{chat-header,panel-toggle,workspace-separator,workspace-layout-storage}.tsx` 及同名测试 → `src/components/workspace/`
- Move: `src/components/knowledge/*` 及测试 → `src/features/knowledge-base/`
- Move: `src/components/knowledge-doc/markdown-editor.tsx` 及测试 → `src/components/markdown/markdown-editor.tsx`
- Move: `src/components/assistant-ui/` → `src/features/chat/assistant-ui/`
- Move: `src/lib/chat-transport.ts`、`src/lib/renderable-messages.ts` 及测试 → `src/features/chat/`
- Move: `src/lib/knowledge-base-api.ts` 及测试 → `src/features/knowledge-base/api.ts`
- Move: `src/lib/knowledge-doc-{api,preview,steps}.ts` 及测试 → `src/features/knowledge-doc/`
- Move: `src/lib/api.ts` → `src/features/chat/api.ts`，再机械提取通用部分到 `src/lib/request.ts`
- Create: `src/lib/request.ts`（`request`、`ConversationApiError` 保持原实现与错误名，不重命名）
- Modify: 全部受影响 import、`src/app/app-shell.tsx` 内页面 import 路径、`src/app.test.tsx` 的 mock 路径
- Test: 各移动测试文件就近跟随；`src/features/chat/api.test.ts` 保持会话/context 用例，`request` 由既有用例间接覆盖

**Interfaces:**
- Consumes: Task 1 的 `@` 别名与 `src` 目录。
- Produces:
  - `features/chat/chat-page`：`export function ChatPage(props: ChatPageProps)`；`ChatPageProps = { AssistantComponent?: ComponentType<AssistantProps>; sidebarCollapsed: boolean; onToggleSidebar: () => void }`。仍使用 react-router hooks，Task 3 再迁移。
  - `features/chat/landing-page`：Task 3 创建。
  - `features/knowledge-base/knowledge-page`：`KnowledgePage({ sidebarCollapsed, onToggleSidebar })`。
  - `features/knowledge-base/document-page`：`DocumentPage({ documentId, sidebarCollapsed, onToggleSidebar })`，`documentId` 在 Task 3 由路由参数传入。
  - `features/chat/api`：保留 `Conversation`、`ConversationMessagesPage`、`CONVERSATION_MESSAGES_PAGE_SIZE`、`ConversationApiError`、`request` 及全部会话/context 函数签名。
  - `lib/request`：`request<T>(path, init, fetchImpl?)`、`ConversationApiError`。
  - `components/workspace`：`ChatHeader/ChatHeaderProps`、`PanelToggle`、`WorkspaceSeparator`、`workspaceLayoutStorage`、`Placeholder/PlaceholderPageProps`。
  - `components/markdown`：`MarkdownEditor`（props 不变）。

- [x] **Step 1: 执行目录平移**

按 Files 列表分组执行 `git mv`（先 `mkdir -p` 目标目录，含 `src/app`、`src/routes/settings`）。`src/components/app/`、`src/components/chat/`、`src/components/knowledge/`、`src/components/knowledge-doc/` 清空后目录不再保留。

- [x] **Step 2: 提取 lib/request.ts**

从 `src/features/chat/api.ts` 中把 `request`、`ConversationApiError`、`MAX_ERROR_LENGTH` 及 fetch/错误处理逻辑原样移入 `src/lib/request.ts`；`api.ts` 改为 `import { request, ConversationApiError } from '@/lib/request'` 并 re-export 两者，保持外部导入不变。

- [x] **Step 3: 更新全部 import**

逐一更新以下路径（可用 grep 全仓确认无遗漏）：

- `@/lib/api` → `@/features/chat/api`
- `@/lib/knowledge-base-api` → `@/features/knowledge-base/api`
- `@/lib/knowledge-doc-api` / `-preview` / `-steps` → `@/features/knowledge-doc/*`
- `@/lib/chat-transport`、`@/lib/renderable-messages` → `@/features/chat/*`
- `@/components/knowledge-doc/markdown-editor` → `@/components/markdown/markdown-editor`
- `@/components/knowledge/*` → `@/features/knowledge-base/*`
- `@/components/chat/knowledge-doc-*` → `@/features/knowledge-doc/*`
- `@/components/chat/{chat-header,panel-toggle,workspace-*}` → `@/components/workspace/*`
- `@/components/chat/*`（其余）→ `@/features/chat/*`
- `@/components/app/*`（页面/provider）→ 对应 `@/features/*` 或 `@/app/*`
- `@/components/assistant-ui/*` → `@/features/chat/assistant-ui/*`
- `@/hooks/use-attachment-src` → `@/features/chat/assistant-ui/hooks/use-attachment-src`
- `@/hooks/use-copy-to-clipboard` → 先用 `grep -rn` 确认唯一调用方；若只在 assistant-ui，则同步移入 `features/chat/assistant-ui/hooks/`；否则留在 `src/hooks/`。
- `src/main.tsx`：`from './app'` 改为 `from './app/app'`；`src/app/app.test.tsx` 与 `app.tsx` 同目录，App import 保持 `from './app'` 不变。
- `src/app/app.test.tsx` 的 `vi.mock('@/components/app/app-shell', ...)` 改为 `vi.mock('./app-shell', ...)`。

- [x] **Step 4: 验证**

```bash
pnpm exec prettier --check "apps/web/src/**/*.{ts,tsx}" "apps/web/*.{ts,tsx,mjs,json}" "apps/web/index.html"
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
```

Expected: Prettier 0 差异；其余与 Task 1 结果一致，仅路径变化。

- [x] **Step 5: 确认边界**

```bash
grep -rn "components/app\|components/chat\|components/knowledge\|components/assistant-ui" apps/web/src --include="*.ts" --include="*.tsx" | grep -v ".test."
```

Expected: 除注释/历史说明外无生产 import 命中。

- [x] **Step 6: Commit**

```bash
git add apps/web
git commit -m "refactor(web): reorganize modules into features and shared components"
```

---

### Task 3: 迁移 TanStack Router 与文件路由

**Files:**
- Create: `src/app/router.tsx`、`src/app/app.tsx`（重写）、`src/routeTree.gen.ts`（生成后提交）
- Create: `src/components/workspace/workspace-context.tsx`
- Create: `src/features/chat/landing-page.tsx`
- Create: `src/routes/__root.tsx`、`src/routes/index.tsx`、`src/routes/chat/$threadId.tsx`、`src/routes/knowledge/index.tsx`、`src/routes/knowledge/$documentId.tsx`、`src/routes/settings/index.tsx`、`src/routes/$.tsx`
- Create: `src/test/router.tsx`
- Modify: `src/app/app-shell.tsx`（去 Router/Routes，改 Outlet）、`src/main.tsx`（import app 路径）、`src/features/chat/{conversations-provider,chat-page,thread-sidebar}.tsx`、`src/features/knowledge-base/{knowledge-page,document-page}.tsx`、`src/features/knowledge-doc/{knowledge-doc-panel,knowledge-doc-exchange}.tsx`
- Modify: `vite.config.ts`、`eslint.config.mjs`、`.prettierignore`、`package.json`（依赖增删）、`pnpm-lock.yaml`
- Test: 9 个使用 MemoryRouter 的测试文件改用 `src/test/router.tsx`；`src/app/app-shell.test.tsx` 增加 Review Focus 回归用例

**Interfaces:**
- Consumes: Task 2 的页面 props 与 feature API；`ConversationsProvider` 的 `settleTimeoutMs` 参数保留供单元测试使用，但生产 `__root.tsx` 不传。
- Produces:
  - `app/router.tsx`：`export const router`（TanStack Router 实例），并声明 `Register` 类型。
  - `components/workspace/workspace-context`：`WorkspaceLayoutValue = { sidebarCollapsed: boolean; onToggleSidebar: () => void }`；`WorkspaceLayoutProvider`；`useWorkspaceLayout(): WorkspaceLayoutValue`（缺失 Provider 时抛错）。
  - `routes/*`：每个文件 `export const Route = createFileRoute('<routeId>')`，页面通过 `useWorkspaceLayout()` 组装 props。
  - `test/router.tsx`：`renderWithRouter(options?: { initialEntries?: string[] })` 用真实 routeTree + createMemoryHistory 渲染；`renderWithProbeRouter(ui, options?)` 用最小根路由树渲染任意 UI。

- [x] **Step 1: 添加依赖与 Vite 插件**

```bash
pnpm --filter web add @tanstack/react-router
pnpm --filter web add -D @tanstack/router-plugin
```

`vite.config.ts` 在 `react()` 之前插入 `tanstackRouter({ target: 'react' })`（不设置 autoCodeSplitting）。

- [x] **Step 2: 创建 Router 与 Workspace Context**

`src/app/router.tsx`：

```ts
import { createHashHistory, createRouter } from '@tanstack/react-router'
import { routeTree } from '../routeTree.gen'

export const router = createRouter({ routeTree, history: createHashHistory() })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
```

`src/components/workspace/workspace-context.tsx` 按 Interfaces 实现 Context + Provider + hook，Provider 使用 `useMemo` 组装 value。

- [x] **Step 3: 创建全局布局与页面路由**

- `src/features/chat/landing-page.tsx`：把当前 `app-shell.tsx` 中 `RootRoute` 的逻辑原样迁入，无 props。
- `src/routes/__root.tsx`：`createRootRoute`，component 为 `ConversationsProvider → AppShell → Outlet`。
- `src/routes/index.tsx`：渲染 `<LandingPage />`。
- `src/routes/chat/$threadId.tsx`：`useWorkspaceLayout()` 后渲染 `<ChatPage ...layout />`。
- `src/routes/knowledge/index.tsx`：渲染 `<KnowledgePage ...layout />`。
- `src/routes/knowledge/$documentId.tsx`：`const { documentId } = Route.useParams()`，渲染 `<DocumentPage documentId={documentId} ...layout />`。
- `src/routes/settings/index.tsx`：import `./-settings-placeholder` 的内容组装占位页。
- `src/routes/$.tsx`：从 `@tanstack/react-router` 导入 `redirect`；`beforeLoad: () => { throw redirect({ to: '/', replace: true }) }`，component 返回 null。

- [x] **Step 4: 精简 AppShell**

`src/app/app-shell.tsx` 删除 `HashRouter/Routes/Route/Navigate` import、`RootRoute`（已迁出）、AssistantComponent prop 与旧 mounted guard；右侧 Panel 内容改为：

```tsx
<WorkspaceLayoutProvider
  sidebarCollapsed={sidebarCollapsed}
  onToggleSidebar={handleToggleSidebar}
>
  <Outlet />
</WorkspaceLayoutProvider>
```

保留 `Group/Panel` 布局、`ShellLayout` 内部状态、`handleSidebarResize/handleToggleSidebar/handleLayoutChanged` 和全部布局常量。

- [x] **Step 5: 重写 app.tsx**

`src/app/app.tsx`：`<ThemeProvider><RouterProvider router={router} /></ThemeProvider>`；`src/main.tsx` 在 Task 2 已改为 `from './app/app'`，此处不需再动 import。

- [x] **Step 6: 迁移生产代码导航 API**

- `features/chat/conversations-provider.tsx`：`useNavigate/useLocation` 改从 `@tanstack/react-router` 导入；所有 `navigate('/chat/<id>', { replace })` 改为 `navigate({ to: '/chat/$threadId', params: { threadId: id }, replace: true })`，`navigate('/', { replace })` 改为 `navigate({ to: '/', replace: true })`；保留 `parseChatThreadId` 与“已在目标 URL 时不重复 push”判断。
- `features/chat/thread-sidebar.tsx`：`navigate('/knowledge')`、`navigate('/settings')` 改为对象形式。
- `features/knowledge-base/knowledge-page.tsx`：`navigate('/knowledge/<id>')` 改为 `to: '/knowledge/$documentId' + params`，删除手动 `encodeURIComponent`。
- `features/knowledge-base/document-page.tsx`：删除 `useParams`，改用 prop `documentId`；`navigate('/knowledge')` 改对象形式。
- `features/knowledge-doc/knowledge-doc-{panel,exchange}.tsx`：`Link` 改 `@tanstack/react-router`，动态目标用 `to + params`，删除手动编码。

- [x] **Step 7: 生成 routeTree 并跑通构建**

```bash
pnpm --filter web build
```

Expected: 退出码 0，生成 `src/routeTree.gen.ts` 且 `apps/web/out` 产生静态产物。

- [x] **Step 8: 建立测试 Router 工具**

按 Interfaces 实现 `src/test/router.tsx`：

- `renderWithRouter`：`createRouter({ routeTree: appRouteTree, history: createMemoryHistory({ initialEntries }) })` + `RouterProvider`，返回 Testing Library render 结果与 router。
- `renderWithProbeRouter`：`createRootRoute({ component: () => ui })` + 子路径 `path: '*'` 同渲染 `ui`，再组装 routeTree 与 memory router。
- 每个测试新建实例；helper 不 mock 业务 API。

- [x] **Step 9: 迁移测试**

逐个替换 9 个测试文件（app-shell、conversations-provider、chat-page、knowledge-page、document-page、placeholders、thread-sidebar、knowledge-doc-panel、knowledge-doc-exchange）：

- 删除 `MemoryRouter`、`Route/Routes`，改用 Step 8 的 helper；`useNavigate(-1)` 的后退探针改 `router.history.back()`。
- `app-shell.test.tsx`：用真实 routeTree，通过 `vi.mock('@/features/chat/assistant')` 注入 FakeAssistant；原 `settleTimeoutMs={10}` 用例改 fake timers 推进默认超时。
- `conversations-provider.test.tsx`：用 `renderWithProbeRouter` 挂 Provider + Probe，探针使用 TanStack hooks。
- 其余页面测试把导航断言更新为对象化路径与 params。

- [x] **Step 10: 新增 Review Focus 回归用例**

- `app-shell.test.tsx`：未知 hash 直接 replace 到 `/`，无循环、无无效页面渲染；跨 chat → knowledge → 返回后 Provider/侧栏不重建。
- `conversations-provider.test.tsx`：replace 场景（删除会话、失败回退、草稿晋升）后 `router.state.location` 与历史长度断言不产生多余条目。
- `knowledge-page/document-page` 或 `app-shell.test.tsx`：`documentId` 含空格与中文时，Link 打开后 `Route.useParams()` 拿到原值，URL 中只编码一次。
- `chat-page.test.tsx`：`threadId` 含 `%` 时导航后 provider 解析出原 id。

- [x] **Step 11: 更新忽略配置并移除 react-router**

- `eslint.config.mjs`：`globalIgnores` 增加 `'src/routeTree.gen.ts'`。
- 根 `.prettierignore`：增加 `apps/web/src/routeTree.gen.ts`。
- `grep -rn "react-router" apps/web/src apps/web/*.ts apps/web/*.mjs` 确认无命中后 `pnpm --filter web remove react-router`。

- [x] **Step 12: 验证**

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
pnpm --filter web build:desktop
pnpm exec prettier --check "apps/web/src/**/*.{ts,tsx}" "apps/web/*.{ts,tsx,mjs,json}" "apps/web/index.html"
```

Expected: test 全绿（含新增回归用例）、typecheck 0 错误、lint 0 errors / 存量 warning、两种构建退出码 0；Prettier 对本次触碰文件 0 差异（routeTree.gen.ts 已在 Step 11 加入 .prettierignore，若该 glob 仍命中生成文件，则用 `--ignore-path .prettierignore` 显式排除后再验证）。

- [x] **Step 13: Commit**

```bash
git add apps/web .prettierignore
git commit -m "refactor(web): migrate routing to TanStack Router with file-based routes"
```

`src/routeTree.gen.ts` 必须包含在此 commit。

---

### Task 4: 跨端验收与收尾

**Files:**
- 无代码文件预期变更；如需修复缺陷，先补回归测试再改代码。

**Interfaces:**
- Consumes: Task 3 的全部产物。

- [x] **Step 1: 全仓验证**

```bash
pnpm test
pnpm typecheck
```

Expected: 退出码 0，web 之外的应用用例数与基线一致。

- [x] **Step 2: Web 运行验收**

启动 dev server，逐项检查：`/#/`、`/#/chat/new`、既有 threadId、不存在 threadId、`/#/knowledge`、`/#/knowledge/<id>`、`/#/settings`、未知 hash 的直达、刷新、前进后退；无 console error、未处理 rejection 或导航循环。

- [x] **Step 3: 桌面运行验收**

用 `build:desktop` 产物检查：`out/index.html` 存在、资源相对路径、`app://mastra-shell/index.html#/chat/<id>` 等深链接可用、刷新不 404、`window.__DESKTOP_CONFIG__` 注入与 Agent 请求正常、desktop 打包脚本无需修改。

- [x] **Step 4: 干净 checkout 可用性验证**

```bash
git ls-files apps/web/src/routeTree.gen.ts
git diff --exit-code -- apps/web/src/routeTree.gen.ts
pnpm --filter web test
pnpm --filter web typecheck
```

Expected：生成文件已被跟踪且与工作区一致（构建后无 diff），test/typecheck 直接通过，无需启动 dev server。不做 stash/clean 等破坏性操作。

- [x] **Step 5: 收尾**

若 Step 1～4 无代码变化：不制造空 commit，直接汇报验收证据。若发现缺陷：先写失败回归测试，再修复，按缺陷独立 commit（message 以 `fix(web):` 开头），并重跑全部验证链。

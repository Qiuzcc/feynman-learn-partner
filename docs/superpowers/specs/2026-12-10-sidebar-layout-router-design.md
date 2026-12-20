# 左侧边栏三区布局 + 右侧整块路由区域 设计

原型：[`docs/superpowers/prototypes/sidebar-layout-router.html`](../prototypes/sidebar-layout-router.html)（已确认版，提交 `03692fe`）

## 意图

左侧边栏现在是一条「会话」列：列头标签、New conversation、扁平会话列表、底部主题开关，列表项右侧常驻 `Rename` / `Delete` 两个文字按钮，把标题挤得很窄。布局上三栏（会话 / 对话 / 知识文档）由 `ConversationWorkspace` 一个组件用 `react-resizable-panels` 拼在一起，会话切换靠组件内 `selectedId` state，页面 URL 始终是 `/`。

目标：侧边栏重构成上中下三区（上：应用标题 + 新建会话 + 知识库；中：按今天 / 昨天 / 更早分组的会话列表，顶部有区域标题；下：主题切换 + 设置），会话项的操作按钮改成 hover 才出现的图标；引入 react-router，侧边栏成为固定布局不参与路由，侧边栏之外的整块右侧区域作为路由出口。

## 目标

- 侧边栏三区结构固定渲染，切路由不重建。
- 中区会话列表按 `updatedAt` 分成「今天 / 昨天 / 更早」，顶部固定区域标题「会话」+ 计数，分组头吸顶。
- 会话项右侧的编辑 / 删除改为图标按钮，默认隐藏，hover / 键盘聚焦 / 选中行时出现。
- 侧边栏 / 知识文档面板的开关图标换成原型的「面板在左 / 面板在右」图标（lucide `PanelLeft` / `PanelRight`），替掉现在的双向箭头。
- 引入 `react-router`，用 `HashRouter`；路由：`#/chat/:threadId`、`#/knowledge`、`#/settings`，后两个是占位页。
- 侧边栏作为固定布局，右侧整块区域是路由出口：对话路由内部自己再分「对话 + 知识文档」两列，知识库 / 设置路由占满整块。
- 选中会话以 URL 为准（`useParams`），不再有第二份 `selectedId` 真相。
- 保留侧边栏可拖拽调宽、可折叠与布局持久化。
- 保留现有行为：切换前 stop-and-settle、自动标题、手动改名后不再自动标题、删除后选中下一个、切换失败保持当前会话可用。

## 非目标

- 不实现知识库与设置的实际功能，只做占位页。
- 不改后端（Mastra agent 的 conversation 路由、消息分页、上下文压缩）。
- 不改对话区内部（虚拟列表、历史分页、streamdown 渲染、slash 命令）。
- 不改知识文档面板内部逻辑与挂载语义（仍由斜杠命令打开、删除当前会话时关闭）。
- 不做移动端抽屉式布局。
- 不改主题循环语义（仍是 light → dark → system）。
- 不改开关的可访问名与折叠语义（仍是「收起会话栏 / 展开会话栏」「收起知识文档面板 / 展开知识文档面板」），只换图标。

## 现状

- `components/chat/conversation-workspace.tsx`（510 行）一肩挑：`resourceId`、`conversations`、`selectedId`、消息分页 `page`、`pending` / `error`、`stopAndSettle` + `runTransition`、自动标题记账（`titleRequestedRef` / `manualTitleRef`）、知识文档面板开关、三栏 resizable 布局。
- `components/chat/thread-sidebar.tsx`：列头「会话」→ `New conversation` → 扁平列表（每项常驻 `Rename` / `Delete` 文字按钮）→ 底部 `Theme` 标签 + `ThemeToggle`。
- 选中态落在 `localStorage`（`lib/identity.ts` 的 `getSelectedThreadId` / `setSelectedThreadId`，key `mastra-demo.selected-thread-id`）。
- `app/page.tsx` 直接渲染 `ConversationWorkspace`；Next App Router 只有 `/` 一个页面。
- 桌面构建 `output: 'export'` + `trailingSlash`，Electron 用 `app://` 自定义协议加载 `out/index.html`（`apps/desktop/electron/app-protocol.ts`），没有服务端改写路径。
- 布局持久化：`useDefaultLayout({ id: 'conversation-workspace', panelIds, onlySaveAfterUserInteractions: true, storage: workspaceLayoutStorage })`，`panelIds` 为 `['sidebar', 'chat']` 或 `['sidebar', 'chat', 'knowledge-doc']`。

## 方案

1. **react-router `HashRouter` + 壳层 Provider + 路由出口**（选中）：符合"引入 react-router、侧边栏固定、中右作为路由区"的要求；hash 路由不碰 Next App Router，桌面端 `app://` 下也不会 404。
2. **不引入路由库，右侧用 state 三选一**：URL 不反映当前会话，刷新 / 分享 / 后退都丢状态，且违背明确要求，不采用。
3. **用 Next App Router 的 `/chat/[threadId]` 动态路由**：线程 id 运行时才产生，桌面静态导出无法预渲染这些动态段（`generateStaticParams` 拿不到 id），且用户明确要求 react-router，不采用。

## 设计细节

### 结构

```
app/page.tsx
└─ <AppShell>                       'use client'，挂载后再渲染 Router（见「SSR」）
   └─ <HashRouter>
      └─ <ConversationsProvider>    状态与 transition（在 Router 内，要用 navigate / location）
         └─ <Group id="app-shell">  外层：侧边栏 + 右侧整块
            ├─ <Panel id="sidebar" 272/200/480 collapsible>
            │   └─ <ThreadSidebar />   三区，固定
            ├─ <WorkspaceSeparator />
            └─ <Panel id="content" minSize={360}>
                └─ <Routes>
                    ├─ "/"                → 加载占位（provider 首屏解析后 navigate）
                    ├─ "/chat/:threadId"  → <ChatRoute />
                    ├─ "/knowledge"       → <KnowledgePlaceholder />
                    ├─ "/settings"        → <SettingsPlaceholder />
                    └─ "*"                → <Navigate to="/" replace />
```

`ChatRoute` 内部保留原来的双列：

```
<ChatRoute>
  <ContentHeader leading=<PanelToggle side="left" /> title=会话标题 trailing=<PanelToggle side="right" /> />
  <KnowledgeDocProvider resourceId threadId onOpenPanel>
    <Group id="chat-workspace">
      <Panel id="chat" minSize={360}> <Assistant key={threadId} … /> </Panel>
      {知识文档已打开 && <><WorkspaceSeparator /><Panel id="knowledge-doc" …><KnowledgeDocPanel /></Panel></>}
    </Group>
  </KnowledgeDocProvider>
</ChatRoute>
```

### 状态归属

`ConversationsProvider`（新增，`components/app/conversations-provider.tsx`）承接 `ConversationWorkspace` 现在的全部状态与副作用，路由无关：

- `resourceId`（沿用 `useSyncExternalStore` 的 SSR 安全写法）、`conversations`、`page`、`loadedThreadId`、`loading`、`pending`、`error`。
- `runTransition` / `stopAndSettle` / `registerRuntime`（`runtimeRef`）、`titleRequestedRef` / `manualTitleRef`。
- 对外：`create()`、`select(threadId)`、`rename(threadId, title)`、`remove(threadId)`、`registerRuntime(runtime | null)`、`autoTitle(threadId, messages)`、以及给路由用的 `loadedThreadId`。

**选中态以 URL 为准**：`useParams().threadId`（ChatRoute 内）是"用户想看哪个会话"，provider 的 `loadedThreadId` 是"内容已经就绪的是哪个"。provider 在 `<Routes>` 外层，拿不到 `useParams`，改用 `useLocation().pathname` 解析 `/chat/<id>`。两者不一致时由 provider 的 effect 走同一套 transition 补齐加载。`localStorage` 的 `selected-thread-id` 降级为「首屏默认目标」：只在路由落到某个会话时写入，不再是真相来源。

各操作的顺序（保持现有语义）：

| 操作 | 顺序 |
|---|---|
| 首屏 | 列表 → 目标 = `localStorage` 命中项 ?? 列表首项 ?? 新建 → 加载消息 → `navigate('/chat/' + id, { replace: true })` |
| 点击会话 | `runTransition`：`stopAndSettle` → 加载消息 → 写 state → `navigate`；加载抛错则**不 navigate**，保持当前会话可用并显示 alert |
| 新建会话 | `runTransition`：`stopAndSettle` → `createConversation` → 写 state → `navigate` |
| 删除 | `runTransition`：`stopAndSettle` → 删除 → 重新拉列表（空则新建）→ 选下一个 → 加载 → `navigate` |
| 重命名 | 不 settle，直接 `renameConversation` + 更新列表（保持现有"改名不打断生成"的行为） |
| URL 外部变化（后退 / 前进 / 手改 hash） | effect 发现 `urlThreadId !== loadedThreadId` → 走「点击会话」同一套 transition；失败则 alert 并 `navigate('/chat/' + loadedThreadId, { replace: true })` 回到可用会话 |
| 知识库 / 设置 | 纯 `navigate`，不触发任何加载；`loadedThreadId` 与 `page` 保持不变 |

`ChatRoute` 是薄壳：从 URL 取 `threadId` 渲染 `Assistant key={threadId}`，消息来自 provider 的 `page`；标题从 `conversations` 里按 `threadId` 查，查不到显示「新会话」。

URL 与 `loadedThreadId` 的对齐 effect **只在 `/chat/:threadId` 路由下生效**；`/knowledge` 与 `/settings` 下 `urlThreadId` 为空，不触发任何加载、不改 `page`。`ChatRoute` 卸载时（切到知识库 / 设置）要清空 provider 里登记的 runtime，避免之后 `stopAndSettle` 去取消一个已卸载的 runtime（现有 `runtimeRef` 的 unmount 清理要跟着搬到 provider）。

### 侧边栏三区

```
<aside class="flex h-full flex-col">
  上区（flex-none，border-b）
    ├─ 标题栏行  h-9  桌面端给红绿灯让位 + [-webkit-app-region:drag]，web 端保留同一行留白
    ├─ 应用标题  「费曼学习搭档」 14px / 600，px-3.5
    ├─ 新建会话  主按钮，全宽，Plus 图标 + 文案
    └─ 知识库    nav row：BookOpen 图标 + 文案 + 「占位」chip；当前路由高亮；点击 navigate('/knowledge')
  中区（flex-1，min-h-0）
    ├─ 区域标题  「会话」+ 计数（11px uppercase muted），不随列表滚动
    └─ 列表      overflow-y-auto；分组头 sticky top-0
  下区（flex-none，border-t）
    ├─ 主题切换  图标 + 当前模式文案（浅色 / 深色 / 跟随系统）
    └─ 设置      齿轮图标按钮，点击 navigate('/settings')，当前路由高亮
```

分组规则（新增纯函数 `components/chat/conversation-groups.ts`）：

- `groupConversations(conversations, now)` → `[{ key: 'today' | 'yesterday' | 'earlier', label, items }]`，输入已按 `updatedAt DESC` 排序，分组内保持原顺序。
- 边界按**本地时区**零点：今天 = `updatedAt >= 今天 00:00`；昨天 = `昨天 00:00 <= updatedAt < 今天 00:00`；其余 = 更早。
- 空分组不渲染（不显示空的「更早」标题）。
- `now` 作为参数传入，不在函数里读 `Date.now()`，测试可注入固定时钟。

### 会话项与右侧操作按钮

行结构：整行是打开会话的按钮，右侧跟两个图标按钮。

```
<li>
  <div class="group flex items-center gap-1 rounded-md px-1" data-selected>
    <button class="min-w-0 flex-1 truncate text-start" aria-current="page">标题</button>
    <span class="flex shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[selected=true]:opacity-100">
      <button aria-label="重命名 {title}"><Pencil /></button>
      <button aria-label="删除 {title}"><Trash2 /></button>
    </span>
  </div>
</li>
```

- **可见性**：默认 `opacity-0`（不用 `display: none` / `visibility: hidden`，保证键盘可达）；hover、`:focus-within`、选中行三种情况显示。触屏没有 hover，靠选中行常显兜底。
- **点击区**：图标按钮 28×28（`size-7`），hover 背景 `--background`，删除按钮 hover 文字转 `text-destructive`。
- **可访问名**：`重命名 {title}` / `删除 {title}`（现有测试用 `Rename Conversation A` 这类名字，会随文案一起更新）。
- **重命名**：点击铅笔进入行内编辑（保留现有 form：输入框 + 保存 / 取消；空标题不提交；`pending` 时禁用）。
- **删除**：保留 `window.confirm` 二次确认。
- **布局**：标题 `min-w-0 flex-1 truncate`，操作区 `shrink-0`，长标题不挤压按钮。

### 面板开关图标

`PanelToggle` 的图标从方向箭头换成面板图标，与原型一致：

| side | 现在 | 改后 |
|---|---|---|
| `left`（会话栏） | `ChevronsLeft` / `ChevronsRight`（随折叠态翻转） | `PanelLeft`（固定） |
| `right`（知识文档） | `ChevronsRight` / `ChevronsLeft`（随折叠态翻转） | `PanelRight`（固定） |

- 图标语义从「往哪边收」变成「面板在哪一侧」，**不再随折叠态翻转**，折叠 / 展开只切 `aria-label` 与 `title`（文案不变）。
- 尺寸与配色不动：`size-4`、`text-muted-foreground`，hover 态保持现有类名；`[-webkit-app-region:no-drag]` 保留。
- 对话列头右端的开关与知识文档列头的「收起」按钮用同一个 `PanelRight` 图标（原型如此）。
- `panel-toggle.test.tsx` 只断言可访问名与点击回调，不受图标替换影响。

### 主题切换

`ThemeToggle` 的行为与 aria-label 不变（其它地方可能引用）。新增 `useThemeCycle()` hook（返回 `current` / `next` / 中文模式名 / 图标），侧边栏下区的按钮是「图标 + 中文模式名」的变体，`aria-label` 用 `切换到{下一个}主题`。两个组件共用 hook，不复制 `next-themes` 逻辑。

### 占位页

`KnowledgePlaceholder` / `SettingsPlaceholder`（新增，`components/app/`）：占满整块右侧区域，内容为居中的图标 + 标题 + 「占位 · 后续实现」chip + 一句说明 + 2~3 条「待定」条目。不接数据、不做交互。两者复用现有 `ChatHeader`（加可选 `subtitle`，默认仍是免责小字）作为共用列头，左端放侧边栏 `PanelToggle`，保证侧边栏折叠后在任何路由下都能展开；占位页传 `subtitle=""` 去掉免责小字。

### 布局与持久化

| Group | Panel | 尺寸 |
|---|---|---|
| `app-shell` | `sidebar` | `defaultSize 272` / `min 200` / `max 480` / `collapsible` / `collapsedSize 0` / `preserve-pixel-size` |
| `app-shell` | `content` | `minSize 360`，吸收窗口变化 |
| `chat-workspace` | `chat` | `minSize 360` |
| `chat-workspace` | `knowledge-doc` | `defaultSize 480` / `min 320` / `max "60%"` / `collapsible` / `preserve-pixel-size` |

- 两个 Group 各自 `useDefaultLayout`，都带 `onlySaveAfterUserInteractions: true` + `workspaceLayoutStorage`（SSR 守卫）。
- 布局 id 换成 `app-shell` / `chat-workspace`：旧 `conversation-workspace` 的 `panelIds` 与新结构不匹配，**旧布局一次性作废**（用户需重新拖一次），换来不读到错位数据。
- 桌面端红绿灯：上区第一行让位；侧边栏折叠时红绿灯悬到右侧区域左上角，共用列头（`ChatHeader`）用 `IS_DESKTOP && sidebarCollapsed` 切 `pl-20`（沿用现有 `reserveTrafficLights` 语义）。
- 侧边栏折叠状态由外层 `sidebar` panel 的 `onResize`（`asPercentage <= 0`）提供，由 `AppShell` 作为 props 传给各路由页的列头。

### SSR

`HashRouter` 在渲染期读 `window.location`，与 Next 的服务端渲染冲突（hydration mismatch）。壳层用 `useSyncExternalStore` 做挂载守卫：服务端与首帧渲染 `<main className="h-dvh" aria-busy="true" />`，挂载后渲染 Router，与现有 `loading` 分支的写法一致。

### 测试

- 单元
  - `conversation-groups.test.ts`：今天 / 昨天 / 更早边界、跨零点、顺序保持、空分组不出现、注入 `now`。
  - `thread-sidebar.test.tsx`（改）：三区结构、区域标题与计数、分组渲染、图标按钮的 aria-label 与 `pending` 禁用、hover / 选中可见性（用 class 断言）、知识库 / 设置入口点击触发 `navigate`（包 `MemoryRouter`）。
  - 占位页渲染与「占位」标记。
- 集成
  - `app-shell.test.tsx`（由 `conversation-workspace.test.tsx` 迁移）：首屏重定向、切换顺序 `cancel → settled → load`、新建、删除后选下一个、删空后新建、改名不打断生成、自动标题只请求一次、手动改名后不再自动标题、迟到 completion 不串会话、切换失败保持当前会话、知识文档面板挂载 / 卸载 / 跟随会话。
  - 新增：点击知识库 / 设置后 URL 变化且不再渲染 `Assistant` 与知识文档面板；点击会话项 URL 变化；`localStorage` 仍只有 `mastra-demo.resource-id` 与 `mastra-demo.selected-thread-id` 两个 key。
  - `page.test.tsx`：断言挂载 `AppShell`。
- 验收命令：`pnpm --filter web test`、`pnpm --filter web typecheck`、`pnpm --filter web build`。

## 风险

- **切换失败时的 URL 回退**：URL 是真相后，加载失败必须 `replace` 回 `loadedThreadId`，否则会出现「URL 指向 A、内容还是 B」的错位。实现时这条路径要有测试。
- **后退 / 前进会触发加载**：浏览器历史不再只是视觉回退，会走 stop-and-settle；生成中后退会打断生成，这是 URL 即真相的必然代价。
- **旧布局数据作废**：换 layout id 后用户需要重新拖一次宽度。
- **hover 按钮在触屏不可见**：靠选中行常显 + `:focus-within` 兜底。
- **react-router 版本与 API**：v7 起已并入 `react-router`（不再需要 `react-router-dom`）；安装前按实际版本核对 `HashRouter` / `Routes` / `Route` / `useParams` / `useNavigate` / `Navigate` / `MemoryRouter` 的导出位置。
- **Next 16 与 react-router 同页共存**：只走 hash，不新增 Next 路由段；但 Router 组件必须是 client component 且有挂载守卫。

## 验收

- 侧边栏三区结构符合原型；会话列表按今天 / 昨天 / 更早分组，分组头吸顶，区域标题固定。
- 侧边栏与知识文档面板的开关图标与原型一致（面板图标，不随折叠态翻转）。
- 会话项 hover / 聚焦 / 选中时出现编辑与删除图标按钮，点击行为与现在一致（行内改名、确认后删除）。
- 路由：`#/chat/:threadId` 切换会话、`#/knowledge` 与 `#/settings` 占满右侧整块；刷新后回到同一会话；后退 / 前进可用。
- 切路由时侧边栏不重建（侧边栏内放一个挂载计数做验证）。
- 侧边栏可拖拽 200~480、可折叠，刷新后布局保持。
- 桌面端：红绿灯不压住应用标题；侧边栏折叠时右侧列头让位。
- `pnpm --filter web test` / `typecheck` / `build` 通过。

## 后续（不在本次）

- 知识库页（列表 + 详情）与设置页的真实实现。
- URL 里的 `threadId` 不在列表中时的兜底（重定向到首个会话）。

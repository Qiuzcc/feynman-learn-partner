# 侧边栏三区布局 + 右侧整块路由区域 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把左侧边栏重构成上中下三区（会话列表按今天 / 昨天 / 更早分组、操作按钮 hover 出现），并引入 react-router，让侧边栏成为固定布局、侧边栏之外的整块右侧区域成为路由出口。

**Architecture:** 壳层 `AppShell`（`HashRouter` + 外层 resizable Group）持有 `ConversationsProvider`——它接管 `ConversationWorkspace` 现在的全部状态与 transition；选中会话以 URL 为准，provider 的 `loadedThreadId` 表示"内容已就绪"。对话路由页 `ChatRoute` 是薄壳，内部保留原来的「对话 + 知识文档」双列；知识库 / 设置是占满整块右侧的占位页。

**Tech Stack:** Next 16（App Router，仅 `/` 一个页面）、React 19、react-router（hash 路由）、react-resizable-panels 4、zustand/next-themes、vitest + @testing-library/react（jsdom）。

**Spec:** [`docs/superpowers/specs/2026-12-10-sidebar-layout-router-design.md`](../specs/2026-12-10-sidebar-layout-router-design.md)

## Global Constraints

- 包管理与命令：pnpm，在仓库根执行 `pnpm --filter web test` / `typecheck` / `build`。
- 新增依赖只有 `react-router`（v7 起已并入，不再用 `react-router-dom`）；安装后先核对 `HashRouter` / `Routes` / `Route` / `useParams` / `useNavigate` / `useLocation` / `Navigate` / `MemoryRouter` 的实际导出位置。
- 必须用 hash 路由：桌面构建 `output: 'export'` + `app://` 协议，没有服务端改写路径。
- 分组依据 `updatedAt`，「今天 / 昨天」按**本地时区**零点切分，其余归「更早」；空分组不渲染。
- 文案：侧边栏、占位页、开关全部中文；`ThemeToggle` 的英文 aria-label 保持不变。
- 布局 id：外层 `app-shell`（panelIds `['sidebar', 'content']`）、对话内层 `chat-workspace`（`['chat']` 或 `['chat', 'knowledge-doc']`）；都带 `onlySaveAfterUserInteractions: true` + `workspaceLayoutStorage`。
- 不改后端、不改对话区内部（虚拟列表 / 历史分页 / streamdown / slash 命令）、不改知识文档面板内部逻辑。
- jsdom 没有布局：断言不能依赖真实像素与拖拽行为。
- 每个 task 结束一次 commit。

## Review Focus

1. **URL 指向不在列表里的 threadId**（手改 hash、后退到已删除的会话）→ 不能白屏，replace 回可用会话。测试落在 Task 6。
2. **生成中切到知识库再切回会话** → 不能对已卸载的 runtime 发取消，不能重复拉消息。测试落在 Task 9。
3. **`localStorage` 的 selected-thread-id 指向已删除会话** → 首屏回退到列表首项。测试落在 Task 5。
4. **侧边栏折叠后切到知识库 / 设置** → 列头仍能展开侧边栏。测试落在 Task 9。
5. **触屏 / 无 hover** → 选中行常显操作按钮，未选中行的按钮仍可键盘聚焦。测试落在 Task 4。

---

### Task 1: 会话分组纯函数

**Files:**
- Create: `apps/web/components/chat/conversation-groups.ts`
- Test: `apps/web/components/chat/conversation-groups.test.ts`

**Interfaces:**
- Consumes: `Conversation`（`@/lib/api`，含 `id` / `title` / `createdAt` / `updatedAt`）。
- Produces:
  ```ts
  export type ConversationGroupKey = 'today' | 'yesterday' | 'earlier'
  export type ConversationGroup = { key: ConversationGroupKey; label: string; items: Conversation[] }
  export const CONVERSATION_GROUP_ORDER: readonly ConversationGroupKey[]   // ['today','yesterday','earlier']
  export const CONVERSATION_GROUP_LABELS: Record<ConversationGroupKey, string> // 今天 / 昨天 / 更早
  export function groupConversations(conversations: Conversation[], now: Date): ConversationGroup[]
  ```

- [ ] **Step 1: 写失败测试**

四个用例，测试数据一律用本地时间构造（`new Date(2026, 11, 10, 9).toISOString()`），避免受机器时区影响：

```ts
const now = new Date(2026, 11, 10, 10, 0, 0) // 2026-12-10 10:00 本地时间
```

- `groups by local day and keeps input order`：输入按 `updatedAt` 降序的 4 条（今天 09:00、昨天 23:00、昨天 00:30、三天前），断言返回 `[{key:'today',label:'今天',items:[今天那条]}, {key:'yesterday',label:'昨天',items:[23:00, 00:30]}, {key:'earlier',label:'更早',items:[三天前]}]`，且组内 id 顺序与输入一致。
- `treats local midnight as the start of today`：`updatedAt` 恰为今天 00:00:00.000 归 `today`；昨天 23:59:59.999 归 `yesterday`。
- `omits empty groups`：只有今天与更早的输入，断言不出现 `yesterday`。
- `returns an empty list for no conversations`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- conversation-groups`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `groupConversations`**

按 `now` 的本地零点算 `todayStart`（`new Date(now.getFullYear(), now.getMonth(), now.getDate())`）与 `yesterdayStart`（`todayStart` 减一天，用 `setDate(getDate() - 1)`）；遍历输入保持顺序，用 `Map<key, Conversation[]>` 收集；最后按 `CONVERSATION_GROUP_ORDER` 输出并过滤空组。`now` 只做参数读取，不调 `Date.now()`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test -- conversation-groups`
Expected: PASS（4 个用例）

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/chat/conversation-groups.ts apps/web/components/chat/conversation-groups.test.ts
git commit -m "feat(web): 会话列表按今天/昨天/更早分组的纯函数"
```

---

### Task 2: 面板开关换成原型图标

**Files:**
- Modify: `apps/web/components/chat/panel-toggle.tsx`
- Test: `apps/web/components/chat/panel-toggle.test.tsx`

**Interfaces:**
- Produces: `PanelToggle` 的 props 与可访问名不变（`side` / `collapsed` / `onToggle`；「收起会话栏 / 展开会话栏」「收起知识文档面板 / 展开知识文档面板」）；图标 svg 上带 `data-icon="panel-left" | "panel-right"`，且不随 `collapsed` 变化。

- [ ] **Step 1: 写失败测试**

在 `panel-toggle.test.tsx` 追加：

```ts
it('renders the panel icon for each side and keeps it when collapsed', () => {
  const { rerender } = render(<PanelToggle side="left" collapsed={false} onToggle={() => {}} />)
  const left = screen.getByRole('button', { name: '收起会话栏' })
  expect(left.querySelector('[data-icon="panel-left"]')).not.toBeNull()

  rerender(<PanelToggle side="left" collapsed onToggle={() => {}} />)
  expect(screen.getByRole('button', { name: '展开会话栏' }).querySelector('[data-icon="panel-left"]')).not.toBeNull()

  rerender(<PanelToggle side="right" collapsed={false} onToggle={() => {}} />)
  expect(screen.getByRole('button', { name: '收起知识文档面板' }).querySelector('[data-icon="panel-right"]')).not.toBeNull()
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- panel-toggle`
Expected: FAIL（找不到 `[data-icon="panel-left"]`）

- [ ] **Step 3: 实现**

`import { PanelLeft, PanelRight } from 'lucide-react'`；删掉 `ChevronsLeft` / `ChevronsRight` 与随 `collapsed` 翻转的逻辑，改为 `const Icon = side === 'left' ? PanelLeft : PanelRight`；渲染 `<Icon className="size-4" aria-hidden="true" data-icon={side === 'left' ? 'panel-left' : 'panel-right'} />`。按钮的 className、`aria-label`、`title`、`[-webkit-app-region:no-drag]` 全部不动。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test -- panel-toggle`
Expected: PASS（原有 3 个 + 新增 1 个）

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/chat/panel-toggle.tsx apps/web/components/chat/panel-toggle.test.tsx
git commit -m "feat(web): 面板开关改用 PanelLeft/PanelRight 图标"
```

---

### Task 3: 主题循环 hook 与侧边栏主题按钮

**Files:**
- Create: `apps/web/components/theme/use-theme-cycle.ts`
- Create: `apps/web/components/theme/theme-switch.tsx`
- Test: `apps/web/components/theme/theme-switch.test.tsx`
- Modify: `apps/web/components/theme/theme-toggle.tsx`

**Interfaces:**
- Produces:
  ```ts
  // use-theme-cycle.ts
  export const THEME_CYCLE = ['light', 'dark', 'system'] as const
  export type ThemePreference = (typeof THEME_CYCLE)[number]
  export function useThemeCycle(): {
    current: ThemePreference   // 未挂载时按 'system'
    next: ThemePreference      // THEME_CYCLE 里 current 的下一个，system → light
    Icon: LucideIcon           // Sun / Moon / Monitor
    cycle: () => void          // setTheme(next)
  }
  // theme-switch.tsx
  export function ThemeSwitch(): JSX.Element
  ```
  `ThemeSwitch` 的可见文案是「浅色 / 深色 / 跟随系统」，`aria-label` 与 `title` 是「切换到浅色主题 / 切换到深色主题 / 切换到跟随系统主题」。
- `ThemeToggle` 行为与英文 aria-label 保持不变（`Switch to light theme` 等），只是改为消费 hook。

- [ ] **Step 1: 写失败测试**

`theme-switch.test.tsx`，包 `<ThemeProvider>`，三个用例：

- `starts on system and shows the Chinese mode name`：初始 `getByRole('button', { name: '切换到浅色主题' })` 存在，文本含「跟随系统」。
- `cycles system → light → dark → system`：点三次，依次断言 `localStorage.getItem('mastra-demo.theme')` 为 `light` / `dark` / `system`，且每次按钮文案分别是「浅色」「深色」「跟随系统」。
- `falls back to system without a provider`：不包 Provider 也能渲染，aria-label 为「切换到浅色主题」。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- theme-switch`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

`use-theme-cycle.ts`：把现有 `theme-toggle.tsx` 里的 `THEME_CYCLE`、`normalizeTheme`、挂载守卫（`useSyncExternalStore`）搬过来，加 `next`（`(index + 1) % 3`）、`Icon`（`Sun` / `Moon` / `Monitor`）与 `cycle`。`theme-switch.tsx` 用 `Button variant="ghost"` 渲染「图标 + 文案」，className 与现有 `ThemeToggle` 一致（`text-muted-foreground hover:text-foreground`）。`theme-toggle.tsx` 改为调用 `useThemeCycle()`，保留原有英文 `NEXT_LABEL` 与 `title`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test -- theme`
Expected: PASS（`theme-switch` 3 个 + `theme-toggle` 原有 2 个 + `theme-provider` 原有用例）

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/theme
git commit -m "feat(web): 抽出主题循环 hook，新增侧边栏主题按钮"
```

---

### Task 4: ThreadSidebar 三区重构

**Files:**
- Modify: `apps/web/components/chat/thread-sidebar.tsx`
- Test: `apps/web/components/chat/thread-sidebar.test.tsx`

**Interfaces:**
- Consumes: `groupConversations` / `CONVERSATION_GROUP_LABELS`（Task 1）、`ThemeSwitch`（Task 3）、`useLocation` / `useNavigate`（react-router）。
- Produces:
  ```ts
  type ThreadSidebarProps = {
    conversations: Conversation[]
    selectedId: string | null
    pending: boolean
    now?: Date                       // 默认 new Date()，测试注入固定时钟
    onNew: () => void | Promise<void>
    onSelect: (threadId: string) => void | Promise<void>
    onRename: (threadId: string, title: string) => boolean | Promise<boolean>
    onDelete: (threadId: string) => void | Promise<void>
  }
  ```
  三个区带 `data-testid`：`sidebar-top` / `sidebar-middle` / `sidebar-bottom`。
  可访问名（后续任务与测试依赖）：`新建会话`、`知识库`、`设置`、`打开 {title}`、`重命名 {title}`、`删除 {title}`、输入框 `会话标题`、按钮 `保存标题` / `取消改名`、主题按钮见 Task 3。
  知识库 / 设置入口靠 `useNavigate()` 跳转（`/knowledge`、`/settings`），当前路由用 `useLocation().pathname` 判定并加 `aria-current="page"`。

- [ ] **Step 1: 安装 react-router 并核对导出**

```bash
pnpm --filter web add react-router
```
确认 `node_modules/react-router` 的入口导出包含 `HashRouter`、`Routes`、`Route`、`useParams`、`useNavigate`、`useLocation`、`Navigate`、`MemoryRouter`；缺哪个就记下来按实际 API 调整后续任务。

- [ ] **Step 2: 改写测试（先失败）**

测试渲染要包路由：`render(<MemoryRouter initialEntries={['/chat/thread-a']}><ThreadSidebar … /><LocationProbe /></MemoryRouter>)`，`LocationProbe` 渲染 `useLocation().pathname` 到 `data-testid="pathname"`。用例：

- `renders the three zones`：三个 testid 都在；上区有「费曼学习搭档」「新建会话」「知识库」；中区有「会话」；下区有主题按钮与 `设置`。
- `shows the conversation count in the zone title`：2 条会话时中区内文本含 `2`。
- `groups conversations by day and hides empty groups`：传 `now` 固定为 2026-12-10 10:00 本地时间，会话覆盖今天 / 昨天 / 更早，断言三个分组标题都在；再只留今天与更早，断言「昨天」不出现。
- `keeps the actions reachable and only visible on the selected row`（Review Focus 5）：选中行的操作区 className **不含** `opacity-0`，未选中行**含** `opacity-0`；两行的 `重命名` / `删除` 按钮都能被 `getByRole` 找到（键盘可达）。
- `opens a conversation, renames inline and deletes after confirmation`：点击 `打开 Conversation B` 调 `onSelect('thread-b')`；点 `重命名 Conversation A` → 输入框 `会话标题` → 清空后点 `保存标题` 不调 `onRename`；输入 `Renamed conversation` 后保存调 `onRename('thread-a', 'Renamed conversation')`；`window.confirm` 为 false 时不调 `onDelete`，为 true 时调 `onDelete('thread-a')`。
- `creates a conversation`：点 `新建会话` 调 `onNew` 一次。
- `disables actions while pending`：`pending` 为 true 时 `新建会话` / `打开 …` / `重命名 …` / `删除 …` 全部 disabled。
- `navigates to the knowledge base and settings routes`：点 `知识库` 后 `pathname` 为 `/knowledge` 且该入口 `aria-current="page"`；点 `设置` 后为 `/settings`。

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm --filter web test -- thread-sidebar`
Expected: FAIL

- [ ] **Step 4: 实现三区**

上区：标题栏行（`h-9`，桌面端 `IS_DESKTOP` 时 `pl-4` 让红绿灯、`[-webkit-app-region:drag]`）→ 应用标题（`px-3.5 pb-3 text-sm font-semibold`）→ `新建会话`（`Button` 主色全宽，Plus 图标 + 文案）→ `知识库`（ghost 行，BookOpen 图标 + 文案 + 「占位」chip）。中区：区域标题「会话」+ 计数（`text-[11px] uppercase tracking-wide text-muted-foreground`，`flex-none`）+ 滚动列表；分组头 `sticky top-0 z-10 bg-sidebar px-2 py-1.5 text-[11px] text-muted-foreground`。下区：`border-t p-2 flex items-center justify-between`，左 `ThemeSwitch`，右 `设置` 齿轮图标按钮。
会话行：外层 `div.group.flex.items-center.gap-1.rounded-md`，标题按钮 `min-w-0 flex-1 truncate px-2 py-1.5 text-start text-sm`，操作区 `span.flex.shrink-0` —— 选中行 `opacity-100`，未选中行 `opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity`；两个图标按钮 `size-7`（`Pencil` / `Trash2`，`aria-hidden`），删除按钮 hover `text-destructive`。行内编辑沿用现有 form 结构，只把文案换成中文。

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter web test -- thread-sidebar`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add apps/web/package.json apps/web/components/chat/thread-sidebar.tsx apps/web/components/chat/thread-sidebar.test.tsx pnpm-lock.yaml
git commit -m "feat(web): 侧边栏重构为上中下三区，会话按日期分组，操作按钮 hover 出现"
```

---

### Task 5: ConversationsProvider 核心状态与操作

**Files:**
- Create: `apps/web/components/app/conversations-provider.tsx`
- Test: `apps/web/components/app/conversations-provider.test.tsx`

**Interfaces:**
- Consumes: `@/lib/api`（`listConversations` / `createConversation` / `getConversationMessages` / `renameConversation` / `ensureAutoTitle` / `deleteConversation` / `CONVERSATION_MESSAGES_PAGE_SIZE`）、`@/lib/identity`（`getOrCreateResourceId` / `getSelectedThreadId` / `setSelectedThreadId`）、`useLocation` / `useNavigate`。
- Produces:
  ```ts
  export type ConversationsContextValue = {
    resourceId: string | null
    conversations: Conversation[]
    loadedThreadId: string | null
    page: ConversationMessagesPage
    loading: boolean
    pending: boolean
    error: string | null
    create: () => void
    select: (threadId: string) => void
    rename: (threadId: string, title: string) => Promise<boolean>
    remove: (threadId: string) => void
    registerRuntime: (runtime: AssistantRuntime | null) => void
    autoTitle: (threadId: string, messages: UIMessage[]) => Promise<void>
  }
  export const ConversationsContext: React.Context<ConversationsContextValue | null>
  export function ConversationsProvider(props: { children: ReactNode; settleTimeoutMs?: number }): JSX.Element
  export function useConversations(): ConversationsContextValue   // 缺 provider 时抛错
  ```
  状态与副作用从 `components/chat/conversation-workspace.tsx` 整体搬过来：`resourceId`（`useSyncExternalStore`）、`conversations`、`page`、`loading`、`pending`、`error`、`initialLoadRef`、`runtimeRef`、`pendingRef`、`titleRequestedRef`、`manualTitleRef`、`stopAndSettle`、`runTransition`。`loadedThreadId` 取代原来的 `selectedId`。
  行为：首屏解析目标（`getSelectedThreadId()` 命中列表 ?? 列表首项 ?? `createConversation`）→ 加载消息 → `setLoadedThreadId` → `navigate('/chat/' + id, { replace: true })` + `setSelectedThreadId(id)`；`select` / `create` / `remove` 都在 `runTransition` 里先 `stopAndSettle` 再执行，成功后 `navigate`（**加载失败不 navigate**，只 `setError`）；`rename` 不 settle；`autoTitle(threadId, messages)` 用传入的 `threadId`（不看当前选中），保留 `titleRequestedRef` / `manualTitleRef` 记账与「首个完成交换后才请求」的语义；`remove` 删空列表时新建一个，选中剩下的第一个。

- [ ] **Step 1: 写失败测试**

`vi.mock('@/lib/api', …)` 沿用 `conversation-workspace.test.tsx` 的 hoisted mocks 形状。harness：

```tsx
function Probe() {
  const c = useConversations()
  return (
    <div>
      <output data-testid="loaded">{c.loadedThreadId ?? ''}</output>
      <output data-testid="error">{c.error ?? ''}</output>
      <output data-testid="pending">{String(c.pending)}</output>
      <button onClick={() => c.create()}>create</button>
      <button onClick={() => c.select('thread-b')}>select-b</button>
      <button onClick={() => void c.remove('thread-a')}>remove-a</button>
      <button onClick={() => void c.rename('thread-a', 'Renamed')}>rename</button>
      <button onClick={() => void c.autoTitle('thread-a', [message('u', 'First question')])}>auto-title</button>
    </div>
  )
}
render(<MemoryRouter initialEntries={['/']}><ConversationsProvider><Probe /></ConversationsProvider></MemoryRouter>)
```

用例：

- `resolves the stored thread, loads its history and navigates`：`localStorage` 预置 `mastra-demo.selected-thread-id = thread-a`，列表 `[A, B]`；断言 `loaded` 为 `thread-a`、`pathname` 为 `/chat/thread-a`、不调 `createConversation`。
- `falls back to the first conversation when the stored id is gone`（Review Focus 3）：预置 `thread-zzz`，列表 `[A, B]`；断言 `loaded` 为 `thread-a`。
- `creates a conversation when the list is empty`：断言 `createConversation` 调用 1 次且 `pathname` 为 `/chat/thread-b`。
- `stops and settles before selecting another conversation`：注册一个会记录顺序的 runtime（`registerRuntime`），点 `select-b`；断言顺序为 `['cancel', 'settled', 'load:thread-b']` 且 `pathname` 为 `/chat/thread-b`。
- `keeps the current conversation when a transition fails`：`getConversationMessages` 第二次 reject；点 `select-b` 后断言 `error` 含 `History unavailable`、`loaded` 仍是 `thread-a`、`pathname` 仍是 `/chat/thread-a`。
- `stops and settles before deleting and picks the next conversation`：列表第二次返回 `[B]`；点 `remove-a` 后断言顺序 `['cancel','settled','delete']`、`loaded` 为 `thread-b`。
- `creates a replacement when the last conversation is deleted`：列表第二次返回 `[]`；断言 `createConversation` 调用 1 次。
- `renames without stopping generation`：点 `rename` 后断言 runtime 顺序为空、列表项标题更新为 `Renamed`。
- `requests an automatic title only once per thread and skips manual renames`：点两次 `auto-title` → `ensureAutoTitle` 只调 1 次；另一用例先 `rename` 再 `auto-title` → `ensureAutoTitle` 不被调用。
- `applies a late title to the thread it belongs to`：`autoTitle('thread-a', …)` 解析出 `Late title` 后，列表里 `thread-a` 的标题更新，`loaded` 不变。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- conversations-provider`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 provider**

把 `conversation-workspace.tsx` 的状态与回调整体迁移，`selectedId` → `loadedThreadId`，`handleSelect` / `handleNew` / `handleDelete` / `handleRename` / `handleFinish` 改名为 `select` / `create` / `remove` / `rename` / `autoTitle`，`handleRuntimeReady` 改为 `registerRuntime`（接受 `null`）。每个成功路径末尾 `navigate('/chat/' + id)`（首屏带 `{ replace: true }`）并 `setSelectedThreadId(id)`。`autoTitle` 的守卫用传入的 `threadId`。**本任务不加 URL 对齐 effect**（Task 6 加）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test -- conversations-provider`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/app/conversations-provider.tsx apps/web/components/app/conversations-provider.test.tsx
git commit -m "feat(web): 抽出 ConversationsProvider 承接会话状态与切换流程"
```

---

### Task 6: URL 对齐与未知会话兜底

**Files:**
- Modify: `apps/web/components/app/conversations-provider.tsx`
- Test: `apps/web/components/app/conversations-provider.test.tsx`

**Interfaces:**
- Consumes: Task 5 的 provider；`useLocation().pathname`。
- Produces: provider 内部的对齐 effect —— 仅当 pathname 形如 `/chat/<id>` 时生效：
  1. `id === loadedThreadId` → 无操作；
  2. `id` 不在 `conversations` 里 → `navigate('/chat/' + loadedThreadId, { replace: true })`（`loadedThreadId` 为空则 `navigate('/', { replace: true })`）；
  3. 否则走 `select(id)`（同一套 transition）。
  非 chat 路由（`/knowledge`、`/settings`、`/`）不触发任何加载、不改 `page` / `loadedThreadId`。

- [ ] **Step 1: 写失败测试**

- `loads the thread named in the url`（Review Focus 1 的正面）：`initialEntries={['/chat/thread-b']}`，列表 `[A, B]`；断言最终 `loaded` 为 `thread-b`、`pathname` 保持 `/chat/thread-b`。
- `replaces an unknown thread id with the loaded one`（Review Focus 1）：`initialEntries={['/chat/thread-zzz']}`，列表 `[A, B]`；断言 `pathname` 变成 `/chat/thread-a` 且不抛错、`error` 为空。
- `does not load anything on the knowledge route`：`initialEntries={['/knowledge']}`；断言 `getConversationMessages` 未被调用、`loaded` 为空。
- `does not reload when the url already matches`：首屏落到 `/chat/thread-a` 后再 `rerender`，断言 `getConversationMessages` 只调 1 次。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- conversations-provider`
Expected: FAIL

- [ ] **Step 3: 实现对齐 effect**

用 `useEffect` 依赖 `[pathname, loadedThreadId, conversations, select]`；从 `pathname` 用 `/^\/chat\/(.+)$/` 解析 id（解析不出就不动）；按上面三条规则分支。注意首屏 loading 期间（`loading === true` 或列表为空）不跑，避免与首屏解析打架。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test -- conversations-provider`
Expected: PASS（Task 5 的用例全部保持通过）

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/app/conversations-provider.tsx apps/web/components/app/conversations-provider.test.tsx
git commit -m "feat(web): 会话选中态与 URL 对齐，未知 threadId 回退到可用会话"
```

---

### Task 7: 共用列头与两个占位页

**Files:**
- Modify: `apps/web/components/chat/chat-header.tsx`
- Create: `apps/web/components/app/knowledge-placeholder.tsx`
- Create: `apps/web/components/app/settings-placeholder.tsx`
- Test: `apps/web/components/app/placeholders.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  // chat-header.tsx：新增可选 subtitle，默认值不变
  export type ChatHeaderProps = {
    title: string
    subtitle?: string           // 默认 '内容由大模型生成，请注意甄别'；传 '' 则不渲染副标题
    leading?: ReactNode
    trailing?: ReactNode
    reserveTrafficLights?: boolean
  }
  // 占位页
  export type PlaceholderPageProps = { sidebarCollapsed: boolean; onToggleSidebar: () => void }
  export function KnowledgePlaceholder(props: PlaceholderPageProps): JSX.Element
  export function SettingsPlaceholder(props: PlaceholderPageProps): JSX.Element
  ```
  占位页结构：`ChatHeader`（`title` 为「知识库」/「设置」，`subtitle=""`，`leading` 为 `<PanelToggle side="left" collapsed={sidebarCollapsed} onToggle={onToggleSidebar} />`，`reserveTrafficLights={IS_DESKTOP && sidebarCollapsed}`）+ 居中内容（图标 + 标题 + 「占位 · 后续实现」chip + 一句说明 + 2~3 条「待定」条目）。图标分别用 `BookOpen` / `Settings`。

- [ ] **Step 1: 写失败测试**

- `renders the knowledge placeholder with a sidebar toggle`：包 `MemoryRouter`；断言标题「知识库」、chip 文本「占位 · 后续实现」、`getByRole('button', { name: '收起会话栏' })` 存在；不渲染免责小字。
- `renders the settings placeholder`：标题「设置」、切换按钮存在。
- `expands the sidebar from the placeholder header`：传 `sidebarCollapsed` 为 true，断言按钮名为「展开会话栏」，点击触发 `onToggleSidebar` 一次。
- `keeps the disclaimer as the default subtitle`：直接渲染 `<ChatHeader title="x" />`，断言免责小字仍在（`chat-header.test.tsx` 原有用例也要继续通过）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- placeholders`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

`ChatHeader` 加 `subtitle`（默认常量，`''` 时不渲染副标题 span）。两个占位页各约 40 行，共用一个内部 `Placeholder` 组件也可以（放 `components/app/placeholder.tsx`，导出 `Placeholder`）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test -- placeholders chat-header`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/chat/chat-header.tsx apps/web/components/app
git commit -m "feat(web): 知识库与设置占位页，共用列头支持展开侧边栏"
```

---

### Task 8: ChatRoute 对话路由页

**Files:**
- Create: `apps/web/components/app/chat-route.tsx`
- Test: `apps/web/components/app/chat-route.test.tsx`

**Interfaces:**
- Consumes: `useParams()`、`ConversationsContext`（Task 5）、`ChatHeader`（Task 7）、`PanelToggle`、`KnowledgeDocProvider` / `KnowledgeDocPanel`、`Group` / `Panel` / `useDefaultLayout` / `usePanelRef`、`workspaceLayoutStorage`、`WorkspaceSeparator`、`IS_DESKTOP`。
- Produces:
  ```ts
  export type ChatRouteProps = {
    AssistantComponent?: ComponentType<AssistantProps>   // 默认 Assistant
    sidebarCollapsed: boolean
    onToggleSidebar: () => void
  }
  export function ChatRoute(props: ChatRouteProps): JSX.Element
  ```
  内部：`knowledgeDocOpen` state（初始 false）；内层 `Group` 用 `useDefaultLayout({ id: 'chat-workspace', panelIds, onlySaveAfterUserInteractions: true, storage: workspaceLayoutStorage })`，`panelIds` 为 `['chat']` 或 `['chat','knowledge-doc']`；`chat` panel `minSize={360}`；`knowledge-doc` panel `defaultSize={480} minSize={320} maxSize="60%" collapsible collapsedSize={0} groupResizeBehavior="preserve-pixel-size"`；`onOpenPanel` = 置 `knowledgeDocOpen` 为 true 并 `docPanelRef.current?.expand()`。
  标题取 `conversations.find(c => c.id === loadedThreadId)?.title ?? '新会话'`；列头 `leading` 为左侧 `PanelToggle`，`trailing` 仅在知识文档面板挂载时渲染右侧 `PanelToggle`，`reserveTrafficLights={IS_DESKTOP && sidebarCollapsed}`。
  面板开关规则：**上一个 `loadedThreadId` 已不在 `conversations` 里（被删除）→ 关闭知识文档面板**；仍在（用户切换）→ 保持打开并跟随。
  `Assistant` 用 `key={loadedThreadId}`；`onFinish` 调 `autoTitle(loadedThreadId, options.messages)`；`onRuntimeReady` 调 `registerRuntime`；组件卸载时 `registerRuntime(null)`。
  错误提示（`role="alert"`）留在对话列内；`pending || !loadedThreadId` 时渲染 `aria-busy` 占位。

- [ ] **Step 1: 写失败测试**

测试不接真实 provider：`vi.mock('./knowledge-doc-panel', …)` 换成 `data-testid="knowledge-doc-panel"` 的桩；用 `<ConversationsContext.Provider value={fake}>` + `<MemoryRouter initialEntries={['/chat/thread-a']}><Routes><Route path="/chat/:threadId" element={<ChatRoute … />} /></Routes></MemoryRouter>`。

- `renders the header, the assistant and one separator by default`：断言列头标题为 `Conversation A`、免责小字在、`assistant` testid 存在、`getAllByRole('separator')` 长度为 1、`queryByTestId('knowledge-doc-panel')` 为 null。
- `mounts the knowledge doc panel on command and adds a separator`：桩 Assistant 里点 `Open knowledge doc`（调 `useKnowledgeDocContext().openPanel`）→ 断言面板出现、separator 长度为 2、右侧开关「收起知识文档面板」出现。
- `keeps the panel open and follows the selected conversation`：面板打开后把 fake 的 `loadedThreadId` 换成 `thread-b` 并 rerender → 面板仍在且 `data-thread="thread-b"`。
- `closes the panel when the previous thread was deleted`：面板打开后 rerender，`loadedThreadId` 变 `thread-b` 且 `conversations` 里不再有 `thread-a` → 面板消失。
- `shows the fallback title for an unknown thread`：`conversations` 为空 → 列头标题「新会话」。
- `renders a busy placeholder while pending`：`pending` 为 true → 断言 `assistant` 不在、`aria-busy` 元素存在。
- `clears the registered runtime on unmount`：渲染后 unmount，断言 `registerRuntime` 最后一次被调用时参数为 `null`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- chat-route`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 ChatRoute**

从 `conversation-workspace.tsx` 搬对话区与知识文档那部分（列头、内层 Group、面板开关、`KnowledgeDocProvider` 包裹、error alert、pending 占位），去掉侧边栏与状态管理（那些已在 Task 5）。`useEffect` 监听 `loadedThreadId` / `conversations` 实现面板关闭规则。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test -- chat-route`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/app/chat-route.tsx apps/web/components/app/chat-route.test.tsx
git commit -m "feat(web): ChatRoute 承载对话路由与内部双列布局"
```

---

### Task 9: AppShell 接线与集成测试迁移

**Files:**
- Create: `apps/web/components/app/app-shell.tsx`
- Test: `apps/web/components/app/app-shell.test.tsx`
- Modify: `apps/web/app/page.tsx`
- Modify: `apps/web/app/page.test.tsx`

**Interfaces:**
- Consumes: Task 4–8 的全部产物。
- Produces:
  ```ts
  export type AppShellProps = {
    AssistantComponent?: ComponentType<AssistantProps>
    settleTimeoutMs?: number
  }
  export function AppShell(props: AppShellProps): JSX.Element          // HashRouter + 挂载守卫
  export function AppShellContent(props: AppShellProps): JSX.Element   // 不含 Router，测试用
  ```
  `AppShell`：`'use client'`；用 `useSyncExternalStore` 做挂载守卫，未挂载时渲染 `<main className="h-dvh" aria-busy="true" />`；挂载后 `<HashRouter><ConversationsProvider settleTimeoutMs><AppShellContent … /></ConversationsProvider></HashRouter>`。
  `AppShellContent`：外层 `Group` + `useDefaultLayout({ id: 'app-shell', panelIds: ['sidebar', 'content'], onlySaveAfterUserInteractions: true, storage: workspaceLayoutStorage })`；`sidebar` panel `defaultSize={272} minSize={200} maxSize={480} collapsible collapsedSize={0} groupResizeBehavior="preserve-pixel-size"`，`onResize` 按 `size.asPercentage <= 0` 设 `sidebarCollapsed`；中间 `<WorkspaceSeparator />`；`content` panel `minSize={360}` 内放 `<Routes>`：
  - `/` → `<main className="h-full" aria-busy="true" />`
  - `/chat/:threadId` → `<ChatRoute AssistantComponent sidebarCollapsed onToggleSidebar />`
  - `/knowledge` → `<KnowledgePlaceholder sidebarCollapsed onToggleSidebar />`
  - `/settings` → `<SettingsPlaceholder sidebarCollapsed onToggleSidebar />`
  - `*` → `<Navigate to="/" replace />`

  `onToggleSidebar`：`sidebarCollapsed ? sidebarPanelRef.current?.expand() : sidebarPanelRef.current?.collapse()`。
  侧边栏 props 来自 `useConversations()`：`conversations` / `selectedId={loadedThreadId}` / `pending` / `onNew={create}` / `onSelect={select}` / `onRename={rename}` / `onDelete={remove}`。
  `app/page.tsx` 改为渲染 `<AppShell />`；`page.test.tsx` 的 mock 改成 `@/components/app/app-shell` 并断言「App shell」。

- [ ] **Step 1: 写失败测试**

`app-shell.test.tsx` 由 `conversation-workspace.test.tsx` 迁移：保留 `apiMocks` / `kdMocks` / `FakeAssistant` / runtime 桩，渲染改为

```tsx
render(
  <MemoryRouter initialEntries={['/']}>
    <AppShellContent AssistantComponent={FakeAssistant} settleTimeoutMs={…} />
  </MemoryRouter>,
)
```

原有 15 个用例的断言语义全部保留（中文按钮名替换：`New conversation` → `新建会话`，`Open X` → `打开 X`，`Rename X` → `重命名 X`，`Delete X` → `删除 X`，`Save title` → `保存标题`，`Conversation title` → `会话标题`；`localStorage` 两个 key 的断言不变），并追加：

- `navigates to the knowledge route without rendering the assistant`：点 `知识库` → `pathname` 为 `/knowledge`，`queryByTestId('assistant')` 为 null，知识文档面板为 null。
- `navigates to the settings route`：点 `设置` → `pathname` 为 `/settings`，assistant 为 null。
- `selects a conversation by url`：点 `打开 Conversation B` → `pathname` 为 `/chat/thread-b`。
- `switches to the knowledge route and back without reloading or cancelling a dead runtime`（Review Focus 2）：注册 runtime → 打开知识库 → 点 `打开 Conversation A` 回来；断言 `getConversationMessages` 的调用次数与切走前一致，且 runtime 顺序里没有多出来的 `cancel`。
- `keeps a sidebar toggle on every route`（Review Focus 4）：在 `/knowledge` 与 `/settings` 下都能 `getByRole('button', { name: /会话栏/ })`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web test -- app-shell`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 AppShell / AppShellContent 与 page 接线**

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web test`
Expected: PASS（此时 `conversation-workspace.test.tsx` 仍在，旧用例与新壳层并存）

- [ ] **Step 5: 提交**

```bash
git add apps/web/components/app/app-shell.tsx apps/web/components/app/app-shell.test.tsx apps/web/app/page.tsx apps/web/app/page.test.tsx
git commit -m "feat(web): AppShell 接线，左侧边栏固定、右侧整块路由切换"
```

---

### Task 10: 清理旧工作区并全量验证

**Files:**
- Delete: `apps/web/components/chat/conversation-workspace.tsx`
- Delete: `apps/web/components/chat/conversation-workspace.test.tsx`

**Interfaces:**
- Consumes: Task 9 已接线的 `AppShell`（`app/page.tsx` 不再引用旧组件）。

- [ ] **Step 1: 确认没有残留引用**

```bash
grep -rn "conversation-workspace\|ConversationWorkspace" apps/web --include="*.ts" --include="*.tsx" | grep -v node_modules
```
Expected: 无输出（若有，按提示改完再继续）

- [ ] **Step 2: 删除旧文件并跑全量测试**

```bash
git rm apps/web/components/chat/conversation-workspace.tsx apps/web/components/chat/conversation-workspace.test.tsx
pnpm --filter web test
```
Expected: PASS

- [ ] **Step 3: 类型检查与构建**

```bash
pnpm --filter web typecheck
pnpm --filter web build
```
Expected: 均成功（`next build` 期间会重新生成 `apps/web/AGENTS.md` 的 agent 规则块，属正常）

- [ ] **Step 4: 浏览器验证**

```bash
pnpm dev:web
```
逐条确认（任何一条不成立就回到对应 task 修）：三区结构与原型一致；会话按今天 / 昨天 / 更早分组、分组头吸顶、区域标题固定；hover / 聚焦 / 选中行出现编辑与删除图标且行为与原来一致；`#/chat/:id` 切换会话、`#/knowledge` 与 `#/settings` 占满右侧整块；刷新回到同一会话；后退 / 前进可用；侧边栏可拖拽 200~480、可折叠且刷新后保持；切路由时侧边栏不重建；开关图标为面板图标。

- [ ] **Step 5: 提交**

```bash
git add -A apps/web
git commit -m "refactor(web): 移除 ConversationWorkspace，完成侧边栏三区与路由改造"
```

# AppSidebar 职责拆分实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans（Inline Execution）to implement this plan task-by-task. 除非用户当次明确要求，不使用 subagent-driven-development 或 worktree。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将全局 `ThreadSidebar` 拆为无 feature 依赖的 `AppSidebar`、chat 领域的新建按钮和会话列表，在不改变 UI 与行为的前提下修正命名、目录和依赖边界。

**Architecture:** `AppShell` 继续读取 `useConversations()` 并作为唯一组合层；`AppSidebar` 通过 `primaryAction` 与 `children` 两个 slots 接收 chat 内容。实施先增量抽出并验证 chat 组件，再新增全局侧栏，最后切换 `AppShell` 并删除旧组件，避免中间状态出现 `features/chat → app` 反向依赖。

**Tech Stack:** React 19、TypeScript、TanStack Router、Tailwind CSS 4、Vitest、Testing Library、pnpm workspace。

**Spec:** `docs/superpowers/specs/2026-12-11-app-sidebar-refactor-design.md`

## Global Constraints

- 这是纯重构：不改变文案、图标、顺序、路由、视觉样式、业务语义、accessible name 或布局存储。
- `AppSidebar` 不得 import `features/*`；`features/chat/*` 不得 import `app/*`；不修改 `components/*` 的依赖方向。
- 组件和 props 名称固定为 `AppSidebar({ primaryAction, children })`、`NewConversationButton({ pending, onNew })`、`ConversationList(...)`。
- `AppShell` 继续持有 `useConversations()` 数据接线；不把 provider hooks 下沉到展示组件。
- 不修改 `ConversationsProvider`、chat API、`conversation-groups.ts`、routes、workspace 或 theme 组件。
- 不引入依赖、导航 registry、通用 Schema、行组件或额外 hooks。
- 每个 Task 完成后单独 commit；commit 前必须通过该 Task 的验证命令。
- 使用 Inline Execution，不创建 worktree，不使用 subagent-driven-development。

## Review Focus

- 空会话列表应显示 `0` 且不产生日期分组：Task 2 增加空列表测试，防止抽取时改变 `groups.map` 的空态行为。
- 空白标题以及 `onRename=false` 都应保持编辑态：Task 2 用独立测试固定这两个分支，避免表单状态在移动时丢失。
- `pending=true` 时新建、选择和行操作都必须禁用：Task 1、Task 2 分别覆盖按钮归属，Task 4 保留 AppShell 集成回归。
- 直接位于 `/knowledge` 或 `/settings` 时全局入口应有 `aria-current="page"`：Task 3 除点击导航外增加直接路由选中态测试。
- 长会话列表依赖中区 `min-h-0/flex-1` 和 nav `overflow-y-auto`：Task 2 固定 nav class，Task 3 固定中区容器 class，防止抽取后列表撑破侧栏。

---

### Task 1: 抽取 NewConversationButton

**Files:**
- Create: `apps/web/src/features/chat/new-conversation-button.tsx`
- Test: `apps/web/src/features/chat/new-conversation-button.test.tsx`
- Modify: `apps/web/src/features/chat/thread-sidebar.tsx`

**Interfaces:**
- Consumes: 现有 `Button`、`Plus` 和 `ThreadSidebar` 的 `pending/onNew`。
- Produces: `NewConversationButton({ pending, onNew })`，其中 `pending: boolean`，`onNew: () => void | Promise<void>`；Task 4 直接复用该接口。

- [ ] **Step 1: 写新建按钮的失败测试**

在 `new-conversation-button.test.tsx` 使用普通 Testing Library `render`，不包 Router，写两个用例：

```tsx
it('calls onNew when clicked', async () => {
  const onNew = vi.fn()
  const user = userEvent.setup()
  render(<NewConversationButton pending={false} onNew={onNew} />)

  await user.click(screen.getByRole('button', { name: '新建会话' }))
  expect(onNew).toHaveBeenCalledTimes(1)
})

it('disables the action while pending', () => {
  render(<NewConversationButton pending onNew={vi.fn()} />)
  expect(screen.getByRole('button', { name: '新建会话' })).toBeDisabled()
})
```

- [ ] **Step 2: 运行测试并确认因组件不存在而失败**

Run: `pnpm --filter web test new-conversation-button`

Expected: FAIL，原因是无法解析 `./new-conversation-button`；不要因为测试文件本身语法错误而继续。

- [ ] **Step 3: 实现按钮并接回旧 ThreadSidebar**

在 `new-conversation-button.tsx` 导出：

```ts
type NewConversationButtonProps = {
  pending: boolean
  onNew: () => void | Promise<void>
}

export function NewConversationButton(props: NewConversationButtonProps)
```

实现只移动原“新建会话”Button：`type="button"`、原 class、`disabled={pending}`、`Plus aria-hidden` 和 `onClick={() => void onNew()}` 均保持不变。

随后修改 `thread-sidebar.tsx`：

- 引入 `NewConversationButton`；
- 用 `<NewConversationButton pending={pending} onNew={onNew} />` 替换原按钮；
- 仅从 lucide import 中移除不再使用的 `Plus`；设置按钮仍需要 `Button`，不得删除该 import；
- 其余 JSX 和 props 不变。

- [ ] **Step 4: 运行新组件测试和旧侧栏回归**

Run: `pnpm --filter web test new-conversation-button thread-sidebar && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 新测试 PASS，现有 `thread-sidebar.test.tsx` 全部 PASS，typecheck 通过，lint 0 errors。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/new-conversation-button.tsx apps/web/src/features/chat/new-conversation-button.test.tsx apps/web/src/features/chat/thread-sidebar.tsx
git commit -m "refactor(web): 抽出新建会话按钮"
```

---

### Task 2: 抽取 ConversationList

**Files:**
- Create: `apps/web/src/features/chat/conversation-list.tsx`
- Test: `apps/web/src/features/chat/conversation-list.test.tsx`
- Modify: `apps/web/src/features/chat/thread-sidebar.tsx`

**Interfaces:**
- Consumes: `Conversation`、`groupConversations` 以及 Task 1 已完成的按钮抽取结果。
- Produces:

```ts
type ConversationListProps = {
  conversations: Conversation[]
  selectedId: string | null
  pending: boolean
  now?: Date
  onSelect: (threadId: string) => void | Promise<unknown>
  onRename: (threadId: string, title: string) => boolean | Promise<boolean>
  onDelete: (threadId: string) => void | Promise<void>
}

export function ConversationList(props: ConversationListProps)
```

- [ ] **Step 1: 建立无 Router 的 ConversationList 失败测试**

创建 `conversation-list.test.tsx`，从旧 `thread-sidebar.test.tsx` 复制 `NOW`、`conversation()`、`conversations` fixtures；`renderConversationList` 使用普通 `render`：

```tsx
function renderConversationList(
  options: {
    pending?: boolean
    items?: Conversation[]
    selectedId?: string | null
    onRename?: ReturnType<typeof vi.fn>
  } = {},
) {
  const handlers = {
    onSelect: vi.fn(),
    onRename: options.onRename ?? vi.fn(),
    onDelete: vi.fn(),
  }

  const { unmount } = render(
    <ConversationList
      conversations={options.items ?? conversations}
      selectedId={
        options.selectedId === undefined ? 'thread-a' : options.selectedId
      }
      pending={options.pending ?? false}
      now={NOW}
      {...handlers}
    />,
  )

  return { ...handlers, unmount }
}
```

迁移旧文件中的以下用例，将被测组件改为 `ConversationList`，并删除对 `sidebar-middle` 外层容器的依赖：

- `shows the conversation count in the zone title`：两条会话时显示 `2`。
- `groups conversations by day and hides empty groups`：固定今天、昨天、更早和空分组断言。
- `keeps the actions reachable and only visible on the selected row`：保留 opacity 与可访问性断言。
- `opens a conversation, renames inline and deletes after confirmation`：保留选择、空标题、有效重命名和删除确认流程；不再包含新建按钮断言。
- `disables conversation actions while pending`：只断言选择、重命名、删除禁用。

另外增加三个边界用例：

```tsx
it('renders an empty list without date groups', () => {
  renderConversationList({ items: [] })
  expect(screen.getByText('0')).toBeInTheDocument()
  expect(
    screen.getByRole('navigation', { name: '会话列表' }).querySelector('section'),
  ).toBeNull()
})

it('keeps editing when rename returns false', async () => {
  const onRename = vi.fn().mockResolvedValue(false)
  const user = userEvent.setup()
  renderConversationList({ onRename })

  await user.click(screen.getByRole('button', { name: '重命名 Conversation A' }))
  const input = screen.getByRole('textbox', { name: '会话标题' })
  await user.clear(input)
  await user.type(input, 'Renamed conversation')
  await user.click(screen.getByRole('button', { name: '保存标题' }))

  expect(onRename).toHaveBeenCalledWith('thread-a', 'Renamed conversation')
  expect(screen.getByRole('textbox', { name: '会话标题' })).toBeInTheDocument()
})

it('keeps the conversation navigation scrollable', () => {
  renderConversationList()
  expect(screen.getByRole('navigation', { name: '会话列表' })).toHaveClass(
    'min-h-0',
    'flex-1',
    'overflow-y-auto',
  )
})
```

本任务保留旧 `thread-sidebar.test.tsx` 全部用例作为迁移期回归，Task 4 才删除旧文件。

- [ ] **Step 2: 运行测试并确认因组件不存在而失败**

Run: `pnpm --filter web test conversation-list`

Expected: FAIL，原因是无法解析 `./conversation-list`，不是 fixture 或测试工具错误。

- [ ] **Step 3: 移动会话列表实现并接回旧 ThreadSidebar**

在 `conversation-list.tsx` 中移动以下现有逻辑，不改变实现：

- `Conversation`、`groupConversations`、`useMemo/useState` 相关依赖；
- `editingId`、`title`、`groups`、`startRename`、`submitRename`；
- “会话”标题与计数；
- `nav aria-label="会话列表"`、日期 sections、选择按钮、重命名表单和删除按钮；
- 原 `ICON_BUTTON_CLASS`。

`ConversationList` 返回 Fragment，Fragment 内依次是区域标题和 nav；不要新增根 `div`，因为中区 flex 容器仍由外层侧栏拥有。

在 `thread-sidebar.tsx` 中：

- 保留 `data-testid="sidebar-middle"` 及 `flex min-h-0 flex-1 flex-col` 容器；
- 将容器内原内容替换为 `<ConversationList conversations={conversations} selectedId={selectedId} pending={pending} now={now} onSelect={onSelect} onRename={onRename} onDelete={onDelete} />`；
- 删除已移动的 imports、状态和函数；保留 `ThreadSidebarProps` 及全局侧栏代码；
- 不让 `thread-sidebar.tsx` import `app/*`。

- [ ] **Step 4: 运行新组件测试和完整旧侧栏回归**

Run: `pnpm --filter web test conversation-list new-conversation-button thread-sidebar && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 新旧测试全部 PASS，typecheck 通过，lint 0 errors；重命名失败和空列表边界测试均通过。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/conversation-list.tsx apps/web/src/features/chat/conversation-list.test.tsx apps/web/src/features/chat/thread-sidebar.tsx
git commit -m "refactor(web): 抽出会话列表组件"
```

---

### Task 3: 新增无 feature 依赖的 AppSidebar

**Files:**
- Create: `apps/web/src/app/app-sidebar.tsx`
- Test: `apps/web/src/app/app-sidebar.test.tsx`

**Interfaces:**
- Consumes: 现有 `ThemeSwitch`、`Button`、`IS_DESKTOP`、`cn`、TanStack Router，以及 `renderWithProbeRouter`。
- Produces:

```ts
type AppSidebarProps = {
  primaryAction: ReactNode
  children: ReactNode
}

export function AppSidebar(props: AppSidebarProps)
```

本任务不修改 `AppShell`，也不让旧 `ThreadSidebar` 引用新组件。

- [ ] **Step 1: 写全局侧栏失败测试**

在 `app-sidebar.test.tsx` 定义 `LocationProbe` 和以下 helper；slots 使用与 chat 无关的占位内容：

```tsx
async function renderSidebar(initialEntry = '/chat/thread-a') {
  return renderWithProbeRouter(
    <>
      <AppSidebar primaryAction={<button>Primary action</button>}>
        <div>Sidebar content</div>
      </AppSidebar>
      <LocationProbe />
    </>,
    { initialEntries: [initialEntry] },
  )
}
```

覆盖以下用例：

1. `renders global zones and injected slots`：存在 `sidebar-top/middle/bottom`、应用标题、知识库、主题按钮、设置；`Primary action` 位于 top，`Sidebar content` 位于 middle。
2. `keeps the middle zone flexible and scroll-contained`：`sidebar-middle` 同时具有 `flex min-h-0 flex-1 flex-col`。
3. `navigates to the knowledge base and settings routes`：沿用旧侧栏的点击、pathname 和 `aria-current` 断言。
4. `marks global navigation active on direct routes`：分别以 `/knowledge`、`/settings` 调用 helper，初始渲染后对应入口即具有 `aria-current="page"`。

测试不得构造 `Conversation[]`，不得 import `features/chat/*`。

- [ ] **Step 2: 运行测试并确认因组件不存在而失败**

Run: `pnpm --filter web test app-sidebar`

Expected: FAIL，原因是无法解析 `./app-sidebar`。

- [ ] **Step 3: 实现 AppSidebar 的全局框架**

从 `thread-sidebar.tsx` 复制全局结构到 `app-sidebar.tsx`，但本任务不删除旧实现：

- 根 `<aside>` 和原 class；
- 桌面拖拽/红绿灯占位、应用标题；
- top 内先渲染 `{primaryAction}`，再渲染原知识库按钮；
- middle 使用原 `data-testid="sidebar-middle"` 和 `flex min-h-0 flex-1 flex-col`，内部只渲染 `{children}`；
- bottom 保留 `ThemeSwitch` 和设置按钮；
- 保留 `useLocation/useNavigate`、路由 active 判断、testid、class 和文案。

文件只允许依赖 React、Router、`components/*`、`lib/*`。使用 `import type { ReactNode } from 'react'`，不得 import `Conversation`、会话组件或 `useConversations`。

- [ ] **Step 4: 验证全局组件独立性和既有功能**

Run: `pnpm --filter web test app-sidebar thread-sidebar && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 新旧侧栏测试全部 PASS，typecheck 通过，lint 0 errors；`app-sidebar.test.tsx` 无需 chat fixtures。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/app-sidebar.tsx apps/web/src/app/app-sidebar.test.tsx
git commit -m "refactor(web): 新增全局应用侧栏"
```

---

### Task 4: 切换 AppShell 组合并清理旧侧栏

**Files:**
- Modify: `apps/web/src/app/app-shell.tsx`
- Modify: `docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md`
- Modify: `docs/superpowers/specs/2026-12-11-app-sidebar-refactor-design.md`（已确认状态）
- Modify: `docs/superpowers/plans/2026-12-11-app-sidebar-refactor.md`（执行勾选及验证记录）
- Delete: `apps/web/src/features/chat/thread-sidebar.tsx`
- Delete: `apps/web/src/features/chat/thread-sidebar.test.tsx`
- Test: `apps/web/src/app/app-shell.test.tsx`（原则上不改）

**Interfaces:**
- Consumes: Task 1 的 `NewConversationButton({ pending, onNew })`、Task 2 的 `ConversationList(ConversationListProps)`、Task 3 的 `AppSidebar({ primaryAction, children })`。
- Produces: 最终 `AppShell → AppSidebar + chat 内容` 组合；生产代码不再导出或引用 `ThreadSidebar`。

- [ ] **Step 1: 运行组合前的聚焦回归基线**

Run: `pnpm --filter web test app-shell app-sidebar conversation-list new-conversation-button thread-sidebar`

Expected: 全部 PASS。若基线失败，停止切换，定位并修复前序 Task 的回归后再继续。

- [ ] **Step 2: 修改 AppShell 导入和侧栏组合**

删除 `@/features/chat/thread-sidebar` import，新增：

```ts
import { AppSidebar } from './app-sidebar'
import { ConversationList } from '@/features/chat/conversation-list'
import { NewConversationButton } from '@/features/chat/new-conversation-button'
```

将原 `<ThreadSidebar ... />` 精确替换为：

```tsx
<AppSidebar
  primaryAction={<NewConversationButton pending={pending} onNew={create} />}
>
  <ConversationList
    conversations={conversations}
    selectedId={loadedThreadId}
    pending={pending}
    onSelect={select}
    onRename={rename}
    onDelete={remove}
  />
</AppSidebar>
```

`useConversations()` 解构、Panel、Provider、Outlet、resize 和 persistence 代码均保持不变。

- [ ] **Step 3: 删除旧组件并同步当前架构说明**

删除：

- `apps/web/src/features/chat/thread-sidebar.tsx`
- `apps/web/src/features/chat/thread-sidebar.test.tsx`

只更新 `2026-12-11-tanstack-router-src-reorganization-design.md` 中三处当前架构信息：

1. 组合图：`AppShell` 下改为 `AppSidebar`，并标明其 slots 为 `NewConversationButton` 和 `ConversationList`。
2. 目标目录：`app/` 增加 `app-sidebar.tsx`；`features/chat/` 删除 `thread-sidebar.tsx`，增加 `new-conversation-button.tsx` 和 `conversation-list.tsx`。
3. import 特例：改为允许 `app/app-shell.tsx` 组合上述三个组件，并明确 `app/app-sidebar.tsx` 不依赖 `features/*`。

其他历史 specs 和 plans 不做批量替换。

- [ ] **Step 4: 检查旧引用并运行聚焦集成回归**

Run: `rg 'ThreadSidebar|thread-sidebar' apps/web/src`

Expected: 无输出、退出码 1，表示生产代码和测试中已无旧引用。

Run: `pnpm --filter web test app-shell app-sidebar conversation-list new-conversation-button && pnpm --filter web typecheck && pnpm --filter web lint`

Expected: 全部 PASS，typecheck 通过，lint 0 errors；`app-shell.test.tsx` 现有新建、选择、路由和折叠断言无需改变。

- [ ] **Step 5: 运行完整 Web 验证链**

Run:

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
```

Expected: 四条命令均退出码 0；不得用跳过或排除旧测试的方式获得通过。

- [ ] **Step 6: 手动冒烟并记录结果**

启动应用后检查：

1. chat、知识库、设置之间切换时侧栏不卸载，知识库/设置选中态正确。
2. 新建、选择、重命名、删除会话行为与之前一致；长列表仍在侧栏内部滚动。
3. 折叠、展开和宽度持久化不变。
4. 桌面环境可用时检查红绿灯占位；不可用时明确记录“未验证”，不得宣称桌面冒烟通过。

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/app/app-shell.tsx apps/web/src/features/chat/thread-sidebar.tsx apps/web/src/features/chat/thread-sidebar.test.tsx docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md docs/superpowers/specs/2026-12-11-app-sidebar-refactor-design.md docs/superpowers/plans/2026-12-11-app-sidebar-refactor.md
git commit -m "refactor(web): 拆分全局侧栏与会话内容"
```

## Final Review Checklist

- [ ] `apps/web/src` 中不存在 `ThreadSidebar` 或 `thread-sidebar`。
- [ ] `AppSidebar` 不包含 chat imports、会话类型或会话业务文案。
- [ ] `ConversationList` 不使用 Router 或 `useConversations`。
- [ ] 四个 Task 各有独立 commit，且没有混入无关文件。
- [ ] 全量测试、typecheck、lint、build 的实际输出均已核对。
- [ ] 手动验证项如实记录，未执行的桌面检查明确标注。

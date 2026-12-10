# 三栏可拖拽布局 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (project default is inline execution) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把三栏工作区换成 `react-resizable-panels`，加上对话区列头、两侧折叠开关、布局持久化，并去掉桌面端系统标题栏。

**Architecture:** `ConversationWorkspace` 内用 `Group` + `Panel` + `Separator` 重排三栏；对话区列头承载居中标题与两端开关；持久化走库自带的 `useDefaultLayout` + SSR 安全 storage 适配器；桌面端靠 `titleBarStyle: 'hiddenInset'` 让红绿灯浮在侧栏列头上。

**Tech Stack:** Next 16 (App Router) / React 19 / Tailwind 4 / react-resizable-panels 4.27.2 / Electron / vitest + testing-library

**Spec:** `docs/superpowers/specs/2026-12-10-resizable-workspace-layout-design.md`

## Global Constraints

- 库版本固定 `react-resizable-panels@4.27.2`，v4 API 是 `Group` / `Panel` / `Separator`，不是 `PanelGroup` / `PanelResizeHandle`。
- 尺寸：数字=px、字符串=百分比；`defaultSize` 用像素避免 SSR 抖动。
- 三栏列头统一 `h-12`；工作区不新增全局顶栏。
- 不改 `knowledgeDocOpen` 语义，不改侧栏 `New conversation` 样式。
- 不执行 git commit（除非用户明确要求）。

## Review Focus

- 服务端渲染时 `useDefaultLayout` 会访问 `window.localStorage`：必须传守卫适配器，否则整个页面 500。
- 会话栏折叠后红绿灯会悬在对话区列头左侧：`IS_DESKTOP && sidebarCollapsed` 时要补 `pl-20`，否则开关被遮住。
- 知识文档面板折叠但未卸载时收到斜杠命令：必须 `expand()`，否则用户看不到结果。
- 已有 localStorage 断言（挂载后只有两个 key）：持久化必须只在用户交互时写盘。
- 列头设了 `app-region: drag` 后按钮失效：开关必须 `no-drag`。

---

### Task 1: 构建期桌面标识

**Files:**
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/lib/config.ts`
- Test: `apps/web/lib/config.test.ts`

**Interfaces:**
- Produces: `IS_DESKTOP: boolean`（来自 `@/lib/config`），供列头与开关判断红绿灯安全区。

- [x] **Step 1: 写失败测试**（`lib/config.test.ts` 追加）

```ts
it('reads the desktop flag from the build-time env', async () => {
  vi.stubEnv('NEXT_PUBLIC_DESKTOP_BUILD', '1')
  const { IS_DESKTOP } = await loadConfig()
  expect(IS_DESKTOP).toBe(true)
})

it('treats the web build as non-desktop', async () => {
  const { IS_DESKTOP } = await loadConfig()
  expect(IS_DESKTOP).toBe(false)
})
```

- [x] **Step 2: 跑测试确认失败**（`IS_DESKTOP` undefined）
  运行：`pnpm --filter web test lib/config.test.ts`

- [x] **Step 3: 实现**
  - `next.config.ts` 的 `nextConfig` 增加 `env: { NEXT_PUBLIC_DESKTOP_BUILD: desktop ? '1' : '' }`。
  - `lib/config.ts` 追加 `export const IS_DESKTOP = process.env.NEXT_PUBLIC_DESKTOP_BUILD === '1'`。

- [x] **Step 4: 跑测试确认通过** — `pnpm --filter web test lib/config.test.ts`

---

### Task 2: 列头与开关组件

**Files:**
- Create: `apps/web/components/chat/panel-toggle.tsx`
- Create: `apps/web/components/chat/chat-header.tsx`
- Test: `apps/web/components/chat/panel-toggle.test.tsx`
- Test: `apps/web/components/chat/chat-header.test.tsx`

**Interfaces:**
- Produces:
  - `PanelToggle({ side: 'left' | 'right'; collapsed: boolean; onToggle: () => void })`
  - `ChatHeader({ title: string; leading?: ReactNode; trailing?: ReactNode; reserveTrafficLights?: boolean })`，根元素 `data-testid="chat-header"`。
- 文案固定：副标题 `内容由大模型生成，请注意甄别`；标签 `收起会话栏` / `展开会话栏` / `收起知识文档面板` / `展开知识文档面板`。

- [x] **Step 1: 写失败测试**

`panel-toggle.test.tsx`：左侧 `collapsed=false` 时 `getByRole('button', { name: '收起会话栏' })`；`collapsed=true` 时换成 `展开会话栏`；右侧同理断言「收起/展开知识文档面板」；点击触发 `onToggle`。

`chat-header.test.tsx`：渲染 `title="Mastra workflow"`，断言标题与副标题 `内容由大模型生成，请注意甄别` 同时在 `chat-header` 内；传入 `leading`/`trailing` 文本节点时都能查到。

- [x] **Step 2: 跑测试确认失败** — `pnpm --filter web test components/chat/panel-toggle.test.tsx components/chat/chat-header.test.tsx`

- [x] **Step 3: 实现**
  - `panel-toggle.tsx`：`'use client'`，按 `side` 选 `ChevronsLeft/ChevronsRight`；类名 `text-muted-foreground hover:bg-muted hover:text-foreground shrink-0 rounded-md p-1.5 transition-colors focus-visible:ring-2 focus-visible:outline-none [-webkit-app-region:no-drag]`。
  - `chat-header.tsx`：根 `header` 用 `cn('flex h-12 shrink-0 items-center gap-2 border-b pr-2 [-webkit-app-region:drag]', reserveTrafficLights ? 'pl-20' : 'pl-2')`；中间 `flex min-w-0 flex-1 flex-col items-center justify-center leading-tight` 包标题与副标题，两者都 `truncate`。

- [x] **Step 4: 跑测试确认通过**

---

### Task 3: 三栏子组件让位 + 持久化适配器

**Files:**
- Create: `apps/web/components/chat/workspace-layout-storage.ts`
- Test: `apps/web/components/chat/workspace-layout-storage.test.ts`
- Modify: `apps/web/components/chat/thread-sidebar.tsx`
- Modify: `apps/web/components/chat/knowledge-doc-panel.tsx`
- Modify: `apps/web/app/assistant.tsx`

**Interfaces:**
- Produces: `workspaceLayoutStorage: LayoutStorage`（`getItem` / `setItem`，服务端返回 `null` / 不写）。
- `ThreadSidebar` 新增列头（`会话` + 桌面安全区），容器改 `h-full`、删掉 `w-72 shrink-0 border-e`。
- `KnowledgeDocPanel` 容器改 `h-full`、删掉 `w-[480px] shrink-0 border-l`，列头改 `h-12 px-4`，底部改细底栏 + `Button size="sm"`。
- `Assistant` 内层 `div` 由 `h-dvh` 改 `h-full`。

- [x] **Step 1: 写失败测试**（`workspace-layout-storage.test.ts`）
  - `setItem('probe', '1')` 后 `window.localStorage.getItem('probe')` 为 `'1'`；
  - `getItem('missing')` 返回 `null`；
  - 临时把 `globalThis.window` 置 undefined 时 `getItem` 返回 `null` 且 `setItem` 不抛错（`vi.stubGlobal`）。

- [x] **Step 2: 跑测试确认失败** — 文件不存在

- [x] **Step 3: 实现**（含三个子组件的类名与结构改动；知识文档底栏 `flex shrink-0 items-center justify-end border-t px-4 py-2`）

- [x] **Step 4: 跑测试 + 相关回归** — `pnpm --filter web test components/chat/knowledge-doc-panel.test.tsx components/chat/thread-sidebar.test.tsx components/chat/workspace-layout-storage.test.ts`

---

### Task 4: 工作区接入 Group 与开关

**Files:**
- Create: `apps/web/components/chat/workspace-separator.tsx`
- Modify: `apps/web/components/chat/conversation-workspace.tsx:340-389`
- Test: `apps/web/components/chat/conversation-workspace.test.tsx`

**Interfaces:**
- Consumes: `PanelToggle`、`ChatHeader`、`workspaceLayoutStorage`、`IS_DESKTOP`。
- Produces: 无对外接口；行为契约见下。
- Panel id 常量：`'sidebar'`、`'chat'`、`'knowledge-doc'`。

- [x] **Step 1: 追加失败测试**（现有用例不动）
  1. 列头显示当前会话标题与副标题：`within(screen.getByTestId('chat-header')).getByText('Conversation A')` 与 `内容由大模型生成，请注意甄别`。
  2. 两栏时 `getAllByRole('separator')` 长度 1，打开知识文档后长度 2。
  3. 关闭知识文档后 `separator` 回到 1、`knowledge-doc-panel` 消失。
  4. 会话栏开关存在：`getByRole('button', { name: /会话栏/ })`。

- [x] **Step 2: 跑测试确认失败** — `pnpm --filter web test components/chat/conversation-workspace.test.tsx`

- [x] **Step 3: 实现**
  - 拉平布局：`<div className="relative h-dvh min-w-0">` 包 `Group`，`Panel` 参数按 spec 尺寸表，`workspace-separator.tsx` 提供 `Separator`（`w-1.5` 容器 + 居中 `w-px` 竖线 + hover/focus 高亮）。
  - `usePanelRef` × 2、`onResize` 更新 `sidebarCollapsed` / `docCollapsed`、`useDefaultLayout` 持久化（`panelIds` 随文档面板挂载变化）。
  - 对话区 `Panel` 内 `flex h-full min-w-0 flex-col`：`ChatHeader` + 原 `main` 内容；`title` 取 `conversations.find(c => c.id === selectedId)?.title ?? '新会话'`；`reserveTrafficLights={IS_DESKTOP && sidebarCollapsed}`。
  - `handleKnowledgeDocCommand` 里 `setKnowledgeDocOpen(true)` 之后调用 `docPanelRef.current?.expand()`。

- [x] **Step 4: 跑测试确认通过**，并修掉被新结构影响的旧断言（预期只有 localStorage key 集合可能变化；若库在挂载时写盘就更新断言并在 spec 记录）。

---

### Task 5: 桌面端去掉系统标题栏

**Files:**
- Modify: `apps/desktop/electron/main.ts:159-171`

- [x] **Step 1: 实现** — `new BrowserWindow` 选项追加 `titleBarStyle: 'hiddenInset'` 与 `trafficLightPosition: { x: 16, y: 17 }`。
- [x] **Step 2: 验证类型** — `pnpm --filter desktop typecheck`；`pnpm --filter desktop test`。

---

### Task 6: 全量验证

- [x] `pnpm --filter web test`
- [x] `pnpm --filter web typecheck`
- [x] `pnpm --filter web build`
- [x] 浏览器手工验证：拖拽、键盘调宽、两侧折叠/展开、刷新保持、知识文档命令与折叠的交互、窄窗口下的约束裁剪。
- [x] 桌面手工验证（macOS）：无系统标题栏、红绿灯不压开关、列头可拖窗、开关可点。
- [x] 清理原型：删除 `apps/web/app/prototype/layout/page.tsx`。

# 共享列头重命名为 PageHeader 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把跨页面复用的列头组件从 `ChatHeader` 改名为 `PageHeader`，让名字反映它服务四个页面而非只服务对话页。

**Architecture:** 纯重命名，不改行为。`git mv` 移动文件 → 改组件内符号与 `data-testid` → 同步 4 个调用方的 import 与 JSX 标签 → 同步 5 个测试文件的 import / testid / describe。全程不动 props、默认值、class 与元素结构。

**Tech Stack:** Vite 8 + React 19 + TypeScript 5，Vitest 5 + Testing Library（jest-dom 经 `apps/web/src/test/setup.ts` 注入），路径别名 `@/` → `apps/web/src`。

**Spec:** `docs/superpowers/specs/2026-12-11-page-header-rename-design.md`

## Global Constraints

- 只重命名，不改行为：props 形状、默认副标题文案 `内容由大模型生成，请注意甄别`、`reserveTrafficLights ? 'pl-20' : 'pl-2'` 的 class 拼接、元素结构一律不动。
- 文件留在 `apps/web/src/components/workspace/`，不迁移目录。
- 用 `git mv` 保留文件历史，禁止删除重建。
- 不改 `docs/superpowers/plans|specs` 的历史存档引用，不改 `docs/superpowers/prototypes/sidebar-layout-router.html` 的 `.chat-header` CSS。
- 工作区已有未提交改动 `apps/web/src/features/chat/thread-sidebar.tsx`，任何 commit 都不得把它带进去。
- 每个 task 一次 commit。

## Review Focus

- `reserveTrafficLights` 为 true 时切 `pl-20`、否则 `pl-2` — 零测试覆盖，重命名时改乱 class 拼接顺序不会有任何测试报警。已知未覆盖，本次不补断言（用户决定只做重命名），靠 Step 2 人工核对不动 class。
- `subtitle=""` 时不渲染副标题 span（知识库 / 知识文档 / 占位页都这么传）— 现有用例只覆盖默认值，空串分支零覆盖。已知未覆盖，本次不补断言，靠 Step 2 人工核对不动 JSX 结构。
- 改名只落一半：符号改了但 `data-testid` 或某个调用方的 import 还留着旧名 — Task 1 Step 6 的 `rg` 清零校验会拦住。
- 误把 JSX 属性一起改名（`title` / `subtitle` / `leading` / `trailing` / `reserveTrafficLights`）— Task 1 Step 7 的 typecheck 会拦住。
- 顺手把文件移出 `components/workspace/` 或调整目录结构 — Task 1 Step 8 的 `git status` 检查会拦住。

---

### Task 1: 组件、调用方与测试全量重命名

**Files:**
- Rename: `apps/web/src/components/workspace/chat-header.tsx` → `apps/web/src/components/workspace/page-header.tsx`
- Rename: `apps/web/src/components/workspace/chat-header.test.tsx` → `apps/web/src/components/workspace/page-header.test.tsx`
- Modify: `apps/web/src/components/workspace/placeholder.tsx:3,30`
- Modify: `apps/web/src/components/workspace/placeholders.test.tsx:4,17,26`
- Modify: `apps/web/src/features/chat/chat-page.tsx:18,146`
- Modify: `apps/web/src/features/chat/chat-page.test.tsx:99,175`
- Modify: `apps/web/src/features/knowledge-base/knowledge-page.tsx:10,156`
- Modify: `apps/web/src/features/knowledge-base/knowledge-page.test.tsx:78`
- Modify: `apps/web/src/features/knowledge-base/document-page.tsx:4,113`
- Modify: `apps/web/src/app/app-shell.test.tsx:696`

**Interfaces:**
- Consumes: 无。
- Produces: `apps/web/src/components/workspace/page-header.tsx` 导出 `PageHeaderProps` 与 `PageHeader({ title: string; subtitle?: string; leading?: ReactNode; trailing?: ReactNode; reserveTrafficLights?: boolean })`，根元素 `<header data-testid="page-header">`。props 形状与默认值（`subtitle` 默认 `内容由大模型生成，请注意甄别`，`reserveTrafficLights` 默认 `false`）与改名前完全一致。

- [ ] **Step 1: 移动文件**

```bash
git mv apps/web/src/components/workspace/chat-header.tsx apps/web/src/components/workspace/page-header.tsx
git mv apps/web/src/components/workspace/chat-header.test.tsx apps/web/src/components/workspace/page-header.test.tsx
```

- [ ] **Step 2: 改组件内符号与 testid**

在 `apps/web/src/components/workspace/page-header.tsx` 内做三处替换：`ChatHeaderProps` → `PageHeaderProps`（第 7 行类型声明与第 23 行的 `}: ChatHeaderProps)` 注解）、第 17 行 `export function ChatHeader({` → `export function PageHeader({`、第 26 行 `data-testid="chat-header"` → `data-testid="page-header"`。`DEFAULT_SUBTITLE`、props 字段、JSX 结构与 class 一律不动。

- [ ] **Step 3: 改组件自身测试**

`apps/web/src/components/workspace/page-header.test.tsx`：第 4 行 `import { ChatHeader } from './chat-header'` → `import { PageHeader } from './page-header'`；第 6 行 `describe('ChatHeader', ...)` → `describe('PageHeader', ...)`；第 8、21 行 `<ChatHeader` → `<PageHeader`；第 10 行 `screen.getByTestId('chat-header')` → `screen.getByTestId('page-header')`。用例名与断言不动。

- [ ] **Step 4: 改四个调用方**

`placeholder.tsx`、`chat-page.tsx`、`knowledge-page.tsx`、`document-page.tsx` 各改两处：import 行的模块路径 `@/components/workspace/chat-header` → `@/components/workspace/page-header` 且具名导入 `ChatHeader` → `PageHeader`；JSX 开标签 `<ChatHeader` → `<PageHeader`。其余属性与闭合标签不动。

- [ ] **Step 5: 改其余四个测试文件**

`placeholders.test.tsx` 第 4 行 import 与第 26 行 `<ChatHeader title="x" />` 改成 `PageHeader`；`placeholders.test.tsx:17`、`chat-page.test.tsx:99`、`chat-page.test.tsx:175`、`knowledge-page.test.tsx:78`、`app-shell.test.tsx:696` 的 `screen.getByTestId('chat-header')` → `screen.getByTestId('page-header')`。

- [ ] **Step 6: 确认旧名在源码里清零**

Run: `rg -n "ChatHeader|chat-header" apps/web/src`
Expected: 无输出（退出码 1）。

- [ ] **Step 7: 跑测试、类型检查与 lint**

Run: `pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web lint`
Expected: 测试全绿；typecheck 无报错；lint 0 errors（存量 warning 数量不增加）。

- [ ] **Step 8: 提交**

```bash
git add docs/superpowers/specs/2026-12-11-page-header-rename-design.md docs/superpowers/plans/2026-12-11-page-header-rename.md
git add apps/web/src/components/workspace apps/web/src/app/app-shell.test.tsx
git add apps/web/src/features/chat/chat-page.tsx apps/web/src/features/chat/chat-page.test.tsx
git add apps/web/src/features/knowledge-base
git status --short
```

`git status --short` 必须只剩 ` M apps/web/src/features/chat/thread-sidebar.tsx`（既有改动，不提交）。确认后提交：

```bash
git commit -m "refactor(web): 共享列头 ChatHeader 更名为 PageHeader"
```

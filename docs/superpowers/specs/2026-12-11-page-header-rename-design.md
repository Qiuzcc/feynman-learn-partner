# 共享列头重命名为 PageHeader 设计

## 目标

把跨页面复用的列头组件从 `ChatHeader` 改名为 `PageHeader`，让名字反映它实际服务四个页面、而非只服务对话页这一历史遗留。

## 现状

- `apps/web/src/components/workspace/chat-header.tsx` 导出 `ChatHeader` 与 `ChatHeaderProps`，根元素 `data-testid="chat-header"`。
- 四个调用方里只有一个是对话页：
  - `apps/web/src/features/chat/chat-page.tsx`
  - `apps/web/src/features/knowledge-base/knowledge-page.tsx`
  - `apps/web/src/features/knowledge-base/document-page.tsx`
  - `apps/web/src/components/workspace/placeholder.tsx`（知识库 / 设置等整页占位）
- 五个测试文件按 `chat-header` testid 取节点：`apps/web/src/app/app-shell.test.tsx`、`apps/web/src/features/chat/chat-page.test.tsx`、`apps/web/src/features/knowledge-base/knowledge-page.test.tsx`、`apps/web/src/components/workspace/placeholders.test.tsx`、`apps/web/src/components/workspace/chat-header.test.tsx`。
- 上一轮目录重组的设计文档 `docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md` 显式把符号重命名推迟到后续（理由是避免文件移动与符号重命名混在同一改造中），并点名 `PageHeader` 作为候选。
- 全仓无 `PageHeader` / `page-header` 命名冲突。

## 范围

- `git mv`：`chat-header.tsx` → `page-header.tsx`，`chat-header.test.tsx` → `page-header.test.tsx`。
- 符号改名：`ChatHeader` → `PageHeader`，`ChatHeaderProps` → `PageHeaderProps`。
- testid 改名：`chat-header` → `page-header`，五个测试文件同步。
- 四个调用方的 import 路径与 JSX 标签同步。

## 非目标

- 不改 props 形状、不改默认副标题文案 `内容由大模型生成，请注意甄别`、不改样式与布局。
- 不把文件移出 `components/workspace/`（该目录定位即"跨页面共享的布局部件"）。
- 不改 `docs/superpowers/plans|specs` 里的历史存档引用，也不改 `docs/superpowers/prototypes/sidebar-layout-router.html` 的 `.chat-header` CSS（独立原型，与组件无关）。

## 方案选择

1. **`PageHeader`（采用）**：四个调用方都是页面级顶栏，语义正好；上一轮文档已预留此名，落地后文档与代码一致。
2. **`WorkspaceHeader`**：与 `components/workspace/` 目录及 `workspace-context` / `workspace-separator` 前缀对齐，但同目录 `panel-toggle` / `placeholder` 不带该前缀，一致性只做一半；且本项目 "workspace" 特指可拖拽分栏布局，该组件只是分栏里的一栏。
3. **`PanelHeader`**：对应 react-resizable-panels 的 `Panel`，贴合"列头"实现，但语义偏底层，页面读起来不如 `PageHeader` 直白。

## 实现约束

- 用 `git mv` 保留文件历史，不用删除重建。
- testid 与符号一起改，不留半改状态。
- 改完跑 `pnpm --filter web test`、`pnpm --filter web typecheck`、`pnpm --filter web lint` 三项全绿。

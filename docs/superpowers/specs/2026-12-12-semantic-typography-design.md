# 语义字号系统设计

- 日期：2026-12-12
- 状态：待评审
- 范围：`apps/web`
- 分支：`feat/theme-style-adjustment`

## 1. 背景与目标

全局三档字号已经建立，但组件仍直接使用 `text-xs`、`text-sm`、`text-base`、`text-lg` 等尺寸类。当前共有 36 个文件、193 处此类用法，导致以下问题：

- 侧栏入口和会话标题为 14px，消息正文为 16px，主导航比正文更小。
- 页面页头标题为 14px，设置页内标题为 18px，标题层级不一致。
- 新增元素需要自行决定尺寸类，容易继续产生不一致。

本次目标：

1. 建立语义字号 token，让组件表达“标题、正文、辅助信息、弱提示”而不是尺寸。
2. 侧栏入口、会话标题和主要控件与正文保持一致，使用 16px。
3. 页面标题和应用标题使用 18px，明确大于正文。
4. 迁移主界面典型元素，并增加 warn 级 lint 防止回潮。
5. 保持现有 90% / 100% / 110% 三档全局缩放不变。

## 2. 非目标

- 不修改字体族、字重规则、颜色体系或间距系统。
- 不迁移所有 assistant-ui 工具组件的内部字号；复杂工具 UI 暂保留尺寸刻度并通过 lint 例外隔离。
- 不改变 Markdown 内容内部的标题层级尺度。
- 不增加第四档全局字号或新的用户设置。
- 不修改 Agent、桌面端原生窗口或后端数据。

## 3. 语义刻度

在 `apps/web/src/globals.css` 的 `@theme inline` 中增加：

| 语义 token | 标准档 | 行高 | 用途 |
| --- | ---: | ---: | --- |
| `text-title` | 18px | 28px | 页面标题、应用标题、对话框标题 |
| `text-body` | 16px | 24px | 消息正文、侧栏入口、会话标题、输入框、主要控件、知识库表格 |
| `text-meta` | 14px | 20px | 辅助说明、次要控件、数量摘要 |
| `text-caption` | 12px | 16px | 分组标签、计数、弱提示、主题切换 |

实现方式：

```css
--text-title: var(--text-lg);
--text-title--line-height: var(--text-lg--line-height);
--text-body: var(--text-base);
--text-body--line-height: var(--text-base--line-height);
--text-meta: var(--text-sm);
--text-meta--line-height: var(--text-sm--line-height);
--text-caption: var(--text-xs);
--text-caption--line-height: var(--text-xs--line-height);
```

约束：

- 语义 token 引用现有尺寸 token，不复制字号值，保留单一数值来源。
- `text-2xs` 仅保留给高密度数字徽标，不作为通用 UI 字号。
- 消息段落可继续使用 `leading-relaxed` 覆盖行高，不改变现有阅读节奏。

## 4. 方案比较

### 方案 A：全量迁移 193 处尺寸类

优点：最彻底。缺点：改动面大，assistant-ui 工具组件回归风险高，且许多内部字号属于第三方式实现细节。本次不采用。

### 方案 B：语义层 + 典型元素迁移，本次采用

先迁移应用外壳、页头、消息正文、知识库、设置页和共享控件；复杂工具组件保留尺寸刻度并通过 lint 例外隔离。

优点：直接解决用户感知到的不一致，同时控制回归范围。缺点：assistant-ui 内部仍需在后续阶段继续收敛。

### 方案 C：只增加语义别名，不迁移现有元素

优点：改动最小。缺点：现有界面不会变化，也无法约束新增元素。本次不采用。

## 5. 迁移范围

### 5.1 应用外壳与侧栏

- 应用标题「费曼学习搭档」：`text-sm` → `text-title`。
- 新建会话、知识库入口、会话标题：`text-sm` → `text-body`。
- 「会话」标签、数量、时间分组：`text-xs` → `text-caption`。
- 主题切换：`text-xs` → `text-caption`。
- 设置图标按钮不依赖文字大小，保留现有尺寸类。

### 5.2 主区页头

- 页面标题：`text-sm` → `text-title`。
- 副标题：`text-xs` → `text-caption`。
- 会话标题和知识库标题因此统一为 18px。

### 5.3 聊天主界面

- 用户消息气泡：`text-base` → `text-body`。
- Assistant Markdown 容器：`text-base` → `text-body`。
- 输入框与消息编辑框：`text-base` → `text-body`。
- 消息操作栏、建议项等次要控件：`text-sm` → `text-meta`。
- 消息元信息、分支选择等弱提示：`text-xs` → `text-caption`。
- Markdown 标题层级继续使用尺寸刻度，不纳入语义迁移。

### 5.4 知识库

- 文档分类标签、搜索框、排序、文档表格和空状态：`text-sm` → `text-body`。
- 文档数量：`text-sm` → `text-meta`。
- 编辑器按钮和错误提示：`text-sm` → `text-body` 或 `text-meta`，按主次区分。
- 确认对话框标题：`text-base` → `text-title`；说明文字：`text-sm` → `text-meta`。

### 5.5 设置页

- 各页面标题：`text-lg` → `text-title`。
- 页面说明：`text-sm` → `text-meta`。
- 顶部标签、主要表单控件和主按钮：`text-sm` → `text-body`。
- 字段帮助文字、状态摘要：`text-xs` 或 `text-sm` → `text-meta` / `text-caption`。

### 5.6 共享 UI

- `Button` 默认尺寸：`text-sm` → `text-body`。
- `Button` 的 `xs` / `sm` 尺寸：`text-xs` → `text-meta`。
- `Textarea`：移除 `md:text-sm`，统一为 `text-body`，避免响应式字号突变。
- `Dialog` 标题：`text-base` → `text-title`；描述：`text-sm` → `text-meta`。
- `Avatar` 等共享组件按主次迁移为 `text-body` / `text-meta`。

### 5.7 知识文档面板

- 面板标题、主要操作和正文：迁移为 `text-title` / `text-body`。
- 步骤说明、时间、状态摘要：迁移为 `text-meta` / `text-caption`。
- 高密度数字徽标可保留 `text-2xs`。

## 6. Lint 防回潮

在现有 `no-restricted-syntax` warn 规则中增加对原始尺寸类的限制：

- 匹配 `text-2xs`、`text-xs`、`text-sm`、`text-base`、`text-lg`、`text-xl`、`text-2xl`。
- 提示文案：`请使用 text-title / text-body / text-meta / text-caption 语义字号`。
- 继续限制 `text-[...]` 任意值字号。

例外策略：

- `features/chat/assistant-ui/elements/markdown-text.tsx` 保留尺寸刻度，因为 Markdown 标题需要独立层级。
- assistant-ui 复杂工具组件（tool、reasoning、file、image、media player 等）暂保留尺寸刻度，通过 ESLint flat config 的局部 override 隔离。
- `thread.aui.tsx` 不加入例外，主消息界面持续受语义字号约束。
- 例外必须集中在配置中并注明原因，不使用大面积文件级 disable。

## 7. 文件边界

主要修改：

```text
apps/web/src/globals.css
apps/web/eslint.config.mjs
apps/web/src/app/app-sidebar.tsx
apps/web/src/components/workspace/page-header.tsx
apps/web/src/components/ui/button.tsx
apps/web/src/components/ui/textarea.tsx
apps/web/src/components/ui/dialog.tsx
apps/web/src/components/ui/avatar.tsx
apps/web/src/features/chat/conversation-list.tsx
apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx
apps/web/src/features/knowledge-base/*
apps/web/src/features/knowledge-doc/*
apps/web/src/features/settings/*
```

暂不迁移：

```text
apps/web/src/features/chat/assistant-ui/elements/markdown-text.tsx
apps/web/src/features/chat/assistant-ui/elements/tool-*.tsx
apps/web/src/features/chat/assistant-ui/elements/reasoning.tsx
apps/web/src/features/chat/assistant-ui/elements/file.tsx
apps/web/src/features/chat/assistant-ui/elements/image.tsx
apps/web/src/features/chat/assistant-ui/elements/media-player.tsx
apps/web/src/features/chat/assistant-ui/elements/surfaces.tsx
```

## 8. 验收标准

### 字号层级

- 标准档下，应用标题和页面标题为 18px。
- 侧栏入口、会话标题、消息正文、输入框和主要控件为 16px。
- 辅助说明为 14px，分组标签和弱提示为 12px。
- 小档和大档下上述比例同步缩放。

### 一致性

- 会话页头标题与知识库页头标题字号、字重保持一致。
- 侧栏知识库入口与会话标题字号一致。
- 设置页所有页面标题字号一致。
- 共享 Button、Textarea、Dialog 不再直接使用尺寸刻度。

### 防回潮

- 在主业务目录新增原始 `text-sm` / `text-base` 等类时，lint 发出 warn。
- Markdown 标题和复杂工具组件的既有例外不产生 warning。
- `text-[...]` 任意值字号仍然被 warn。

### 质量

- `pnpm --filter web test` 通过。
- `pnpm --filter web typecheck` 通过。
- `pnpm --filter web lint` 无 error。
- `pnpm --filter web build` 通过。
- Prettier 检查通过。
- 浏览器检查标准档、小档、大档下的侧栏、聊天、知识库和设置页，无裁切或布局回归。

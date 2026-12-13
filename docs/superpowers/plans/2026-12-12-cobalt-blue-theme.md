# 钴蓝主题与侧栏导航实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 按已确认的钴蓝设计规格改造 Web 主题 token、侧栏导航、会话选中态和共享页头，同时保持现有布局与交互行为不变。

**架构：** 在 `globals.css` 建立钴蓝与中性灰 token，并通过 `@theme inline` 暴露 `primary-soft`、`primary-hover`；`AppSidebar` 将新建会话槽位与知识库放入同一主导航；`ConversationList` 将选中背景提升到整行容器；`PageHeader` 固定为 60px。所有视觉改动复用现有组件，不新增页面或状态管理。

**技术栈：** React 19、TypeScript、Tailwind CSS 4、shadcn/ui、Base UI、Lucide React、TanStack Router、Vitest、Testing Library。

**规格：** `docs/superpowers/specs/2026-12-12-cobalt-blue-theme-design.md`

## 全局约束

- 默认使用 Inline Execution，不使用 worktree，除非用户明确要求。
- 每个任务完成并验证后提交一次，提交信息使用 Conventional Commits 中文 subject。
- 不编写 className、像素值、精确文案、样式 token 或源码文本类测试断言。
- 样式与布局改动使用浏览器视觉验收；自动化测试只覆盖路由、可访问名称、`aria-current`、点击回调、禁用态等行为。
- 保持侧栏 272px、分隔条 6px、对话列 704px、知识文档面板 480px。
- 保持桌面端非全屏且侧栏折叠时的 80px 红绿灯避位逻辑。
- 保持语义字号：标题 18px、正文 16px、辅助 14px、弱提示 12px。
- 主色只用于小面积亮点，不使用钴蓝填充大面积阅读背景。
- 浅色与深色模式都必须满足规格中的对比度要求。

## 文件结构

- 修改：`apps/web/src/globals.css`
  - 定义钴蓝、中性灰、`primary-soft`、`primary-hover`、ring 与 sidebar token。
  - 通过 `@theme inline` 暴露新颜色 token。
- 修改：`apps/web/src/components/workspace/page-header.tsx`
  - 共享页头高度固定为 60px，保留标题、副标题与左右槽位行为。
- 修改：`apps/web/src/app/app-sidebar.tsx`
  - 增加品牌 icon。
  - 将 `primaryAction` 槽位与知识库放入同一主导航。
  - 实现知识库选中态与导航 hover 样式。
- 修改：`apps/web/src/features/chat/new-conversation-button.tsx`
  - 从主按钮改为导航项样式，使用聊天气泡图标，不设置选中态。
- 修改：`apps/web/src/features/chat/conversation-list.tsx`
  - 选中背景应用到整行容器，移除按钮独立选中背景。
  - 保持运行中图标、重命名和删除操作的行为与层级。
- 测试：
  - `apps/web/src/app/app-sidebar.test.tsx`
  - `apps/web/src/features/chat/new-conversation-button.test.tsx`
  - `apps/web/src/features/chat/conversation-list.test.tsx`
  - `apps/web/src/components/workspace/page-header.test.tsx`

## 审查重点

1. 直接进入 `/knowledge` 或从会话切到知识库时，知识库必须显示 `aria-current="page"`；新建会话始终不能显示选中态。
2. 会话同时处于选中和运行中状态时，运行中图标必须保持在按钮之前，不能被选中背景遮挡或挤动。
3. 深色模式下，primary、primary-soft、muted-foreground 与 sidebar 的对比度必须满足规格。
4. 半屏且侧栏折叠时，页头加高到 60px 后仍必须保留 80px 左间距，不能重新被红绿灯覆盖。
5. 长会话标题与右侧操作图标同时出现时，标题必须继续截断，操作图标不能被推出行外。

---

### Task 1：建立钴蓝主题 token 并加高共享页头

**文件：**
- 修改：`apps/web/src/globals.css`
- 修改：`apps/web/src/components/workspace/page-header.tsx`
- 验证：`apps/web/src/components/workspace/page-header.test.tsx`

**接口：**
- 使用：现有 `--primary`、`--sidebar`、`--muted`、`--accent`、`--ring` 等 CSS token。
- 产出：新增 `--primary-soft`、`--primary-hover`，并新增 `--color-primary-soft`、`--color-primary-hover` 映射；`PageHeader` 输出固定 60px 高度。

- [ ] **步骤 1：按规格更新全局颜色 token**

在 `:root` 与 `.dark` 中按规格第 5 节设置钴蓝和中性灰。浅色模式至少使用：

- `--background: #ffffff`
- `--foreground: #20222b`
- `--sidebar: #f5f6fb`
- `--muted`、`--secondary`、`--accent`: `#eef0f8`
- `--muted-foreground: #686d7a`
- `--border`、`--input`: `#e4e6eb`
- `--primary: #1d4ed8`
- `--primary-hover: #1e40af`
- `--primary-soft: #e9edff`
- `--primary-foreground: #ffffff`
- `--ring: #1d4ed8`

深色模式至少使用：

- `--background: #191b20`
- `--foreground: #f1f2f6`
- `--sidebar: #1c1f2b`
- `--muted`、`--secondary`、`--accent`: `#282b33`
- `--muted-foreground: #a0a5b2`
- `--border`、`--input`: `#343843`
- `--primary: #a5b4fc`
- `--primary-hover: #c7d2fe`
- `--primary-soft: #292d49`
- `--primary-foreground: #171a2c`
- `--ring: #a5b4fc`

同步对齐 `--sidebar-primary`、`--sidebar-primary-foreground`、`--sidebar-ring`。保留 `--destructive` 和图表配色不变。

- [ ] **步骤 2：在 `@theme inline` 暴露新 token**

增加：

```css
--color-primary-soft: var(--primary-soft);
--color-primary-hover: var(--primary-hover);
```

确保 `bg-primary-soft`、`text-primary`、`hover:bg-primary-hover`、`ring-ring` 等语义类可被 Tailwind 正确生成。

- [ ] **步骤 3：将共享页头高度改为 60px**

修改 `apps/web/src/components/workspace/page-header.tsx` 的根类，把 `h-12` 替换为固定 `h-[60px]`。保留 `shrink-0`、`border-b`、左右槽位、标题截断和 `reserveTrafficLights` 条件。

- [ ] **步骤 4：运行页头行为测试与 Web 类型检查**

运行：

```bash
pnpm --filter web test page-header.test.tsx
pnpm --filter web typecheck
```

预期：页头槽位行为测试通过，TypeScript 无错误。

- [ ] **步骤 5：构建桌面 Web 产物**

运行：

```bash
pnpm --filter web build:desktop
```

预期：构建成功，Tailwind 生成 primary-soft 与 primary-hover 相关类，无 CSS 编译错误。

- [ ] **步骤 6：浏览器视觉验收**

启动 `DESKTOP_BUILD=1 pnpm dev`，分别检查浅色与深色模式：

- 主背景保持白或深灰，侧栏带轻微钴蓝灰调。
- primary 只出现在链接、焦点、发送按钮等小面积位置。
- 页头高度为 60px，标题与副标题不拥挤。
- 半屏且侧栏折叠时，页头左间距仍为 80px。

- [ ] **步骤 7：提交**

```bash
git add apps/web/src/globals.css apps/web/src/components/workspace/page-header.tsx
git commit -m "feat(web): 引入钴蓝主题并加高页头"
```

---

### Task 2：重构侧栏品牌区与主导航

**文件：**
- 修改：`apps/web/src/app/app-sidebar.tsx`
- 修改：`apps/web/src/features/chat/new-conversation-button.tsx`
- 测试：`apps/web/src/app/app-sidebar.test.tsx`
- 测试：`apps/web/src/features/chat/new-conversation-button.test.tsx`

**接口：**
- 使用：任务 1 的 `primary-soft`、`primary`、`accent`、`foreground` token。
- 保留：`AppSidebarProps.primaryAction: ReactNode`，`AppShell` 无需修改。
- 产出：`AppSidebar` 输出带 `aria-label="主导航"` 的导航容器；`NewConversationButton` 保持 `pending`、`onNew` 接口。

- [ ] **步骤 1：编写主导航结构失败测试**

在 `apps/web/src/app/app-sidebar.test.tsx` 的 `renders global zones and injected slots` 中增加：

```tsx
const mainNav = within(top).getByRole('navigation', { name: '主导航' })
expect(
  within(mainNav).getByRole('button', { name: 'Primary action' }),
).toBeInTheDocument()
expect(
  within(mainNav).getByRole('button', { name: '知识库' }),
).toBeInTheDocument()
expect(
  screen.getByRole('button', { name: 'Primary action' }),
).not.toHaveAttribute('aria-current')
```

- [ ] **步骤 2：运行测试，确认失败**

运行：

```bash
pnpm --filter web test app-sidebar.test.tsx
```

预期：失败，当前 `AppSidebar` 没有 `aria-label="主导航"` 的导航容器。

- [ ] **步骤 3：在 `NewConversationButton` 中增加无选中态行为断言**

在 `apps/web/src/features/chat/new-conversation-button.test.tsx` 的点击用例中增加：

```tsx
expect(
  screen.getByRole('button', { name: '新建会话' }),
).not.toHaveAttribute('aria-current')
```

该断言用于防止后续把新建会话误改成路由选中项。

- [ ] **步骤 4：重构 `AppSidebar` 品牌区与主导航**

在 `apps/web/src/app/app-sidebar.tsx` 中：

- 在“费曼学习搭档”左侧增加 28×28px、圆角 9px 的 `brand-mark`，使用 `Sparkles` 图标，背景 `bg-primary-soft`，图标 `text-primary`。
- 删除独立的 `sidebar-actions` 包裹层。
- 使用 `<nav aria-label="主导航">` 同时承载 `{primaryAction}` 与知识库按钮。
- 知识库默认文字 `text-foreground`，图标 `text-muted-foreground`。
- 知识库 hover 使用 `hover:bg-accent hover:text-foreground`。
- 知识库选中使用 `bg-primary-soft text-primary font-medium`，图标同步 `text-primary`。
- 保持 `aria-current={pathname === '/knowledge' ? 'page' : undefined}`。
- 导航容器底部保留分隔线。

- [ ] **步骤 5：将 `NewConversationButton` 改为导航项**

在 `apps/web/src/features/chat/new-conversation-button.tsx` 中：

- 使用 `variant="ghost"`，移除主按钮实色背景。
- 使用 `MessageCircle` 聊天气泡图标，不再使用 `Plus`。
- 设置 `w-full justify-start gap-2 px-2 py-1.5 text-body font-normal text-foreground`。
- hover 使用 `hover:bg-accent hover:text-foreground`。
- 不添加 `active`、`aria-current` 或选中态逻辑。
- 保留 `pending` 禁用行为与 `onNew` 回调。

- [ ] **步骤 6：运行侧栏与新建会话测试**

运行：

```bash
pnpm --filter web test app-sidebar.test.tsx new-conversation-button.test.tsx
```

预期：主导航结构、知识库路由选中、新建会话回调与禁用态全部通过。

- [ ] **步骤 7：运行相关集成测试与类型检查**

运行：

```bash
pnpm --filter web test app-shell.test.tsx
pnpm --filter web typecheck
```

预期：现有新建会话、知识库路由切换和设置路由行为不回归。

- [ ] **步骤 8：浏览器视觉验收**

检查：

- 品牌 icon 与标题水平对齐。
- 新建会话与知识库位于同一导航区，高度、圆角、图标尺寸一致。
- 主导航文字深于会话记录。
- 知识库选中时显示浅钴蓝背景与钴蓝文字/图标。
- 新建会话永远没有选中背景。
- 两个导航项 hover 都有浅灰背景反馈。

- [ ] **步骤 9：提交**

```bash
git add apps/web/src/app/app-sidebar.tsx apps/web/src/features/chat/new-conversation-button.tsx apps/web/src/app/app-sidebar.test.tsx apps/web/src/features/chat/new-conversation-button.test.tsx
git commit -m "feat(web): 重构侧栏品牌与主导航"
```

---

### Task 3：优化会话选中态并完成整分支验证

**文件：**
- 修改：`apps/web/src/features/chat/conversation-list.tsx`
- 测试：`apps/web/src/features/chat/conversation-list.test.tsx`

**接口：**
- 使用：任务 1 的 `primary-soft`、`sidebar`、`accent`、`foreground` token。
- 保留：`ConversationListProps`、`RunningIndicator`、重命名与删除行为不变。
- 产出：选中会话的整行容器显示浅钴蓝背景，选择按钮不再单独填充背景。

- [ ] **步骤 1：运行现有会话列表测试作为行为基线**

运行：

```bash
pnpm --filter web test conversation-list.test.tsx
```

预期：分组、选择、重命名、删除、禁用态、运行中图标与编辑态测试全部通过。本任务只调整样式，不新增 className 或像素断言。

- [ ] **步骤 2：将会话选中背景应用到整行**

在 `apps/web/src/features/chat/conversation-list.tsx` 中：

- 在当前会话行容器上，当 `isSelected` 为 true 时增加 `bg-primary-soft/65`。
- 非选中行保留 `hover:bg-accent`；选中行不因 hover 切换成普通 accent。
- 从会话选择按钮上移除 `isSelected && 'bg-accent'`。
- 选中按钮保留 `font-medium`，文字颜色使用 `text-foreground`。
- 不添加左侧竖条、边框或 pseudo-element。
- 保持 `RunningIndicator` 位于按钮之前，保持 16px 尺寸与现有动画。
- 保持行操作在选中、hover、focus-within 时显示。

- [ ] **步骤 3：运行会话列表与运行中图标测试**

运行：

```bash
pnpm --filter web test conversation-list.test.tsx
pnpm --filter web test app-shell.test.tsx
```

预期：会话选择、运行中图标、重命名删除和整壳集成行为全部通过。

- [ ] **步骤 4：运行 Web 完整验证**

运行：

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build:desktop
```

预期：Web 测试全绿，类型检查、lint、桌面构建通过。

- [ ] **步骤 5：浏览器组合状态验收**

启动 `DESKTOP_BUILD=1 pnpm dev`，逐项检查：

- 选中且运行中的会话：整行浅蓝高亮，无左侧竖条，运行中图标清晰且不位移。
- 长标题会话：标题截断，重命名与删除图标不被挤出。
- 知识库选中与新建会话 hover：状态与任务 2 一致。
- 浅色、深色、宽屏、半屏、侧栏折叠：无横向溢出、无遮挡。
- 页头 60px，标题、副标题、左右开关布局正常。
- 设置页、知识库、文档页共享页头高度一致。

- [ ] **步骤 6：运行根级测试与格式检查**

运行：

```bash
pnpm test
pnpm format:check
git diff --check
```

预期：Agent、Web、Desktop 测试全部通过，格式与差异检查通过。

- [ ] **步骤 7：提交**

```bash
git add apps/web/src/features/chat/conversation-list.tsx
git commit -m "fix(web): 优化会话选中态与运行中图标层级"
```

---

## 最终审查

- 使用 `superpowers:requesting-code-review` 对计划 BASE 到 HEAD 的变更进行只读审查；若最终交付整分支，则审查范围扩展到 `main..HEAD`。
- 重点核对：token 是否只在允许范围使用、导航选中语义、运行中图标层级、60px 页头与红绿灯避位、长标题截断。
- Critical 与 Important 问题修复后重新运行 Web 完整验证；Minor 记录到 SDD 账本并在交付时列出。
- 不因样式改动新增文案、尺寸、className 或 token 断言测试。

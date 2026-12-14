# 新会话欢迎页 Hero（方案 D）实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 新会话欢迎页展示「费曼学习法」Hero（方案 D 单行流程），草稿态去掉标题栏、保留悬浮左栏开关与窗口拖拽能力。

**架构：** Hero 替换 `thread.aui.tsx` 内的 `ThreadWelcome`（渲染时机不变）；`ChatPage` 按 `isDraft` 分支渲染 PageHeader 或「悬浮开关 + 透明拖拽条」。命令名从 slash 弹层导出常量复用，两处文案永远一致。

**技术栈：** React 19 + assistant-ui + Tailwind v4（主题 token）+ lucide-react；测试 vitest + @testing-library/react。

**规格：** `docs/superpowers/specs/2026-12-14-welcome-hero-design.md`（已批准，执行者需通读）

## 全局约束

- 主标题文案：`费曼学习法 · 从问题到理解`；副标题：`把好奇变成结构化知识，再用自己的话讲清楚`；胶囊小字：`大纲 → 文档，自动完成`（逐字，不加其它小字）。
- 命令名不硬编码：导出 `KNOWLEDGE_DOC_COMMAND_LABEL = '生成知识文档'`，Hero 渲染 `/` + 常量。
- 样式只用主题 token（primary / primary-soft / muted-foreground 等），禁止写死颜色。
- 测试断言行为与契约：不逐字断言两句营销文案，不锁定样式类名与尺寸（让位行为用 data 属性断言）。
- 暂存区中 `thread.aui.tsx` 的 placeholder 改动（`问点什么，或输入 / 唤起命令…`）是用户所做，随任务 1 一并提交。
- commit message 用 Conventional Commits，中文 subject；每个任务一次 commit。
- 本 plan 未经用户确认前不提交任何 commit。

## 审查重点

1. 首条消息发出后 draft → 真实会话：标题栏恢复、悬浮开关与拖拽条卸载，无残留（任务 2 测试）。
2. 非草稿的空会话：Hero 与标题栏同时出现，互不干扰（任务 2 测试）。
3. 桌面窗口化 + 侧栏折叠：悬浮开关让位红绿灯，规则与 PageHeader 一致（任务 2 测试）。
4. 草稿态拖拽条不遮挡交互：开关在拖拽条之上且 no-drag（任务 2 测试开关可点击）。
5. 窄屏流程行换行不溢出（flex-wrap，任务 3 手动验证）。

---

### Task 1：Hero 组件 + 命令名常量

**文件：**
- 修改：`apps/web/src/features/chat/assistant-ui/elements/slash-command.aui.tsx`（导出常量）
- 修改：`apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx:443-449`（`ThreadWelcome`，并导出）
- 创建：`apps/web/src/features/chat/assistant-ui/elements/thread-welcome.test.tsx`

**接口：**
- 产出：`export const KNOWLEDGE_DOC_COMMAND_LABEL = '生成知识文档'`（slash-command.aui.tsx，`KNOWLEDGE_DOC_ITEM.label` 改为引用它）；`export const ThreadWelcome: FC`（thread.aui.tsx，原默认欢迎组件，签名不变）。
- 使用：无前置任务。

- [ ] **步骤 1：编写失败测试**（thread-welcome.test.tsx，直接渲染组件，参照 context-breakdown.test.tsx 的纯渲染模式）

```tsx
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ThreadWelcome } from './thread.aui'
import { KNOWLEDGE_DOC_COMMAND_LABEL } from './slash-command.aui'

describe('ThreadWelcome', () => {
  it('renders the learning flow with the slash command capsule', () => {
    render(<ThreadWelcome />)
    const flow = screen.getByRole('list', { name: '使用流程' })
    expect(within(flow).getByText('提问')).toBeInTheDocument()
    expect(within(flow).getByText('费曼复述')).toBeInTheDocument()
    expect(
      within(flow).getByText(`/${KNOWLEDGE_DOC_COMMAND_LABEL}`),
    ).toBeInTheDocument()
  })
})
```

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter web test src/features/chat/assistant-ui/elements/thread-welcome.test.tsx`
预期：失败（`ThreadWelcome` 未导出 / 找不到「使用流程」列表）。

- [ ] **步骤 3：实现**

slash-command.aui.tsx：新增导出 `KNOWLEDGE_DOC_COMMAND_LABEL`，`KNOWLEDGE_DOC_ITEM.label` 引用常量。

thread.aui.tsx：`ThreadWelcome` 加 `export`，内容替换为（Tailwind 类按 spec「改动设计 1」；结构如下，图标 lucide `MessageCircleQuestion` / `ArrowRight` / `Mic`，均 `aria-hidden`）：

```tsx
<div className="aui-thread-welcome-root mb-6 flex flex-col items-center gap-1 px-2 text-center fade-in slide-in-from-bottom-1 animate-in fill-mode-both duration-200">
  <p className="text-title font-semibold tracking-tight">费曼学习法 · 从问题到理解</p>
  <p className="text-meta text-muted-foreground">把好奇变成结构化知识，再用自己的话讲清楚</p>
  <ol aria-label="使用流程" className="mt-4 flex flex-wrap items-center justify-center gap-2 text-meta font-medium">
    {/* li 提问（图标+文案）→ li 箭头（aria-hidden + role="presentation"）→ li 命令胶囊 → li 箭头 → li 费曼复述 */}
  </ol>
</div>
```

命令胶囊 li 内：`<code>` 渲染 `/` + `KNOWLEDGE_DOC_COMMAND_LABEL`（mono 芯片样式）+ `<span>` 小字 `大纲 → 文档，自动完成`；胶囊与芯片的精确类名见 spec。列表去默认序号样式（`list-none`）。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter web test src/features/chat/assistant-ui/elements/thread-welcome.test.tsx`
预期：通过。另跑 `pnpm --filter web test src/features/chat/assistant.slash.test.tsx` 确认 slash 弹层无回归。

- [ ] **步骤 5：提交（含用户的 placeholder 改动）**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/slash-command.aui.tsx \
  apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx \
  apps/web/src/features/chat/assistant-ui/elements/thread-welcome.test.tsx
git commit -m "feat(chat): 新会话欢迎页展示费曼学习法 Hero 与命令流程" \
  -m "- 欢迎语替换为方案 D：标题 + 副标题 + 单行流程（命令胶囊标注 workflow 范围）
- 命令名导出常量与 slash 弹层复用
- 一并提交输入框 placeholder 文案更新（用户改动）"
```

### Task 2：草稿态去标题栏 + 悬浮开关 + 拖拽条

**文件：**
- 修改：`apps/web/src/features/chat/chat-page.tsx:138-172`（对话列容器与 PageHeader 分支）
- 测试：`apps/web/src/features/chat/chat-page.test.tsx`

**接口：**
- 使用：任务 1 无依赖；复用现有 `PanelToggle`（props：`side/collapsed/onToggle`）与 `useDesktopTrafficLightInset(sidebarCollapsed): boolean`。
- 产出：草稿态 DOM 契约——`data-testid="draft-toolbar"`（悬浮开关容器，带 `data-traffic-inset="true|false"`）、`data-testid="draft-drag-region"`（拖拽条）；非草稿态无这两个节点、`page-header` 照常。

- [ ] **步骤 1：编写失败测试**

chat-page.test.tsx 改动：
1. `renderRoute` 增加可选第二参数 `options?: { initialEntries?: string[]; sidebarCollapsed?: boolean; onToggleSidebar?: () => void }`，默认值保持现状（`['/chat/thread-a']` / `false` / noop），现有调用不动。
2. 顶部 `vi.mock('@/components/workspace/use-desktop-traffic-light-inset', ...)`，用 `vi.hoisted` 的 `inset` 标志控制返回値（默认 false），`beforeEach` 重置。
3. 新增 `draftValue()`：`createValue({ loadedThreadId: 'new', activeRuntimeKey: 'draft:1', records: [{ runtimeKey: 'draft:1', threadId: 'new', runtime: activeRuntime, isRunning: false, initialMessages: [], initialPage: { hasMore: false, nextCursor: null } }] })`（`DRAFT_THREAD_ID` 从 conversations-provider 导入使用）。

新增用例（describe 内）：

```tsx
it('hides the page header in draft and keeps the sidebar toggle working', async () => {
  const onToggleSidebar = vi.fn()
  const user = userEvent.setup()
  await renderRoute(draftValue(), {
    initialEntries: ['/chat/new'],
    onToggleSidebar,
  })
  expect(screen.queryByTestId('page-header')).not.toBeInTheDocument()
  expect(screen.getByTestId('draft-drag-region')).toBeInTheDocument()
  const toggle = screen.getByRole('button', { name: '收起会话栏' })
  await user.click(toggle)
  expect(onToggleSidebar).toHaveBeenCalledTimes(1)
})

it('restores the page header and removes draft chrome after the first message', async () => {
  const view = await renderRoute(draftValue(), { initialEntries: ['/chat/new'] })
  expect(screen.queryByTestId('page-header')).not.toBeInTheDocument()
  view.rerenderUi(/* 同现有用例的 Provider 包裹 */ createValue())
  expect(screen.getByTestId('page-header')).toBeInTheDocument()
  expect(screen.queryByTestId('draft-toolbar')).not.toBeInTheDocument()
  expect(screen.queryByTestId('draft-drag-region')).not.toBeInTheDocument()
})

it('shows header and hero chrome independently for a non-draft empty thread', async () => {
  await renderRoute(createValue())
  expect(screen.getByTestId('page-header')).toBeInTheDocument()
  expect(screen.queryByTestId('draft-toolbar')).not.toBeInTheDocument()
})

it('marks the draft toggle to reserve traffic lights when inset applies', async () => {
  inset.value = true // hoisted 标志
  await renderRoute(draftValue(), {
    initialEntries: ['/chat/new'],
    sidebarCollapsed: true,
  })
  expect(screen.getByTestId('draft-toolbar')).toHaveAttribute('data-traffic-inset', 'true')
})
```

- [ ] **步骤 2：运行确认失败**

运行：`pnpm --filter web test src/features/chat/chat-page.test.tsx`
预期：新增 4 例失败（draft 下 page-header 仍渲染、draft-toolbar 不存在）。

- [ ] **步骤 3：实现 chat-page.tsx**

- 对话列容器 `flex h-full min-w-0 flex-col` 加 `relative`。
- `isDraft` 为真：不渲染 `PageHeader`，改渲染两个兄弟节点：
  - 拖拽条：`<div data-testid="draft-drag-region" aria-hidden className="absolute inset-x-0 top-0 z-10 h-10 [-webkit-app-region:drag]" />`
  - 开关容器：`<div data-testid="draft-toolbar" data-traffic-inset={reserveTrafficLights} className={cn('absolute top-2.5 z-20', reserveTrafficLights ? 'left-20' : 'left-2.5')}><PanelToggle side="left" collapsed={sidebarCollapsed} onToggle={onToggleSidebar} /></div>`
- `isDraft` 为假：现有 `PageHeader` 分支原样保留。

- [ ] **步骤 4：运行确认通过**

运行：`pnpm --filter web test src/features/chat/chat-page.test.tsx`
预期：全部通过（含既有用例回归）。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/chat-page.tsx apps/web/src/features/chat/chat-page.test.tsx
git commit -m "feat(chat): 新会话草稿态隐藏标题栏，保留悬浮左栏开关与窗口拖拽区"
```

### Task 3：全量回归与手动验证

**文件：** 无新增（如验证发现问题，修复落在对应文件并单独提交）。

- [ ] **步骤 1：全量检查**

运行：`pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web lint`
预期：全部通过，无新增告警。

- [ ] **步骤 2：手动验证（`pnpm --filter web dev`）**

清单：新会话 Hero 三层结构与文案；浅/暗主题配色；窄窗口流程行换行不溢出；侧栏开关可折叠/展开；输入 `/` 弹层命令名与胶囊一致；发首条消息后 Hero 消失（spec 回归项：有消息后 welcome 不渲染）、标题栏（含免责小字）恢复、悬浮开关消失；已有会话页无变化。

- [ ] **步骤 3：收尾**

无代码改动则无提交；有修复则 `fix(chat): ...` 单独提交。向用户汇报验证结果与证据。
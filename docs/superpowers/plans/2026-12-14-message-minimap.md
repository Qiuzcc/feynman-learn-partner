# 会话页右侧消息缩略轨实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 在现有 Web 会话页中实现与已确认原型一致的右侧消息缩略轨，包括固定间距横条、摘要预览、虚拟列表跳转和超长会话聚合。

**架构：** 在 `ThreadRoot` 内挂载 `MessageMinimap`，通过 `VirtualMessageList` 暴露的最小控制器调用 `virtualizer.scrollToIndex`。横条列表只订阅消息 id / role 结构，正文在预览打开时才读取，避免流式输出导致整条轨道重渲染。

**技术栈：** TypeScript、React 19、Assistant UI 0.15、`@tanstack/react-virtual`、Tailwind CSS、Vitest、Testing Library。

**规格：** `docs/superpowers/specs/2026-12-14-message-minimap-design.md`

## 全局约束

- 显示条件：用户/助手消息数量 `>= 2`，且 `viewport.scrollHeight > viewport.clientHeight + 1`。
- 一轮问答对应一根横条；横条高度 `3px`，固定间隔 `8px`。
- 普通宽度 `7px`，悬停/聚焦/选中宽度 `11px`；用户段 `38%`，模型段 `62%`。
- 不绘制选区框，不按消息高度拉伸横条。
- 横条数量上限 `48`；轨道不足时按 `min(48, floor((railHeight - 3) / 8) + 1)` 继续降低。
- 预览卡片只有用户消息标题与模型消息摘要，无标签、编号、分割线或操作提示。
- 用户标题最多 `72` 个码点，模型摘要最多 `240` 个码点。
- 对话列宽度 `< 420px` 时隐藏轨道，显示降级按钮。
- 选中状态按消息 id 保存；历史 prepend 后不得错位。
- 跳转必须使用 `virtualizer.scrollToIndex(index, { align: 'start' })`，不得使用 `scrollIntoView`。
- 不为屏幕外消息创建 DOM；横条 DOM 始终不超过 `48`。
- 不为文案、尺寸、间距或样式类名编写锁定测试；视觉值通过浏览器计算样式和截图验收。
- 所有提交信息使用 Conventional Commits，中文 subject。

## 审查重点

- 历史分页 prepend 后，选中横条仍对应原消息 id，而不是跳到新的索引位置。
- 流式输出期间，横条列表不得随每个 token 重渲染；只有打开的预览摘要允许更新。
- Composer footer 高度变化或原生滚动条出现时，缩略轨不得遮挡输入区或滚动条。
- 对话列变窄或知识文档面板展开时，应正确降级为按钮，不能挤压消息内容。
- 超长会话聚合后，点击任意横条必须跳到该段第一轮，且横条数量始终受控。

---

### Task 1：消息轮次投影、聚合与可见性纯逻辑

**文件：**
- 创建：`apps/web/src/features/chat/message-rail.ts`
- 测试：`apps/web/src/features/chat/message-rail.test.ts`

**接口：**
- 产出：
  - `export type MessageRailMessage = { id: string; role: string }`
  - `export type MessageRailTurn = { id: string; messageIndex: number; messageIds: string[] }`
  - `export type MessageRailBar = { id: string; turnIndex: number; messageIndex: number; turnCount: number }`
  - `export type MessageMinimapController = { jumpToMessageIndex: (index: number) => void }`
  - `export const MESSAGE_RAIL_GAP = 8`
  - `export const MESSAGE_RAIL_MAX_BARS = 48`
  - `export function projectMessageTurns(messages: readonly MessageRailMessage[]): MessageRailTurn[]`
  - `export function aggregateMessageTurns(turns: readonly MessageRailTurn[], maxBars: number): MessageRailBar[]`
  - `export function getMessageRailMaxBars(railHeight: number): number`
  - `export function shouldShowMessageMinimap(messageCount: number, scrollHeight: number, clientHeight: number): boolean`
  - `export function summarizeMessageParts(parts: readonly { type: string; text?: string }[], maxLength: number): string`

- [ ] **步骤 1：编写失败测试**

在 `message-rail.test.ts` 中覆盖：

```ts
expect(projectMessageTurns([
  { id: 'u1', role: 'user' },
  { id: 'a1', role: 'assistant' },
  { id: 'a2', role: 'assistant' },
  { id: 'u2', role: 'user' },
  { id: 'a3', role: 'assistant' },
])).toEqual([
  { id: 'u1', messageIndex: 0, messageIds: ['u1', 'a1', 'a2'] },
  { id: 'u2', messageIndex: 3, messageIds: ['u2', 'a3'] },
])

expect(projectMessageTurns([
  { id: 'a1', role: 'assistant' },
  { id: 'u1', role: 'user' },
])).toEqual([
  { id: 'a1', messageIndex: 0, messageIds: ['a1'] },
  { id: 'u1', messageIndex: 1, messageIds: ['u1'] },
])

expect(shouldShowMessageMinimap(1, 2000, 600)).toBe(false)
expect(shouldShowMessageMinimap(2, 600, 600)).toBe(false)
expect(shouldShowMessageMinimap(2, 601, 600)).toBe(true)

expect(getMessageRailMaxBars(379)).toBe(48)
expect(getMessageRailMaxBars(100)).toBe(13)

expect(summarizeMessageParts([
  { type: 'text', text: '  第一行\n\n第二行  ' },
  { type: 'text', text: '第三行' },
], 72)).toBe('第一行 第二行第三行')
```

聚合测试使用 120 个连续轮次：

```ts
const turns = Array.from({ length: 120 }, (_, index) => ({
  id: `u${index}`,
  messageIndex: index * 2,
  messageIds: [`u${index}`, `a${index}`],
}))

const bars = aggregateMessageTurns(turns, 48)
expect(bars.length).toBeLessThanOrEqual(48)
expect(bars[0]).toMatchObject({ turnIndex: 0, messageIndex: 0, turnCount: 3 })
expect(bars.at(-1)?.messageIndex).toBe(234)
```

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/web test src/features/chat/message-rail.test.ts`
预期：失败，模块或导出不存在。

- [ ] **步骤 3：实现纯逻辑**

在 `message-rail.ts` 中实现：

- `projectMessageTurns` 按 `user` 开始新轮次，连续 `assistant` 归入当前轮次；其他角色忽略。
- `aggregateMessageTurns` 使用 `step = ceil(turns.length / maxBars)`，从 `0` 开始按 `step` 取样，`turnCount` 记录该段覆盖的轮次数。
- `getMessageRailMaxBars` 按固定 `8px` 间隔计算，并至少返回 `1`。
- `shouldShowMessageMinimap` 同时检查消息数量和真实溢出。
- `summarizeMessageParts` 只拼接 `text` part，归一化空白，并按码点截断。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/web test src/features/chat/message-rail.test.ts`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/message-rail.ts apps/web/src/features/chat/message-rail.test.ts
git commit -m "feat(chat): 增加消息缩略轨投影与聚合逻辑"
```

---

### Task 2：为虚拟列表暴露最小跳转控制器

**文件：**
- 修改：`apps/web/src/features/chat/assistant-ui/elements/virtual-message-list.tsx`
- 测试：`apps/web/src/features/chat/assistant-ui/elements/virtual-message-list.test.ts`

**接口：**
- 使用：任务 1 的 `MessageMinimapController`。
- `VirtualMessageListProps` 新增：
  - `navigationRef: RefObject<MessageMinimapController | null>`
- 产出：组件挂载后 `navigationRef.current.jumpToMessageIndex(index)` 可调用；卸载后恢复为 `null`。

- [ ] **步骤 1：编写失败测试**

在 `virtual-message-list.test.ts` 中增加控制器测试。 mock `useVirtualizer` 返回带 `scrollToIndex` 的对象，渲染 `VirtualMessageList` 后断言：

```ts
const scrollToIndex = vi.fn()
const navigationRef = { current: null }

render(<VirtualMessageList {...props} navigationRef={navigationRef} />)

navigationRef.current?.jumpToMessageIndex(7)
expect(scrollToIndex).toHaveBeenCalledWith(7, { align: 'start' })

unmount()
expect(navigationRef.current).toBeNull()
```

同时保留现有 `computePrependScrollTop` 测试。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/web test src/features/chat/assistant-ui/elements/virtual-message-list.test.ts`
预期：失败，`navigationRef` 未被写入。

- [ ] **步骤 3：实现控制器**

在 `VirtualMessageList` 中：

- 接收 `navigationRef`。
- 使用 `useLayoutEffect` 写入 `jumpToMessageIndex`，内部调用 `virtualizer.scrollToIndex(index, { align: 'start' })`。
- effect 清理时仅清空自己写入的引用。
- 不改变现有 `idsKey`、初始定位、prepend 补偿和自动补页逻辑。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/web test src/features/chat/assistant-ui/elements/virtual-message-list.test.ts`
预期：新旧测试全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/virtual-message-list.tsx apps/web/src/features/chat/assistant-ui/elements/virtual-message-list.test.ts
git commit -m "feat(chat): 为虚拟消息列表暴露缩略轨跳转接口"
```

---

### Task 3：实现缩略轨展示组件与预览

**文件：**
- 创建：`apps/web/src/features/chat/assistant-ui/elements/message-minimap.aui.tsx`
- 测试：`apps/web/src/features/chat/assistant-ui/elements/message-minimap.aui.test.tsx`

**接口：**
- 使用：任务 1 的 `MessageRailBar`、`MessageRailTurn`、`MESSAGE_RAIL_GAP`、`getMessageRailMaxBars`、`shouldShowMessageMinimap`。
- 产出：
  - `export type MessageMinimapProps = { viewport: HTMLDivElement | null; navigationRef: RefObject<MessageMinimapController | null> }`
  - `export const MessageMinimap: FC<MessageMinimapProps>`
  - 内部可测试组件 `MessageMinimapTrack`，props 为 `{ bars, selectedId, onSelect, onPreview }`。

- [ ] **步骤 1：编写失败测试**

在 `message-minimap.aui.test.tsx` 中覆盖：

- `MessageMinimapTrack` 渲染的按钮数量等于传入的 `bars.length`。
- 120 轮聚合后按钮数量不超过 48。
- 点击按钮调用 `onSelect(bar.messageIndex)`，并触发 `aria-pressed` 选中态。
- 传入新的 bars 数组但消息 id 不变时，按钮 DOM 身份保持稳定。
- 历史 prepend 后重新传入 bars，`selectedId` 仍对应同一个按钮的 `aria-pressed`。
- 预览组件只渲染用户摘要与模型摘要两个内容区块，不渲染标签、编号或分割线。
- 可见性纯函数已有阈值测试；组件在 `shouldShowMessageMinimap` 为 false 时不渲染轨道。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm -C apps/web test src/features/chat/assistant-ui/elements/message-minimap.aui.test.tsx`
预期：失败，组件不存在。

- [ ] **步骤 3：实现组件**

在 `message-minimap.aui.tsx` 中实现：

- `MessageMinimap`：
  - 订阅消息 id / role 结构键，派生轮次与聚合横条。
  - 使用 `ResizeObserver` 观察 Viewport 和 `[data-slot="aui_thread-viewport-footer"]`。
  - 监听 Viewport 滚动，使用 `requestAnimationFrame` 合并更新。
  - 根据 `shouldShowMessageMinimap` 控制渲染。
  - 计算轨道高度、横条上限、整组垂直居中偏移。
  - 测量原生滚动条宽度并设置右侧偏移。
  - 对话列 `< 420px` 时通过容器查询隐藏轨道并显示降级按钮。
- `MessageMinimapTrack`：
  - 每根横条渲染一个按钮，包含用户段和模型段两个连续子元素。
  - 普通宽度 `7px`，悬停/聚焦/选中宽度 `11px`。
  - 使用 `top = groupOffset + index * 8` 定位。
  - 选中态使用 `aria-pressed`，不依赖样式类名测试。
- 预览：
  - 仅在打开时订阅相关消息正文。
  - 提取用户标题与模型摘要，限制码点长度。
  - 卡片只包含两个文本区块，无标签、编号、分割线和操作提示。
  - 支持鼠标离开、焦点离开和 `Esc` 关闭。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm -C apps/web test src/features/chat/assistant-ui/elements/message-minimap.aui.test.tsx`
预期：全部通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/message-minimap.aui.tsx apps/web/src/features/chat/assistant-ui/elements/message-minimap.aui.test.tsx
git commit -m "feat(chat): 实现会话消息缩略轨与摘要预览"
```

---

### Task 4：接入 ThreadRoot 并完成浏览器验收

**文件：**
- 修改：`apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`
- 修改：`apps/web/src/features/chat/assistant-ui/elements/virtual-message-list.tsx`（仅在任务 2 未覆盖的调用点补充）
- 验证：`docs/superpowers/prototypes/2026-12-14-message-minimap-prototype.html` 作为视觉基准，不修改原型。

**接口：**
- 使用：任务 2 的 `navigationRef`、任务 3 的 `MessageMinimap`。
- `ThreadRoot` 新增 `navigationRef`，传给 `VirtualMessageList` 与 `MessageMinimap`。
- `ThreadPrimitive.Root` 增加 `relative`；ViewportFooter 增加 `data-slot="aui_thread-viewport-footer"`。

- [ ] **步骤 1：编写接入检查清单**

在实现前确认：

- `MessageMinimap` 位于 `ThreadRoot` 内、Viewport 同级。
- `navigationRef` 同时传给 `VirtualMessageList` 和 `MessageMinimap`。
- footer 暴露稳定 `data-slot` 供高度观察。
- 不修改 `chat-page.tsx` 的 portal 宿主结构。

- [ ] **步骤 2：运行现有相关测试，建立基线**

运行：

```bash
pnpm -C apps/web test src/features/chat/message-rail.test.ts src/features/chat/assistant-ui/elements/message-minimap.aui.test.tsx src/features/chat/assistant-ui/elements/virtual-message-list.test.ts
pnpm -C apps/web typecheck
pnpm -C apps/web lint
```

预期：全部通过。

- [ ] **步骤 3：完成 ThreadRoot 接入**

在 `thread.aui.tsx` 中：

- 创建 `navigationRef`。
- 将 `navigationRef` 传给 `VirtualMessageList`。
- 在 Viewport 后渲染 `MessageMinimap`，传入 `viewport` 与 `navigationRef`。
- 为 Root 增加 `relative`，为 footer 增加 `data-slot`。
- 确认现有滚动、Composer、历史分页行为不变。

- [ ] **步骤 4：浏览器验收**

启动 Web 开发环境，逐项检查：

1. 空会话、1 条消息、2 条短消息未超屏：不显示。
2. 2 轮长对话超屏：显示 2 根横条。
3. 12 轮：12 根横条，等距且垂直居中。
4. 600 轮：不超过 48 根横条，点击跳到对应段第一轮。
5. 悬停：只显示用户标题和模型摘要，无标签、编号、分割线。
6. 点击：横条放宽并保持选中，目标消息跳转并短暂高亮。
7. 向上加载更早历史：选中横条保持原消息 id。
8. 流式输出：横条位置和数量稳定，预览摘要可更新。
9. 暗色主题：颜色协调。
10. 960px 窄窗或知识文档面板展开：降级按钮正常。
11. 原生滚动条出现时不被缩略轨遮挡。

使用浏览器计算样式核对 `3px` 高度、`8px` 间隔、`7px / 11px` 宽度和垂直居中；不新增像素或类名快照测试。

- [ ] **步骤 5：运行完整验证**

运行：

```bash
pnpm -C apps/web test
pnpm -C apps/web typecheck
pnpm -C apps/web lint
```

预期：全部通过；浏览器验收清单无阻塞项。

- [ ] **步骤 6：提交**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx apps/web/src/features/chat/assistant-ui/elements/virtual-message-list.tsx
git commit -m "feat(chat): 接入会话页右侧消息缩略轨"
```

---

## 完成定义

- 设计规格中的功能、视觉、性能与边界行为均有对应实现或浏览器验收证据。
- 不引入 React Native 私有组件或新依赖。
- 现有消息渲染、历史分页、Composer 与知识文档面板无回归。
- 所有任务按 Conventional Commits 分次提交。

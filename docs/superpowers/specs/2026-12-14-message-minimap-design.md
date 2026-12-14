# 会话页右侧消息缩略轨设计

日期：2026-12-14

## 意图与动机

会话页缺少一个不打扰阅读、但能快速感知长会话位置的轻量指示器。已确认原型 [message-minimap-prototype.html](../prototypes/2026-12-14-message-minimap-prototype.html) 作为本次视觉与交互基准：一轮问答对应一根横条，横条固定间距并垂直居中，悬停显示用户消息与模型摘要，点击跳转到对应轮次。

Assistant UI 官方 React Web 包没有可直接使用的 minimap / history rail 组件。官方仓库虽有 React Native 的 `ConversationMap`，但它位于 `private: true` 的 `@assistant-ui/ui` 包中，依赖 `@assistant-ui/react-native`，不适合直接引入当前 Web 项目。因此本次在现有 Assistant UI 与虚拟列表之上自建薄组件。

## 目标

- 复刻已确认原型的视觉与交互，不增加标签、分割线、选区框等额外元素。
- 仅在至少 2 条用户/助手消息且内容超过一屏时显示。
- 一轮问答对应一根横条；普通宽度固定，仅悬停或选中的横条变长。
- 横条之间固定 `8px` 间隔，整组横条在轨道内垂直居中。
- 悬停或键盘聚焦显示用户消息标题与模型消息摘要；点击跳转到该轮起始消息。
- 超长会话自动聚合为有限数量的横条，避免密度失控和大量 DOM。
- 兼容历史分页 prepend、流式输出、窄对话列和知识文档面板展开。

## 非目标

- 不引入 Assistant UI React Native 的 `ConversationMap` 或 `@assistant-ui/react-native`。
- 不修改服务端、消息传输协议或历史分页接口。
- 不做按消息真实高度比例绘制的 minimap；横条只表达顺序，不表达高度。
- 不支持跳转到尚未加载的更早历史；缩略轨只覆盖当前已加载窗口。
- 不改动现有消息渲染、Composer、知识文档面板的布局与行为。

## 原型规格

### 显示条件

同时满足：

1. 已加载消息中 `role` 为 `user` 或 `assistant` 的消息数量不少于 2 条。
2. Viewport 内容高度大于可视高度至少 `1px`，即存在真实滚动。

任一条件不满足时，缩略轨与窄屏降级按钮都不渲染。

### 横条

- 一轮问答 = 一根横条。
- 横条高度 `3px`，相邻横条固定间隔 `8px`。
- 普通宽度 `7px`；悬停、聚焦或点击选中时宽度 `11px`。
- 一根横条由两段连续颜色组成：用户段 `38%`，模型段 `62%`；两者之间无间隙、无分割线。
- 用户段使用较强的前景色，模型段使用较弱的前景色；具体颜色走主题 token，不写死颜色值。
- 不绘制当前可视范围方框，不根据滚动位置改变横条长度。
- 整组横条垂直居中：`top = (轨道高度 - 横条组高度) / 2`。

### 超长会话

- 横条数量上限为 `48`。
- 当轨道高度不足时，上限进一步缩小为 `min(48, floor((轨道高度 - 3) / 8) + 1)`，始终保留固定 `8px` 间隔。
- 超过上限时按连续轮次聚合：`bucketSize = ceil(轮次总数 / 上限)`，每根横条代表一段连续会话。
- 聚合横条仍只跳转到该段第一轮；预览也展示该段第一轮的用户消息与模型摘要。
- 聚合只改变展示密度，不创建屏幕外消息 DOM。

### 预览卡片

- 仅包含两个区块：用户消息标题、模型消息摘要。
- 不显示“用户 / 模型”标签、编号、角色名称、分割线或操作提示。
- 用户标题最多 2 行；模型摘要最多 3 行。
- 卡片出现在缩略轨左侧，垂直位置跟随当前横条并限制在会话主区域范围内。
- 鼠标离开、焦点离开或按 `Esc` 时关闭；点击横条后关闭。

### 跳转与选中

- 点击横条后，以该轮第一条消息的索引调用 `virtualizer.scrollToIndex(index, { align: 'start' })`。
- 选中状态以轮次首条消息 id 保存，不以索引保存；历史 prepend 后仍能保持同一条选中横条。
- 跳转后目标消息短暂高亮；若目标虚拟项尚未挂载，允许在下一帧重试一次。

### 窄屏降级

- 对话列宽度小于 `420px` 时隐藏横条轨道，显示右侧悬浮按钮。
- 点击按钮打开当前轮的预览卡片。
- 知识文档面板展开导致对话列变窄时，自动使用同一降级规则。

## 现状与约束

- `ThreadPrimitive.Viewport` 是唯一消息滚动容器，`VirtualMessageList` 在其内部使用 `@tanstack/react-virtual` 做消息级虚拟化。
- `VirtualMessageList` 当前独占 virtualizer，`scrollToIndex` 没有对外暴露。
- `Assistant` 通过 portal 挂载到 `chat-page.tsx` 的 `main` 宿主中；缩略轨必须位于 `Assistant` / `Thread` 子树内，才能读取 runtime 与历史分页上下文。
- Viewport 保留原生滚动条；缩略轨右侧位置需要避开滚动条实际宽度。
- Composer footer 是 sticky 且高度可变；缩略轨底边必须跟随 footer 高度，不能写死。
- 流式输出会持续更新消息正文；横条列表不能跟随每个 token 重渲染，正文只在预览打开时读取。

## 方案对比

### 方案 A：Web 薄组件 + 现有虚拟列表控制器（选定）

在 `ThreadRoot` 内增加 `MessageMinimap`，由 `VirtualMessageList` 暴露一个只含 `jumpToMessageIndex` 的控制器。横条结构只订阅消息 id 与 role，预览打开后再订阅正文。

优点：复用现有 runtime、分页、虚拟化和主题；不引入新依赖；对消息渲染零侵入；流式期间横条列表稳定。

缺点：需要新增一个很小的控制器接口，并在 `ThreadRoot` 中挂载缩略轨。

### 方案 B：移植 React Native `ConversationMap`（不选）

源码行为与原型接近，但依赖 React Native、`View` / `Text` / `Pressable`、`FlatList` viewability 和私有 kit 包。移植成本高于直接实现，且会引入不符合当前 Web 架构的依赖。

### 方案 C：通用滚动条/minimap 库（不选）

通用库不理解消息轮次、摘要和历史分页，仍需要自定义渲染与跳转，且难以保证与 Assistant UI 虚拟列表同步。

## 详细设计

### 1. 纯逻辑模块

新增 `apps/web/src/features/chat/message-rail.ts`，负责：

- `projectMessageTurns(messages)`：把扁平消息投影为轮次。
- `aggregateMessageTurns(turns, maxBars)`：按固定上限聚合轮次。
- `getMessageRailMaxBars(railHeight)`：根据轨道高度计算横条上限。
- `summarizeMessageParts(parts, maxLength)`：提取并截断文本摘要。

核心类型：

```ts
export type MessageRailMessage = {
  id: string
  role: string
}

export type MessageRailTurn = {
  id: string
  messageIndex: number
  messageIds: string[]
}

export type MessageRailBar = {
  id: string
  turnIndex: number
  messageIndex: number
  turnCount: number
}

export type MessageMinimapController = {
  jumpToMessageIndex: (index: number) => void
}
```

轮次规则：

- `user` 消息开始新一轮。
- 后续连续 `assistant` 消息归入当前轮。
- 首个 `assistant` 前没有 `user` 时，形成独立轮次。
- `system` 等其他角色不生成横条，也不计入显示条件的消息数量。

### 2. 虚拟列表控制器

`VirtualMessageList` 新增 `navigationRef: RefObject<MessageMinimapController | null>`：

- 组件挂载后写入 `jumpToMessageIndex`，内部调用 `virtualizer.scrollToIndex(index, { align: 'start' })`。
- 卸载时清空引用。
- 不暴露 virtualizer 实例，不复制消息数组，不改变现有初始定位与 prepend 补偿逻辑。

### 3. `MessageMinimap` 组件

新增 `apps/web/src/features/chat/assistant-ui/elements/message-minimap.aui.tsx`：

- 挂在 `ThreadRoot` 内、Viewport 同级；`ThreadPrimitive.Root` 增加 `relative`。
- 通过 `useAuiState` 订阅由消息 id 与 role 组成的稳定结构键，避免流式正文触发横条重渲染。
- 使用 `ResizeObserver` 观察 Viewport 与 Composer footer，结合滚动事件更新：
  - 是否显示；
  - 轨道高度；
  - 原生滚动条宽度；
  - footer 高度。
- 右侧位置为 `原生滚动条宽度 + 4px`，底边为 footer 高度。
- 横条使用按钮元素，支持鼠标悬停、键盘聚焦、Enter / Space 激活。
- 选中状态保存轮次首条消息 id。

### 4. 预览组件

预览单独拆成内部组件，仅在打开时渲染：

- 打开时订阅当前轮次相关消息正文。
- 用户摘要取该轮第一条 `user` 消息的文本。
- 模型摘要取该轮第一条含文本的 `assistant` 消息。
- 文本归一化空白，用户标题最多 72 个码点，模型摘要最多 240 个码点。
- 无标签、无分割线、无额外操作提示。

### 5. 主题与布局

- 颜色使用现有 `foreground` / `muted-foreground` / `popover` / `border` token。
- 宽度、间距、圆角、字号沿用原型值，但不为这些值编写锁定类名或像素值的单元测试。
- 视觉一致性通过浏览器计算样式与截图验收。

## 边界与风险

- **历史分页 prepend**：选中状态按消息 id 保存；聚合后重新按当前已加载窗口计算。
- **流式输出**：横条结构不订阅正文；预览打开时允许摘要随流式内容更新。
- **超长单条消息**：仍只占一根横条，不按高度拉伸。
- **空会话或不足一屏**：完全隐藏，不占布局空间。
- **窄屏**：降级按钮只显示当前轮预览，不强行挤压消息内容。
- **原生滚动条**：测量 `offsetWidth - clientWidth`，避免缩略轨遮挡滚动条。
- **可视区域外的跳转**：必须走 virtualizer，不能使用 `scrollIntoView`。

## 验收标准

### 功能

- 2 条短消息且未超屏时不显示。
- 2 轮长对话且超屏时显示 2 根横条。
- 12 轮显示 12 根横条；600 轮显示不超过 48 根。
- 悬停显示对应轮次的用户标题与模型摘要。
- 点击后跳到该轮第一条消息，选中横条保持放宽。
- prepend 后选中横条仍对应该消息 id。

### 视觉

- 横条等距、垂直居中、无选区框。
- 用户段强于模型段，两段之间无分割线。
- 预览卡片只有标题与摘要，无标签和额外元素。
- 暗色主题颜色协调，窄屏降级自然。

### 性能

- 流式输出期间横条列表不随 token 重渲染。
- 横条 DOM 数量始终不超过 48。
- 不为屏幕外消息创建额外 DOM 或测量节点。

## 验证方式

- 纯逻辑：`pnpm -C apps/web test src/features/chat/message-rail.test.ts`
- 组件行为：`pnpm -C apps/web test src/features/chat/assistant-ui/elements/message-minimap.aui.test.tsx`
- 回归：`pnpm -C apps/web test src/features/chat/assistant-ui/elements/virtual-message-list.test.ts`
- 类型与 lint：`pnpm -C apps/web typecheck`、`pnpm -C apps/web lint`
- 浏览器：启动 Web 开发环境，按原型中的 2 轮长对话、12 轮、600 轮、暗色、窄窗和知识文档面板场景逐项验收。

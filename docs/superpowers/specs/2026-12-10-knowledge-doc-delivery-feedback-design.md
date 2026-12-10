# 知识文档工作流：对话区交付反馈设计

日期：2026-12-10
状态：已确认

## 背景与意图

现状：知识文档工作流的所有反馈都集中在右侧面板（`knowledge-doc-panel.tsx`），对话区除了"打开面板"之外没有任何痕迹；面板的阶段信息只有"大纲/正文/已保存"一个徽标加两行忙碌文案。用户在生成过程中不知道流程走到哪、还剩几步、什么时候需要自己操作，交付感很弱。

意图：把对话区变成交付反馈的主叙事面——斜杠命令以一条用户消息出现，工作流像一条持续更新的"交付消息"锚定在触发位置，阶段以六步时间线常驻呈现；右侧面板退化为编辑器与详情。

## 目标

- 斜杠命令以用户消息形态呈现，工作流卡片作为下一条"消息"，锚定在触发时的最后一条消息之后；后续继续对话，卡片留在历史位置，刷新后按 run 数据恢复。
- 六步时间线常驻：`提取会话 → 生成大纲 → 确认大纲 → 生成正文 → 确认正文 → 保存文档`，状态为 `pending / running / waiting_user / done / failed`。
- 当前步骤说明文案带上下文（消息数、引用来源数）。
- 等待确认态在卡片内直接给出主操作（打开面板 / 确认并继续 / 保存为 Markdown）；失败与疑似中断可重试。
- 交付预览默认展开，超出高度截断、可展开；编辑仍以右侧面板为主。
- 已交付卡片作为只读历史记录保留（只保留"打开面板/复制路径"）。

## 非目标

- 不把卡片或命令气泡写入聊天消息库 / Mastra memory。
- 不做耗时预估、倒计时或百分比进度。
- 不改工作流步骤本身（只补输出字段与 DTO 推导）。
- 不做交付记录列表页、不做历史卡片的分页优化。

## 反目标（即使功能可用也算失败）

- 卡片内容进入模型上下文，污染后续对话或知识文档提取。
- run 已存在时刷新后卡片错位或消失。
- 从卡片确认导致面板里未保存的编辑丢失。
- 生成过程阻塞聊天主流程。

## 方案对比

- **方案 A（选定）锚点 + 消息行内插槽**：run 记录触发时的最后一条消息 id（`anchorMessageId`），消息行渲染时命中锚点就渲染"斜杠气泡 + 卡片"。位置准确、刷新可恢复、零上下文污染。代价：卡片不参与历史分页排序，随锚点消息一起出现。
- **方案 B（否决）写入真实聊天消息**：位置天然正确，但消息会进入 memory 与后续对话上下文，需要维护"消息内容 vs run 状态"双向同步，刷新恢复还要服务端合成消息；副作用与复杂度都更高。
- **方案 C（否决）固定在消息列表末尾**：实现最简，但后续对话会把卡片挤到最后，不满足"留在历史位置"的要求。

## 总体交互

```
用户输入 "/" → 选择"生成知识文档"
  → 对话区出现：用户气泡「/ 生成知识文档」+ 工作流卡片（步骤 1/6）
  → 提取会话 → 生成大纲 → 等待确认大纲（卡片内可确认）
  → 生成正文 → 等待确认正文（卡片内可保存）
  → 保存文档 → 卡片转为只读交付摘要
后续继续对话时，以上两条"消息"保留在原位置。
```

## 后端设计（apps/agent）

### 工作流输入与输出

- `knowledge-doc.ts`：workflow `inputSchema` 增加 `anchorMessageId: z.string().optional()`；该值由 service 在 `start()` 时计算并通过 `startAsync({ inputData })` 传入。
- `extract-history` 输出增加 `messageCount: z.number().optional()`：`toAISdkMessages` 转换后、构建 transcript 时统计纳入的用户/助手文本消息数。字段可选以兼容历史 run。
- 后续步骤的 input schema 由 `extractedSchema` 派生，自动透传新字段；`save-document` 不受影响。

### 服务 DTO（`knowledge-doc-service.ts`）

```ts
type KnowledgeDocStepStatus =
  | 'pending' | 'running' | 'waiting_user' | 'done' | 'failed'

type KnowledgeDocStep = {
  id:
    | 'extract-history' | 'generate-outline' | 'review-outline'
    | 'generate-document' | 'review-document' | 'save-document'
  status: KnowledgeDocStepStatus
}

type KnowledgeDocRun = {
  // 既有字段保持不变 …
  anchorMessageId: string | null
  steps: KnowledgeDocStep[]
  stats: { messageCount: number | null; sourceCount: number }
}
```

- `start()`：`ownedThread` 后 `memory.recall({ threadId, perPage: false, orderBy createdAt ASC })` 取最后一条消息 id 作为锚点（无消息则为 `null`），再 `startAsync`。
- `toRun()` 增加推导：
  - 真实步骤：`state.steps[stepId]` 缺失 → `pending`；`running/waiting` → `running`；`suspended` → `waiting_user` 的**前置信号**；`success` → `done`；`failed` → `failed`；`skipped/canceled` → `pending`。
  - 虚拟步骤 `review-outline`：`generate-outline` 为 `suspended` → `waiting_user`；`success` → `done`；`failed` → `failed`；否则 `pending`。`review-document` 同理基于 `generate-document`。
  - `save-document`：`success` → `done`；`failed` → `failed`；`running` 且 `generate-document` 已成功 → `running`；否则 `pending`。
  - `stats.sourceCount` 取 extract 输出 `sources.length`；`stats.messageCount` 取 extract 输出 `messageCount ?? null`。
  - `anchorMessageId` 取 `state.payload?.anchorMessageId ?? null`。
- `list()` 维持返回全量 DTO（首版不拆分 summary）；历史 run 缺字段时按 `null` 处理。
- 路由无需改动（沿用既有 DTO 透传与错误映射），仅同步类型。

## 前端设计（apps/web）

### run 状态上提：`KnowledgeDocRunProvider`

新增 `components/chat/knowledge-doc-context.tsx`，在 `ConversationWorkspace` 内包裹聊天区与文档面板：

- 数据：`runs: KnowledgeDocRun[]`（最新在前）、`run = runs[0] ?? null`、`loading`、`error`、`stale`。
- 行为：`start()`、`resume(payload)`、`saveDraft(content)`、`reload()`；轮询规则沿用现有 hook（最新 run 为 `running` 时 1.5s 轮询；120s 无进展标记 `stale`；切换会话清理）。
- 编辑共享：`editorDraft: { runId, stage, content } | null` 与 `setEditorContent(content)`。面板编辑器 onChange 同时写入这里；卡片确认前先用它 flush。
- `useKnowledgeDocRun` 保留为内部实现（改为返回 runs 列表），面板不再自建 hook。

### 面板改造

- `KnowledgeDocPanel` 改为受控组件：从 context 读 run 与动作，移除 `knowledgeDocNonce` 重挂载 hack。
- 保留草稿防抖 800ms、确认前 flush、`suspendedKey` 重挂载编辑器等既有行为。
- 头部徽标文案改为读 steps：`等待确认大纲 / 等待确认正文 / 已保存`，忙碌态读当前步骤说明。
- 关闭面板不影响 run 与卡片。

### 消息行内插槽

- `ThreadComponents` 增加可选插槽 `ExchangeTail?: ComponentType<{ messageId: string | null }>`：
  - 每条消息渲染后，若该消息 id 是某个 run 的锚点，渲染该插槽；
  - 消息列表顶部渲染一次 `messageId={null}`，承载"新会话无历史消息"时触发的工作流。
- `ThreadMessage` 与 `ThreadRoot`（消息组顶部）按上述规则调用插槽；未注入时无任何行为。
- `Assistant` 注入 `ExchangeTail`：从 context 取 `runs`，构建 `anchorId → run[]` 映射；`messageId=null` 时取锚点为空的 runs。

### 交付卡片 `KnowledgeDocExchange`

新增 `components/chat/knowledge-doc-exchange.tsx`：

- 结构：用户气泡（`/` 图标 + "生成知识文档" + "命令"徽标）→ 卡片。
- 卡片头部：文档图标 + "知识文档" + `步骤 n/6` + 状态 pill；等待态用黑底高亮 pill"等待你确认"；失败/中断用 destructive。
- 时间线：六步点线；`done` 打勾、`running` 转圈、`waiting_user` 脉冲光环、`failed` 感叹号。
- 说明文案（按当前步骤）：
  - 提取中："正在整理本会话的 N 条消息与 M 个引用来源…"
  - 生成大纲："正在基于 N 条消息、M 个引用来源生成大纲…"
  - 等待大纲："大纲已生成，共 K 个章节。确认后继续生成正文。"
  - 生成正文："正在按确认后的大纲生成正文…"
  - 等待正文："正文已生成，共 X 字，含 M 个引用来源。确认后保存为 Markdown。"
  - 保存中："正在写入本地文件…"
  - 已保存：交付摘要（标题、字数、引用数、路径）
  - 失败/中断：错误信息 + 重试
- 交付预览：大纲取前 3 个标题；正文取首个 H1 + 前 2 行正文。容器最大高度 96px，超出渐变遮罩截断，提供"展开预览/收起预览"。
- 操作：
  - 活跃 run（最新且 `running/suspended`）：`打开大纲/打开正文`（展开并打开面板）、`确认并继续`、`保存为 Markdown`、失败/中断 `重试`；有面板编辑内容时确认先 flush。
  - 已交付/历史 run：只读，仅 `打开面板`、`复制路径`。
  - 同一锚点多个 run 按创建时间正序堆叠，各自独立卡片。
- 无锚点（新会话）时卡片渲染在消息组顶部。

### 命令入口与工作区

- `handleKnowledgeDocCommand`：查询最新 run；活跃则 `reload()` + 打开面板；否则 `start()` + 打开面板。
- 删除当前会话时关闭面板（沿用）。
- 命令气泡与卡片是呈现层虚拟消息，不写入 runtime / memory。

## 边界与错误处理

- 锚点消息在分页窗口之外：卡片随历史分页加载出现，不做额外预取。
- 旧 run 无 `anchorMessageId`：不渲染对话区卡片，仍可在面板查看。
- run 列表失败：面板与卡片显示错误，不影响聊天。
- 超过 120s 无进展：卡片显示"疑似中断"与重试，沿用既有 stale 语义。
- 卡片确认与面板编辑并发：以 context 中共享的最新编辑内容为准，确认前 flush 草稿。
- 卡片只依赖轮询，不新增 SSE/推送。

## 测试策略（TDD）

- agent：
  - `knowledge-doc-service`：锚点透传（有/无消息、旧 run 兼容）；六步状态推导（suspended outline、resume 后 running、suspended document、success、failed）；`stats` 取值。
  - `knowledge-doc`：extract 输出 `messageCount`；输入 `anchorMessageId` 不影响步骤链路。
- web：
  - context：list 载入、轮询启停、start/resume/saveDraft、reload、编辑共享。
  - `KnowledgeDocExchange`：六个阶段渲染、pill/时间线状态、预览截断与展开、确认/保存/重试动作、只读态、同锚点多 run 堆叠。
  - 锚点位置：命中锚点的消息后渲染、null 锚点渲染在顶部、未命中不渲染。
  - 面板回归：受控改造后既有用例通过（各阶段、轮询、草稿、切换会话）。
  - workspace / assistant：命令入口、插槽注入、面板联动。
- 验收：`apps/agent` 与 `apps/web` 的 `test`、`typecheck` 通过，web `lint` 通过。

## 决策记录（实现者无需再决策）

1. 锚点 + 行内插槽，不写聊天消息库，卡片零上下文污染。
2. 已交付卡片只读；"再次生成"只保留在面板。
3. 交付预览默认展开，96px 截断，可展开收起。
4. 所有有锚点的 run 都渲染卡片；历史卡片只读；同一锚点按时间正序堆叠。
5. 等待态使用黑底高亮 pill。
6. 不做耗时/预估/百分比。
7. `list` 首版仍返回全量 DTO。

## 留给实现者

- `WorkflowState.steps` 的具体字段形态以 Mastra 1.87 实际类型为准（本设计只用 status 与 stepId）。
- `ThreadComponents` 插槽命名与虚拟列表行高测量的实际表现。
- 预览的标题/正文截取在客户端完成，需兼容 markdown 的 `#` 与前置空行。
